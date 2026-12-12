from django.contrib import admin

from .models import User


@admin.register(User)
class UserAdmin(admin.ModelAdmin):
    list_display = ("email", "last_name", "first_name", "role", "structure", "is_active")
    list_filter = ("role", "structure", "is_active")
    search_fields = ("email", "last_name", "first_name")
    exclude = ("password", "user_permissions", "groups")  # pas de gestion de mot de passe ici
    readonly_fields = ("last_login", "date_joined")
