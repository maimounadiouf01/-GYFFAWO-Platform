"""Accès exceptionnel du super-administrateur, journal d'audit, tableau de bord,
assistant IA, notifications et format d'erreur."""

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.audit.models import AuditLog
from apps.patients.models import EmergencyAccess

pytestmark = pytest.mark.django_db
EA = "/api/v1/patients/emergency-access/"
JUSTIF = "Incident signalé par la structure : vérification d'intégrité du dossier n°A-001."


class TestEmergencyAccess:
    def test_requires_detailed_justification(self, client_for, super_admin, patient):
        r = client_for(super_admin).post(
            EA, {"patient_id": str(patient.id), "justification": "court", "duration_minutes": 10}
        )
        assert r.status_code == 400

    def test_grants_read_only_audited_access_and_notifies(
        self, client_for, super_admin, admin_a, patient
    ):
        c = client_for(super_admin)
        assert c.get(f"/api/v1/patients/{patient.id}/").status_code == 404
        r = c.post(
            EA, {"patient_id": str(patient.id), "justification": JUSTIF, "duration_minutes": 15}
        )
        assert r.status_code == 201 and r.json()["is_active"] is True
        assert c.get(f"/api/v1/patients/{patient.id}/").status_code == 200
        assert c.get(f"/api/v1/patients/{patient.id}/record/").status_code == 200
        log = AuditLog.objects.filter(action="patient.read", actor=super_admin).first()
        assert log.metadata["basis"] == "emergency_access"
        # Lecture seule.
        r = c.patch(f"/api/v1/patients/{patient.id}/", {"phone": "1", "version": 1}, format="json")
        assert r.status_code == 403
        assert admin_a.notifications.filter(kind="security").exists()

    def test_expired_or_revoked_access_is_closed(self, client_for, super_admin, patient):
        c = client_for(super_admin)
        grant = c.post(
            EA, {"patient_id": str(patient.id), "justification": JUSTIF, "duration_minutes": 15}
        ).json()
        c.post(f"{EA}{grant['id']}/revoke/")
        assert c.get(f"/api/v1/patients/{patient.id}/").status_code == 404
        EmergencyAccess.objects.create(
            user=super_admin, patient=patient, justification=JUSTIF,
            expires_at=timezone.now() - timedelta(minutes=1),
        )  # fmt: skip
        assert c.get(f"/api/v1/patients/{patient.id}/").status_code == 404

    def test_duration_is_capped(self, client_for, super_admin, patient):
        r = client_for(super_admin).post(
            EA, {"patient_id": str(patient.id), "justification": JUSTIF, "duration_minutes": 999}
        )
        assert r.status_code == 400

    def test_admin_cannot_use_emergency_access(self, client_for, admin_a, patient):
        r = client_for(admin_a).post(
            EA, {"patient_id": str(patient.id), "justification": JUSTIF, "duration_minutes": 5}
        )
        assert r.status_code == 403


class TestAuditLogs:
    def test_super_admin_reads_all_and_reading_is_audited(
        self, client_for, super_admin, sage_femme_b
    ):
        client_for(sage_femme_b).get("/api/v1/patients/")
        r = client_for(super_admin).get("/api/v1/audit/logs/", {"action": "patient."})
        assert r.status_code == 200 and r.json()["count"] >= 1
        assert AuditLog.objects.filter(action="audit.list", actor=super_admin).exists()

    def test_admin_sees_only_own_structure(self, client_for, admin_a, sage_femme, sage_femme_b):
        client_for(sage_femme).get("/api/v1/patients/")
        client_for(sage_femme_b).get("/api/v1/patients/")
        actors = {
            e["actor_id"] for e in client_for(admin_a).get("/api/v1/audit/logs/").json()["results"]
        }
        assert str(sage_femme.id) in actors and str(sage_femme_b.id) not in actors

    def test_clinicians_cannot_read_audit(self, client_for, sage_femme):
        assert client_for(sage_femme).get("/api/v1/audit/logs/").status_code == 403


class TestDashboard:
    def test_stats_scoped_to_structure(self, client_for, sage_femme, admin_a, patient):
        sf = client_for(sage_femme)
        cons = sf.post(
            "/api/v1/care/consultations/",
            {"patient": str(patient.id), "occurred_at": timezone.now().isoformat()},
            format="json",
        ).json()
        sf.post(f"/api/v1/care/consultations/{cons['id']}/validate/", {"version": 1}, format="json")
        stats = client_for(admin_a).get("/api/v1/dashboard/stats/").json()
        assert stats["consultations"]["validated"] == 1
        assert stats["usage"]["by_user"][0]["consultations"] == 1
        assert stats["record_completeness"] is None  # critères à définir cliniquement

    def test_super_admin_stats_by_structure(self, client_for, sage_femme, super_admin, patient):
        """Régression : les clés UUID de usage.by_structure provoquaient une erreur 500."""
        sf = client_for(sage_femme)
        cons = sf.post(
            "/api/v1/care/consultations/",
            {"patient": str(patient.id), "occurred_at": timezone.now().isoformat()},
            format="json",
        ).json()
        sf.post(f"/api/v1/care/consultations/{cons['id']}/validate/", {"version": 1}, format="json")
        r = client_for(super_admin).get("/api/v1/dashboard/stats/")
        assert r.status_code == 200
        assert r.json()["usage"]["by_structure"] == {str(sage_femme.structure_id): 1}

    def test_patient_and_specialist_have_no_dashboard(self, client_for, patient_user, gynecologue):
        assert client_for(patient_user).get("/api/v1/dashboard/stats/").status_code == 403
        assert client_for(gynecologue).get("/api/v1/dashboard/stats/").status_code == 403


def test_notifications_read_flow(client_for, sage_femme, infirmier, patient):
    client_for(infirmier).post(
        "/api/v1/alerts/",
        {"patient": str(patient.id), "severity": "info", "title": "Note"},
        format="json",
    )
    c = client_for(sage_femme)
    assert c.get("/api/v1/notifications/unread-count/").json()["unread"] == 1
    note = c.get("/api/v1/notifications/").json()["results"][0]
    assert "Awa" not in note["title"] + note["body"]  # aucune identité dans les notifications
    c.post(f"/api/v1/notifications/{note['id']}/read/")
    assert c.get("/api/v1/notifications/unread-count/").json()["unread"] == 0
    # Isolation : les notifications d'autrui sont introuvables.
    assert (
        client_for(infirmier).post(f"/api/v1/notifications/{note['id']}/read/").status_code == 404
    )


def test_error_envelope_format(client_for, sage_femme):
    r = client_for(sage_femme).post("/api/v1/care/consultations/", {}, format="json")
    body = r.json()
    assert r.status_code == 400
    assert body["code"] == "validation_error" and "patient" in body["errors"]
    r = client_for(sage_femme).get("/api/v1/care/consultations/", {"patient": "pas-un-uuid"})
    assert r.status_code == 400
