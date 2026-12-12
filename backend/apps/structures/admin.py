from django.contrib import admin

from .models import Structure


@admin.register(Structure)
class StructureAdmin(admin.ModelAdmin):
    list_display = ("name", "kind", "region", "district", "is_active")
    list_filter = ("kind", "region", "is_active")
    search_fields = ("name",)
