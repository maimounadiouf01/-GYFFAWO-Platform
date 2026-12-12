from django.db import models


class Role(models.TextChoices):
    SAGE_FEMME = "sage_femme", "Sage-femme"
    INFIRMIER = "infirmier", "Infirmier·ère"
    GYNECOLOGUE = "gynecologue", "Gynécologue-obstétricien"
    ADMIN = "admin", "Administrateur de structure"
    SUPER_ADMIN = "super_admin", "Super-administrateur"


# Soignants de première ligne : accès aux dossiers de LEUR structure.
FIELD_CLINICIANS = frozenset({Role.SAGE_FEMME, Role.INFIRMIER})
# Spécialistes : accès uniquement aux dossiers qui leur sont transmis (phase 3).
SPECIALISTS = frozenset({Role.GYNECOLOGUE})
# Rôles d'administration : AUCUN accès au contenu médical par défaut.
ADMINISTRATORS = frozenset({Role.ADMIN, Role.SUPER_ADMIN})
