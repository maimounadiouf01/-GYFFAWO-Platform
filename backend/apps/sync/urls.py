from django.urls import path

from .views import ManifestView, PullView, PushView

urlpatterns = [
    path("manifest/", ManifestView.as_view(), name="sync-manifest"),
    path("push/", PushView.as_view(), name="sync-push"),
    path("pull/", PullView.as_view(), name="sync-pull"),
]
