"""Permissions DRF fondées sur les rôles.

Deux niveaux (défense en profondeur) :
1. Permission de VUE (ici) : ce rôle a-t-il le droit d'utiliser ce point d'accès ?
2. Politique d'OBJET (policies.py de chaque module) : ce rôle a-t-il le droit
   d'accéder à CET enregistrement (structure, relation de prise en charge) ?
"""

from rest_framework.permissions import BasePermission

from .roles import FIELD_CLINICIANS, SPECIALISTS, Role


class HasRole(BasePermission):
    allowed_roles: frozenset = frozenset()

    def has_permission(self, request, view) -> bool:
        user = request.user
        return bool(
            user and user.is_authenticated and user.is_active and user.role in self.allowed_roles
        )


class IsFieldClinician(HasRole):
    allowed_roles = FIELD_CLINICIANS


class IsSpecialist(HasRole):
    allowed_roles = SPECIALISTS


class IsSuperAdmin(HasRole):
    allowed_roles = frozenset({Role.SUPER_ADMIN})
