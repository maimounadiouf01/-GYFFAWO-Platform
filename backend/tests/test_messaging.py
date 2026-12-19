"""Messagerie interne : règles de relation, confidentialité, non-lus, notifications."""

import pytest

from apps.accounts.roles import Role
from apps.audit.models import AuditLog
from apps.messaging.models import Message
from apps.notifications.models import Notification

from .conftest import make_user

C = "/api/v1/messaging/conversations/"


@pytest.fixture
def admin_b(structure_b):
    return make_user("admin.b@test.local", Role.ADMIN, structure_b)


def open_conv(client, user):
    return client.post(C, {"user": str(user.pk)}, format="json")


def test_same_structure_staff_can_talk_and_conversation_is_unique(
    client_for, sage_femme, infirmier
):
    c = client_for(sage_femme)
    first = open_conv(c, infirmier)
    assert first.status_code == 201
    again = open_conv(client_for(infirmier), sage_femme)
    assert again.status_code == 200 and again.json()["id"] == first.json()["id"]
    assert first.json()["interlocutor"]["role"] == Role.INFIRMIER


@pytest.mark.parametrize(
    "sender, recipient, allowed",
    [
        ("sage_femme", "sage_femme_b", False),  # autre structure
        ("sage_femme", "gynecologue", True),
        ("gynecologue", "gynecologue_2", True),
        ("sage_femme", "admin_a", True),
        ("admin_a", "admin_b", False),
        ("super_admin", "admin_a", True),
        ("super_admin", "sage_femme", False),
        ("gynecologue", "admin_a", False),
        ("sage_femme", "patient_user", False),  # compte patiente non relié
    ],
)
def test_relationship_rules(request, client_for, sender, recipient, allowed):
    s, r = request.getfixturevalue(sender), request.getfixturevalue(recipient)
    status = open_conv(client_for(s), r).status_code
    assert (status in (200, 201)) is allowed


def test_linked_patient_talks_only_to_her_structure(
    client_for, linked_patient, patient_user, sage_femme, sage_femme_b, gynecologue
):
    pc = client_for(patient_user)
    assert open_conv(pc, sage_femme).status_code == 201
    assert open_conv(pc, sage_femme_b).status_code == 403
    assert open_conv(pc, gynecologue).status_code == 403
    contacts = {u["id"] for u in pc.get(f"{C}contacts/").json()["results"]}
    assert contacts == {str(sage_femme.pk)}


def test_send_read_unread_and_notification_without_content(client_for, sage_femme, infirmier):
    a, b = client_for(sage_femme), client_for(infirmier)
    conv = open_conv(a, infirmier).json()["id"]
    sent = a.post(f"{C}{conv}/messages/", {"body": "Contenu confidentiel"}, format="json")
    assert sent.status_code == 201 and sent.json()["is_mine"] is True
    assert b.get(f"{C}unread-count/").json()["unread"] == 1
    assert b.get(C).json()["results"][0]["unread_count"] == 1

    note = Notification.objects.get(recipient=infirmier, kind="message")
    assert "Contenu confidentiel" not in note.title + note.body
    assert note.actor == sage_femme and note.actor_role == Role.SAGE_FEMME
    log = AuditLog.objects.get(action="message.send", outcome="success")
    assert "Contenu confidentiel" not in str(log.metadata)

    history = b.get(f"{C}{conv}/messages/").json()
    assert [m["body"] for m in history["results"]] == ["Contenu confidentiel"]
    assert history["results"][0]["is_mine"] is False
    assert b.post(f"{C}{conv}/read/").json()["unread"] == 0
    assert not Notification.objects.filter(recipient=infirmier, read_at__isnull=True).exists()
    # L'expéditeur voit désormais son message comme lu.
    assert a.get(f"{C}{conv}/messages/").json()["results"][0]["read_by_recipient"] is True


def test_after_returns_only_new_messages(client_for, sage_femme, infirmier):
    a = client_for(sage_femme)
    conv = open_conv(a, infirmier).json()["id"]
    first = a.post(f"{C}{conv}/messages/", {"body": "1"}, format="json").json()
    a.post(f"{C}{conv}/messages/", {"body": "2"}, format="json")
    newer = a.get(f"{C}{conv}/messages/", {"after": first["created_at"]}).json()["results"]
    assert [m["body"] for m in newer] == ["2"]


def test_outsider_cannot_read_or_post(client_for, sage_femme, infirmier, sage_femme_b, admin_a):
    conv = open_conv(client_for(sage_femme), infirmier).json()["id"]
    client_for(sage_femme).post(f"{C}{conv}/messages/", {"body": "x"}, format="json")
    for outsider in (sage_femme_b, admin_a):
        c = client_for(outsider)
        assert c.get(f"{C}{conv}/messages/").status_code == 404
        assert c.post(f"{C}{conv}/messages/", {"body": "y"}, format="json").status_code == 404
        assert all(item["id"] != conv for item in c.get(C).json()["results"])


def test_sending_is_refused_once_relationship_is_gone(client_for, sage_femme, infirmier):
    conv = open_conv(client_for(sage_femme), infirmier).json()["id"]
    infirmier.is_active = False
    infirmier.save()
    r = client_for(sage_femme).post(f"{C}{conv}/messages/", {"body": "x"}, format="json")
    assert r.status_code == 403
    assert Message.objects.count() == 0


def test_empty_message_rejected(client_for, sage_femme, infirmier):
    conv = open_conv(client_for(sage_femme), infirmier).json()["id"]
    r = client_for(sage_femme).post(f"{C}{conv}/messages/", {"body": "   "}, format="json")
    assert r.status_code == 400


def test_notification_context_fields(client_for, linked_patient, patient_user, sage_femme):
    client_for(patient_user).post(
        "/api/v1/portal/self-reports/", {"category": "question", "content": "Une question"}
    )
    item = (
        client_for(sage_femme)
        .get("/api/v1/notifications/", {"kind": "declaration"})
        .json()["results"][0]
    )
    assert item["record_number"] == linked_patient.record_number
    assert item["actor_role"] == Role.PATIENTE
    assert item["structure_name"] == linked_patient.structure.name
    assert "Une question" not in item["title"] + item["body"]
    assert (
        client_for(sage_femme).get("/api/v1/notifications/", {"kind": "message"}).json()["count"]
        == 0
    )
