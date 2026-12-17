from rest_framework.routers import SimpleRouter

from .views import StructureViewSet

router = SimpleRouter()
router.register("", StructureViewSet, basename="structure")
urlpatterns = router.urls
