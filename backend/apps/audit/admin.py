from django.contrib import admin

from .models import AuditLog


@admin.register(AuditLog)
class AuditLogAdmin(admin.ModelAdmin):
    """Consultation seule."""

    list_display = ("occurred_at", "actor", "actor_role", "action", "resource_type", "outcome")
    list_filter = ("action", "outcome", "actor_role")
    search_fields = ("resource_id", "actor__email")

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
