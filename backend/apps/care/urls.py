from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter()
router.register("medical-profiles", views.MedicalProfileViewSet, basename="medical-profile")
router.register("antecedents", views.AntecedentViewSet, basename="antecedent")
router.register("pregnancies", views.PregnancyViewSet, basename="pregnancy")
router.register("consultations", views.ConsultationViewSet, basename="consultation")
router.register("vital-signs", views.VitalSignsViewSet, basename="vital-signs")
router.register("exam-results", views.ExamResultViewSet, basename="exam-result")
router.register("prescriptions", views.PrescriptionViewSet, basename="prescription")
router.register("instructions", views.CareInstructionViewSet, basename="care-instruction")
router.register("referrals", views.ReferralViewSet, basename="referral")
router.register("self-reports", views.SelfReportViewSet, basename="self-report")
urlpatterns = router.urls
