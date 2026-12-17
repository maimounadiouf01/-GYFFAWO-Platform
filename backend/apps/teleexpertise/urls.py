from rest_framework.routers import SimpleRouter

from .views import TeleexpertiseRequestViewSet

router = SimpleRouter()
router.register("requests", TeleexpertiseRequestViewSet, basename="teleexpertise-request")
urlpatterns = router.urls
