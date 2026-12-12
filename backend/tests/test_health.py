import pytest


def test_liveness(anon_client):
    r = anon_client.get("/api/v1/health/")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


@pytest.mark.django_db
def test_readiness_checks_database(anon_client):
    r = anon_client.get("/api/v1/health/ready/")
    assert r.status_code == 200
    assert r.json() == {"status": "ok", "database": "ok"}
