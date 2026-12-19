/** Navigation principale par rôle (affichage uniquement ; le serveur reste juge des droits). */
import type { Role } from "../api/types";
import type { IconName } from "../components/Icon";

export interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  end?: boolean;
  badge?: "notifications" | "messages";
}

export interface NavSection {
  title?: string;
  items: NavItem[];
}

const notifications: NavItem = { to: "/notifications", label: "Notifications", icon: "bell", badge: "notifications" };
const messaging: NavItem = { to: "/messagerie", label: "Messagerie", icon: "messages", badge: "messages" };

export function navigationFor(role: Role): NavSection[] {
  switch (role) {
    case "sage_femme":
    case "infirmier":
      return [
        { items: [{ to: "/", label: "Tableau de bord", icon: "home", end: true }] },
        {
          title: "Suivi des patientes",
          items: [
            { to: "/patientes", label: "Patientes", icon: "users" },
            { to: "/alertes", label: "Alertes", icon: "alert" },
            { to: "/declarations", label: "Déclarations", icon: "clipboard" },
            { to: "/rendez-vous", label: "Rendez-vous", icon: "calendar" },
          ],
        },
        {
          title: "Coordination",
          items: [{ to: "/teleexpertise", label: "Téléexpertise", icon: "stethoscope" }, messaging, notifications],
        },
        { title: "Pilotage", items: [{ to: "/statistiques", label: "Statistiques", icon: "chart" }] },
        { title: "Appareil", items: [{ to: "/hors-ligne", label: "Saisies hors ligne", icon: "wifiOff" }] },
      ];
    case "gynecologue":
      return [
        { items: [{ to: "/", label: "Tableau de bord", icon: "home", end: true }] },
        {
          title: "Avis spécialisés",
          items: [
            { to: "/teleexpertise", label: "Demandes d'avis", icon: "stethoscope" },
            { to: "/patientes", label: "Dossiers partagés", icon: "folder" },
            messaging,
            notifications,
          ],
        },
      ];
    case "patiente":
      return [
        { items: [{ to: "/", label: "Mon espace", icon: "home", end: true }] },
        {
          title: "Mon suivi",
          items: [
            { to: "/mon-dossier", label: "Mon dossier", icon: "heart" },
            { to: "/mes-documents", label: "Mes documents", icon: "file" },
            { to: "/mes-messages", label: "Mes déclarations", icon: "clipboard" },
            { to: "/rendez-vous", label: "Rendez-vous", icon: "calendar" },
            messaging,
            notifications,
          ],
        },
      ];
    case "admin":
      return [
        { items: [{ to: "/", label: "Tableau de bord", icon: "chart", end: true }] },
        {
          title: "Administration",
          items: [
            { to: "/utilisateurs", label: "Comptes", icon: "users" },
            { to: "/structures", label: "Ma structure", icon: "building" },
            { to: "/statistiques", label: "Statistiques", icon: "activity" },
            { to: "/audit", label: "Journal d'audit", icon: "list" },
            messaging,
            notifications,
          ],
        },
      ];
    case "super_admin":
      return [
        { items: [{ to: "/", label: "Vue globale", icon: "chart", end: true }] },
        {
          title: "Plateforme",
          items: [
            { to: "/structures", label: "Structures", icon: "building" },
            { to: "/utilisateurs", label: "Comptes", icon: "users" },
            { to: "/statistiques", label: "Statistiques", icon: "activity" },
            { to: "/audit", label: "Journal d'audit", icon: "list" },
          ],
        },
        {
          title: "Sécurité",
          items: [{ to: "/urgence", label: "Accès d'urgence", icon: "shieldAlert" }, messaging, notifications],
        },
      ];
  }
}
