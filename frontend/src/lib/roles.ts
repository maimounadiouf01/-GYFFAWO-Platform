/**
 * Règles d'AFFICHAGE par rôle. Elles choisissent l'espace et masquent les actions
 * inutiles ; elles n'autorisent rien : le serveur revérifie chaque requête
 * (apps/accounts/permissions.py, apps/patients/policies.py).
 */
import type { Role, User } from "../api/types";

export const isFieldClinician = (role: Role) => role === "sage_femme" || role === "infirmier";
export const isSpecialist = (role: Role) => role === "gynecologue";
export const isClinician = (role: Role) => isFieldClinician(role) || isSpecialist(role);
export const isAdministrator = (role: Role) => role === "admin" || role === "super_admin";
export const isPatient = (role: Role) => role === "patiente";

/** Lecture du dossier : soignants, gynécologue (demandes acceptées), super-admin (bris de glace). */
export const canReadRecords = (role: Role) => isClinician(role) || role === "super_admin";
/** Écriture clinique : sages-femmes et infirmier·ères uniquement (writable_patients). */
export const canWriteRecords = (role: Role) => isFieldClinician(role);
/** settings.PRESCRIBER_ROLES (sage_femme, infirmier par défaut). */
export const canPrescribe = (role: Role) => isFieldClinician(role);
/** Statistiques : soignants de terrain, admin (sa structure), super-admin. */
export const canSeeStats = (role: Role) => isFieldClinician(role) || isAdministrator(role);
/** Rendez-vous : patientes et soignants de terrain. */
export const canUseAppointments = (role: Role) => isPatient(role) || isFieldClinician(role);

/** Rôles qu'un administrateur peut attribuer (accounts.roles). */
export function assignableRoles(actor: User): Role[] {
  if (actor.role === "super_admin") return ["sage_femme", "infirmier", "gynecologue", "admin", "patiente"];
  if (actor.role === "admin") return ["sage_femme", "infirmier", "gynecologue"];
  return [];
}

/** Rôles devant être rattachés à une structure (STRUCTURE_REQUIRED). */
export const requiresStructure = (role: Role) => role === "sage_femme" || role === "infirmier" || role === "admin";
