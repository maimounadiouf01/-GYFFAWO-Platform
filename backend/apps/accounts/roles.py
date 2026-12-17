from django.db import models


class Role(models.TextChoices):
    PATIENTE = "patiente", "Patiente"
    SAGE_FEMME = "sage_femme", "Sage-femme"
    INFIRMIER = "infirmier", "Infirmier·ère"
    GYNECOLOGUE = "gynecologue", "Gynécologue-obstétricien"
    ADMIN = "admin", "Administrateur de structure"
    SUPER_ADMIN = "super_admin", "Super-administrateur"


# Patientes : accès à leur propre espace uniquement (API /portal/).
PATIENTS = frozenset({Role.PATIENTE})
# Soignants de première ligne : dossiers de LEUR structure (et patientes qui y sont référées).
FIELD_CLINICIANS = frozenset({Role.SAGE_FEMME, Role.INFIRMIER})
# Spécialistes : uniquement les dossiers transmis par une demande de téléexpertise acceptée.
SPECIALISTS = frozenset({Role.GYNECOLOGUE})
# Professionnels de santé.
CLINICIANS = FIELD_CLINICIANS | SPECIALISTS
# Rôles d'administration : AUCUN accès au contenu médical par défaut.
ADMINISTRATORS = frozenset({Role.ADMIN, Role.SUPER_ADMIN})

# Rôles devant être rattachés à une structure de santé.
STRUCTURE_REQUIRED = frozenset({Role.SAGE_FEMME, Role.INFIRMIER, Role.ADMIN})
# Rôles qu'un administrateur de structure peut gérer (dans SA structure).
MANAGEABLE_BY_ADMIN = frozenset({Role.SAGE_FEMME, Role.INFIRMIER, Role.GYNECOLOGUE})
# Rôles qu'un super-administrateur peut attribuer par l'API (super_admin : CLI uniquement).
MANAGEABLE_BY_SUPER_ADMIN = MANAGEABLE_BY_ADMIN | {Role.ADMIN, Role.PATIENTE}
