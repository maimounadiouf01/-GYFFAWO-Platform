"""API de messagerie : conversations privées 1:1 et messages.

Actualisation côté client par interrogation périodique (`?after=`) : pas de
canal temps réel serveur dans cette version.
"""

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.db.models import F, OuterRef, Q, Subquery
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from apps.audit import services as audit
from apps.notifications import services as notifications
from apps.notifications.models import Notification

from . import policies
from .models import Conversation, Message, Participant
from .serializers import (
    ContactSerializer,
    ConversationCreateSerializer,
    ConversationSerializer,
    DirectMessageCreateSerializer,
    DirectMessageSerializer,
    display_name,
)

PAGE = 50
REFUSED = "Vous ne pouvez pas écrire à ce compte."


def _my_last_read(user):
    return Subquery(
        Participant.objects.filter(conversation=OuterRef("conversation"), user=user).values(
            "last_read_at"
        )[:1]
    )


def unread_total(user) -> int:
    """Messages reçus non lus, toutes conversations confondues."""
    mine = Participant.objects.filter(user=user).values("conversation")
    return (
        Message.objects.filter(conversation__in=mine)
        .exclude(sender=user)
        .annotate(my_read=_my_last_read(user))
        .filter(Q(my_read__isnull=True) | Q(created_at__gt=F("my_read")))
        .count()
    )


class ConversationViewSet(viewsets.GenericViewSet):
    """Conversations du compte connecté. Seuls les deux participants y ont accès."""

    queryset = Conversation.objects.none()  # schéma OpenAPI ; accès filtré dans _mine()
    serializer_class = ConversationSerializer
    pagination_class = None

    def _mine(self, request, pk):
        return get_object_or_404(
            Conversation.objects.filter(participants__user=request.user), pk=pk
        )

    def _other(self, conversation, user):
        part = (
            conversation.participants.select_related("user__structure").exclude(user=user).first()
        )
        return part

    def _serialize(self, conversation, user):
        me = conversation.participants.get(user=user)
        other = self._other(conversation, user)
        last = conversation.messages.order_by("-created_at").first()
        unread = conversation.messages.exclude(sender=user)
        if me.last_read_at:
            unread = unread.filter(created_at__gt=me.last_read_at)
        return {
            "id": conversation.pk,
            "interlocutor": other.user,
            "last_message": last.body[:140] if last else None,
            "last_message_is_mine": bool(last and last.sender_id == user.pk),
            "last_message_at": conversation.last_message_at,
            "unread_count": unread.count(),
            "created_at": conversation.created_at,
        }

    @extend_schema(
        parameters=[OpenApiParameter("search", str, description="Nom de l'interlocuteur")],
        responses={200: ConversationSerializer(many=True)},
    )
    def list(self, request):
        qs = Conversation.objects.filter(participants__user=request.user).prefetch_related(
            "participants__user__structure"
        )
        term = request.query_params.get("search", "").strip()[:100]
        qs = qs[:200]
        data = []
        for conv in qs:
            item = self._serialize(conv, request.user)
            if term and not _matches(item["interlocutor"], term):
                continue
            data.append(item)
        return Response({"results": ConversationSerializer(data, many=True).data})

    @extend_schema(request=ConversationCreateSerializer, responses={200: ConversationSerializer})
    def create(self, request):
        payload = ConversationCreateSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        other = get_user_model().objects.filter(pk=payload.validated_data["user"]).first()
        if not policies.can_message(request.user, other):
            audit.record(
                action="message.conversation.open",
                outcome=audit.Outcome.DENIED,
                request=request,
                resource_type="user",
                resource_id=payload.validated_data["user"],
            )
            raise PermissionDenied(REFUSED)
        key = Conversation.key_for(request.user, other)
        created = False
        conversation = Conversation.objects.filter(pair_key=key).first()
        if conversation is None:
            try:
                with transaction.atomic():
                    conversation = Conversation.objects.create(pair_key=key)
                    Participant.objects.bulk_create(
                        [
                            Participant(conversation=conversation, user=request.user),
                            Participant(conversation=conversation, user=other),
                        ]
                    )
                    created = True
            except IntegrityError:  # création concurrente de la même paire
                conversation = Conversation.objects.get(pair_key=key)
        if created:
            audit.record(
                action="message.conversation.open",
                outcome=audit.Outcome.SUCCESS,
                request=request,
                resource_type="conversation",
                resource_id=conversation.pk,
            )
        return Response(
            ConversationSerializer(self._serialize(conversation, request.user)).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )

    @extend_schema(responses={200: ConversationSerializer})
    def retrieve(self, request, pk=None):
        conversation = self._mine(request, pk)
        return Response(ConversationSerializer(self._serialize(conversation, request.user)).data)

    @extend_schema(
        methods=["get"],
        parameters=[
            OpenApiParameter("after", str, description="Messages postérieurs (ISO 8601)"),
            OpenApiParameter("before", str, description="Messages antérieurs (ISO 8601)"),
        ],
        responses={
            200: inline_serializer(
                "MessagePage",
                {
                    "results": DirectMessageSerializer(many=True),
                    "has_more": serializers.BooleanField(),
                },
            )
        },
    )
    @extend_schema(
        methods=["post"],
        request=DirectMessageCreateSerializer,
        responses={201: DirectMessageSerializer},
    )
    @action(detail=True, methods=["get", "post"])
    def messages(self, request, pk=None):
        conversation = self._mine(request, pk)
        other = self._other(conversation, request.user)
        if request.method == "POST":
            return self._send(request, conversation, other.user)
        qs = conversation.messages.all()
        after = parse_datetime(request.query_params.get("after", "") or "")
        before = parse_datetime(request.query_params.get("before", "") or "")
        if after:
            page = list(qs.filter(created_at__gt=after).order_by("created_at")[: PAGE * 4])
            has_more = False
        else:
            if before:
                qs = qs.filter(created_at__lt=before)
            newest = list(qs.order_by("-created_at")[: PAGE + 1])
            has_more = len(newest) > PAGE
            page = list(reversed(newest[:PAGE]))
        context = {"request": request, "other_last_read_at": other.last_read_at}
        return Response(
            {
                "results": DirectMessageSerializer(page, many=True, context=context).data,
                "has_more": has_more,
            }
        )

    def _send(self, request, conversation, recipient):
        payload = DirectMessageCreateSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        if not policies.can_message(request.user, recipient):
            audit.record(
                action="message.send",
                outcome=audit.Outcome.DENIED,
                request=request,
                resource_type="conversation",
                resource_id=conversation.pk,
            )
            raise PermissionDenied(REFUSED)
        with transaction.atomic():
            message = Message.objects.create(
                conversation=conversation, sender=request.user, body=payload.validated_data["body"]
            )
            conversation.last_message_at = message.created_at
            conversation.save(update_fields=["last_message_at"])
            Participant.objects.filter(conversation=conversation, user=request.user).update(
                last_read_at=message.created_at
            )
        audit.record(
            action="message.send",
            outcome=audit.Outcome.SUCCESS,
            request=request,
            resource_type="conversation",
            resource_id=conversation.pk,
            metadata={"message_id": str(message.pk), "recipient_id": str(recipient.pk)},
        )
        notifications.notify(
            [recipient],
            kind=notifications.Kind.MESSAGE,
            title=f"Nouveau message de {display_name(request.user)}",
            resource_type="conversation",
            resource_id=conversation.pk,
            actor=request.user,
        )
        context = {"request": request, "other_last_read_at": None}
        return Response(DirectMessageSerializer(message, context=context).data, status=201)

    @extend_schema(
        request=None,
        responses={
            200: inline_serializer("ConversationRead", {"unread": serializers.IntegerField()})
        },
    )
    @action(detail=True, methods=["post"])
    def read(self, request, pk=None):
        conversation = self._mine(request, pk)
        now = timezone.now()
        Participant.objects.filter(conversation=conversation, user=request.user).update(
            last_read_at=now
        )
        # Les notifications « nouveau message » de cette conversation sont lues de fait.
        Notification.objects.filter(
            recipient=request.user,
            kind=Notification.Kind.MESSAGE,
            resource_type="conversation",
            resource_id=str(conversation.pk),
            read_at__isnull=True,
        ).update(read_at=now)
        return Response({"unread": unread_total(request.user)})

    @extend_schema(
        parameters=[OpenApiParameter("search", str)],
        responses={200: ContactSerializer(many=True)},
    )
    @action(detail=False, methods=["get"])
    def contacts(self, request):
        qs = policies.contacts(request.user).select_related("structure")
        term = request.query_params.get("search", "").strip()[:100]
        if term:
            qs = qs.filter(
                Q(first_name__icontains=term)
                | Q(last_name__icontains=term)
                | Q(email__icontains=term)
            )
        qs = qs.order_by("last_name", "first_name")[:100]
        return Response({"results": ContactSerializer(qs, many=True).data})

    @extend_schema(
        responses={200: inline_serializer("MessagesUnread", {"unread": serializers.IntegerField()})}
    )
    @action(detail=False, methods=["get"], url_path="unread-count")
    def unread_count(self, request):
        return Response({"unread": unread_total(request.user)})


def _matches(user, term) -> bool:
    term = term.lower()
    return term in f"{user.first_name} {user.last_name}".lower()
