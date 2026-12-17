from rest_framework.routers import SimpleRouter

from .views import EmergencyAccessViewSet, PatientViewSet

router = SimpleRouter()
router.register("emergency-access", EmergencyAccessViewSet, basename="emergency-access")
router.register("", PatientViewSet, basename="patient")
urlpatterns = router.urls
