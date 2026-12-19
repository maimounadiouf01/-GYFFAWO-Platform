from django.conf import settings
from django.contrib import admin
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView
from rest_framework.routers import SimpleRouter

from apps.accounts.urls import user_urlpatterns
from apps.audit.views import AuditLogViewSet
from apps.care.views import RecordOverviewView, TimelineView

audit_router = SimpleRouter()
audit_router.register("logs", AuditLogViewSet, basename="audit-log")

api_v1 = [
    path("", include("apps.core.urls")),
    path("auth/", include("apps.accounts.urls")),
    path("users/", include(user_urlpatterns)),
    path("structures/", include("apps.structures.urls")),
    # Carnet numérique (synthèse) et chronologie d'un dossier
    path("patients/<uuid:patient_id>/record/", RecordOverviewView.as_view(), name="patient-record"),
    path("patients/<uuid:patient_id>/timeline/", TimelineView.as_view(), name="patient-timeline"),
    path("patients/", include("apps.patients.urls")),
    path("care/", include("apps.care.urls")),
    path("alerts/", include("apps.alerts.urls")),
    path("documents/", include("apps.documents.urls")),
    path("teleexpertise/", include("apps.teleexpertise.urls")),
    path("appointments/", include("apps.appointments.urls")),
    path("notifications/", include("apps.notifications.urls")),
    path("messaging/", include("apps.messaging.urls")),
    path("portal/", include("apps.portal.urls")),
    path("sync/", include("apps.sync.urls")),
    path("dashboard/", include("apps.dashboard.urls")),
    path("audit/", include(audit_router.urls)),
]

urlpatterns = [
    path(settings.ADMIN_URL, admin.site.urls),
    path("api/v1/", include(api_v1)),
]

if settings.DEBUG:  # documentation OpenAPI interactive : développement uniquement
    urlpatterns += [
        path("api/v1/schema/", SpectacularAPIView.as_view(), name="schema"),
        path("api/v1/docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="docs"),
    ]
