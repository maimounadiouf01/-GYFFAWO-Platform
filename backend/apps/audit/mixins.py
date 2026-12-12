from . import services
from .services import Outcome


class AuditDeniedMixin:
    """À ajouter aux vues manipulant des données sensibles : trace les refus d'accès."""

    audit_resource_type = ""

    def permission_denied(self, request, message=None, code=None):
        if request.user and request.user.is_authenticated:
            services.record(
                action=f"{self.audit_resource_type}.access",
                outcome=Outcome.DENIED,
                request=request,
                resource_type=self.audit_resource_type,
                resource_id=self.kwargs.get("pk", ""),
            )
        super().permission_denied(request, message=message, code=code)
