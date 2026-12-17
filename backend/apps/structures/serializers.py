from rest_framework import serializers

from .models import Structure


class StructureSerializer(serializers.ModelSerializer):
    class Meta:
        model = Structure
        fields = ("id", "name", "kind", "region", "district", "is_active", "created_at")
        read_only_fields = ("id", "created_at")
