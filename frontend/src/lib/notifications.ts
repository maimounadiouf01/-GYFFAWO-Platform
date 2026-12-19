/** Destination d'une notification (ouverte ensuite avec les droits du compte connecté). */
import type { Notification, Role } from "../api/types";

export const NOTIFICATION_KIND_LABELS: Record<string, string> = {
  appointment: "Rendez-vous",
  message: "Message",
  teleexpertise: "Téléexpertise",
  alert: "Alerte",
  referral: "Référence",
  record: "Dossier",
  declaration: "Déclaration",
  security: "Sécurité",
};

export function notificationTarget(item: Pick<Notification, "resource_type" | "resource_id" | "kind">, role: Role): string | null {
  const id = item.resource_id;
  const field = role === "sage_femme" || role === "infirmier";
  if (role === "patiente" && ["consultation", "document", "prescription", "care_instruction"].includes(item.resource_type)) return "/mon-dossier";
  switch (item.resource_type) {
    case "patient":
      return id && role !== "patiente" ? `/patientes/${id}` : null;
    case "conversation":
      return id ? `/messagerie/${id}` : "/messagerie";
    case "appointment":
      return "/rendez-vous";
    case "teleexpertise_request":
      return role === "patiente" ? null : id ? `/teleexpertise/${id}` : "/teleexpertise";
    case "alert":
      return field ? "/alertes" : null;
    case "self_report":
      if (role === "patiente") return "/mes-messages";
      return field ? "/declarations" : null;
    case "emergency_access":
      return role === "admin" || role === "super_admin" ? "/audit" : null;
    case "referral":
      return field ? "/patientes" : null;
    default:
      return null;
  }
}
