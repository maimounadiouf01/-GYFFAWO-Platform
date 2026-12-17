from django.urls import path

from . import views

urlpatterns = [
    path("profile/", views.ProfileView.as_view(), name="portal-profile"),
    path("link/", views.LinkView.as_view(), name="portal-link"),
    path("record/", views.RecordView.as_view(), name="portal-record"),
    path("instructions/", views.InstructionsView.as_view(), name="portal-instructions"),
    path("prescriptions/", views.PrescriptionsView.as_view(), name="portal-prescriptions"),
    path("timeline/", views.TimelineView.as_view(), name="portal-timeline"),
    path("documents/", views.DocumentsView.as_view(), name="portal-documents"),
    path(
        "documents/<uuid:document_id>/download/",
        views.DocumentDownloadView.as_view(),
        name="portal-document-download",
    ),
    path("self-reports/", views.SelfReportsView.as_view(), name="portal-self-reports"),
]
