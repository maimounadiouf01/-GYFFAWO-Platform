from django.contrib.auth import get_user_model
from rest_framework import serializers

from .models import Message


def display_name(user) -> str:
    return f"{user.first_name} {user.last_name}".strip() or user.email


class ContactSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()
    structure_name = serializers.CharField(source="structure.name", read_only=True, default=None)

    class Meta:
        model = get_user_model()
        fields = ("id", "name", "role", "structure_name")
        read_only_fields = fields

    def get_name(self, obj) -> str:
        return display_name(obj)


class DirectMessageSerializer(serializers.ModelSerializer):
    is_mine = serializers.SerializerMethodField()
    read_by_recipient = serializers.SerializerMethodField()

    class Meta:
        model = Message
        fields = (
            "id",
            "conversation",
            "sender",
            "body",
            "created_at",
            "is_mine",
            "read_by_recipient",
        )
        read_only_fields = fields

    def get_is_mine(self, obj) -> bool:
        return obj.sender_id == self.context["request"].user.pk

    def get_read_by_recipient(self, obj) -> bool:
        """Pour un message envoyé : l'interlocuteur a ouvert la conversation depuis."""
        other_read = self.context.get("other_last_read_at")
        return bool(other_read and other_read >= obj.created_at)


class DirectMessageCreateSerializer(serializers.Serializer):
    body = serializers.CharField(max_length=4000, trim_whitespace=True)


class ConversationCreateSerializer(serializers.Serializer):
    user = serializers.UUIDField()


class ConversationSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    interlocutor = ContactSerializer()
    last_message = serializers.CharField(allow_null=True)
    last_message_is_mine = serializers.BooleanField()
    last_message_at = serializers.DateTimeField(allow_null=True)
    unread_count = serializers.IntegerField()
    created_at = serializers.DateTimeField()
