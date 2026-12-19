/**
 * Libellés français des valeurs d'énumération du backend (TextChoices).
 * Les listes cliniques restent provisoires côté backend : à valider par l'équipe médicale.
 */
import type {
  AlertSeverity,
  AlertState,
  AntecedentCategory,
  AppointmentStatus,
  BloodGroup,
  ConsentKind,
  ConsentMethod,
  ConsultationKind,
  ConsultationStatus,
  DocumentCategory,
  ExamCategory,
  OpinionRecommendation,
  ReferralDecision,
  ReferralState,
  Rhesus,
  Role,
  SelfReportCategory,
  StructureKind,
  TeleMessageKind,
  TeleMode,
  TelePriority,
  TeleStatus,
} from "../api/types";

export type Tone = "neutral" | "brand" | "info" | "success" | "warning" | "danger" | "muted" | "accent" | "sage";

export const ROLE_LABELS: Record<Role, string> = {
  patiente: "Patiente",
  sage_femme: "Sage-femme",
  infirmier: "Infirmier·ère",
  gynecologue: "Gynécologue-obstétricien·ne",
  admin: "Administrateur·rice de structure",
  super_admin: "Super-administrateur·rice",
};

export const ROLE_SHORT: Record<Role, string> = {
  patiente: "Patiente",
  sage_femme: "Sage-femme",
  infirmier: "Infirmier·ère",
  gynecologue: "Gynécologue",
  admin: "Administration",
  super_admin: "Super-admin",
};

export const STRUCTURE_KIND_LABELS: Record<StructureKind, string> = {
  poste_sante: "Poste de santé",
  centre_sante: "Centre de santé",
  hopital: "Hôpital / référence",
};

export const CONSULTATION_KIND_LABELS: Record<ConsultationKind, string> = {
  prenatal: "Consultation prénatale",
  gynecological: "Consultation gynécologique",
  postnatal: "Consultation postnatale",
  other: "Autre consultation",
};

export const CONSULTATION_STATUS: Record<ConsultationStatus, { label: string; tone: Tone }> = {
  draft: { label: "Brouillon", tone: "warning" },
  validated: { label: "Validée", tone: "success" },
  entered_in_error: { label: "Annulée (erreur)", tone: "muted" },
};

export const BLOOD_GROUP_LABELS: Record<BloodGroup, string> = {
  A: "A",
  B: "B",
  AB: "AB",
  O: "O",
  unknown: "Inconnu",
};

export const RHESUS_LABELS: Record<Rhesus, string> = {
  positive: "Positif (+)",
  negative: "Négatif (−)",
  unknown: "Inconnu",
};

export const ANTECEDENT_LABELS: Record<AntecedentCategory, string> = {
  medical: "Médical",
  surgical: "Chirurgical",
  gynecological: "Gynécologique",
  obstetrical: "Obstétrical",
  family: "Familial",
  allergy: "Allergie",
  other: "Autre",
};

export const EXAM_CATEGORY_LABELS: Record<ExamCategory, string> = {
  biology: "Biologie",
  imaging: "Imagerie / échographie",
  rapid_test: "Test rapide",
  other: "Autre",
};

export const DOCUMENT_CATEGORY_LABELS: Record<DocumentCategory, string> = {
  exam_result: "Résultat d'examen",
  imaging: "Image / échographie",
  report: "Compte rendu",
  audio: "Enregistrement audio",
  other: "Autre",
};

export const REFERRAL_DECISION_LABELS: Record<ReferralDecision, string> = {
  local_care: "Prise en charge locale",
  enhanced_monitoring: "Surveillance renforcée",
  scheduled_review: "Nouvel avis spécialisé programmé",
  referral: "Orientation vers un niveau supérieur",
  emergency_referral: "Référence en urgence",
};

/** Décisions qui impliquent un transfert (envoi possible vers une autre structure). */
export const TRANSFER_DECISIONS: ReferralDecision[] = ["referral", "emergency_referral"];

export const REFERRAL_STATE: Record<ReferralState, { label: string; tone: Tone }> = {
  decided: { label: "Décidée", tone: "info" },
  sent: { label: "Envoyée", tone: "brand" },
  received: { label: "Reçue", tone: "accent" },
  completed: { label: "Terminée", tone: "success" },
  cancelled: { label: "Annulée", tone: "muted" },
};

export const ALERT_SEVERITY: Record<AlertSeverity, { label: string; tone: Tone }> = {
  info: { label: "Information", tone: "info" },
  warning: { label: "Vigilance", tone: "warning" },
  critical: { label: "Critique", tone: "danger" },
};

export const ALERT_STATE: Record<AlertState, { label: string; tone: Tone }> = {
  open: { label: "À traiter", tone: "danger" },
  acknowledged: { label: "Prise en compte", tone: "warning" },
  resolved: { label: "Résolue", tone: "success" },
};

export const SELF_REPORT_LABELS: Record<SelfReportCategory, string> = {
  symptom: "Symptôme / gêne",
  measurement: "Mesure (poids, tension…)",
  question: "Question",
  information: "Information personnelle",
};

export const CONSENT_KIND_LABELS: Record<ConsentKind, string> = {
  care_data: "Traitement des données de suivi",
  teleexpertise: "Partage avec un spécialiste (téléexpertise)",
  patient_portal: "Accès en ligne au dossier par la patiente",
};

export const CONSENT_METHOD_LABELS: Record<ConsentMethod, string> = {
  oral: "Oral (recueilli par le soignant)",
  written: "Écrit / signé",
  online: "En ligne (par la patiente)",
};

export const TELE_MODE_LABELS: Record<TeleMode, string> = {
  teleexpertise: "Téléexpertise",
  teleassistance: "Téléassistance",
};

export const TELE_PRIORITY: Record<TelePriority, { label: string; tone: Tone }> = {
  routine: { label: "Normale", tone: "neutral" },
  urgent: { label: "Urgente", tone: "warning" },
  emergency: { label: "Très urgente", tone: "danger" },
};

export const TELE_STATUS: Record<TeleStatus, { label: string; tone: Tone }> = {
  draft: { label: "Brouillon", tone: "muted" },
  submitted: { label: "En attente", tone: "info" },
  accepted: { label: "Prise en charge", tone: "brand" },
  info_requested: { label: "Compléments demandés", tone: "warning" },
  answered: { label: "Avis rendu", tone: "success" },
  closed: { label: "Clôturée", tone: "neutral" },
  cancelled: { label: "Annulée", tone: "muted" },
};

export const TELE_MESSAGE_LABELS: Record<TeleMessageKind, string> = {
  message: "Message",
  info_request: "Demande de compléments",
  info_response: "Compléments fournis",
};

export const OPINION_LABELS: Record<OpinionRecommendation, string> = {
  conduct: "Conduite à tenir proposée",
  monitoring: "Surveillance particulière",
  referral: "Référence vers une structure adaptée",
  teleassistance: "Passage en téléassistance",
  other: "Autre",
};

export const APPOINTMENT_STATUS: Record<AppointmentStatus, { label: string; tone: Tone }> = {
  requested: { label: "Demandé", tone: "info" },
  confirmed: { label: "Confirmé", tone: "brand" },
  declined: { label: "Refusé", tone: "danger" },
  cancelled: { label: "Annulé", tone: "muted" },
  completed: { label: "Honoré", tone: "success" },
  no_show: { label: "Absence", tone: "warning" },
};

export const AUDIT_OUTCOME: Record<string, { label: string; tone: Tone }> = {
  success: { label: "Succès", tone: "success" },
  failure: { label: "Échec", tone: "warning" },
  denied: { label: "Refusé", tone: "danger" },
};

export const TIMELINE_LABELS: Record<string, string> = {
  consultation: "Consultation",
  vital_signs: "Constantes",
  exam_result: "Examen",
  prescription: "Prescription",
  care_instruction: "Consigne",
  instruction: "Consigne",
  pregnancy: "Grossesse",
  referral: "Orientation",
  alert: "Alerte",
  teleexpertise_request: "Téléexpertise",
  specialist_opinion: "Avis spécialisé",
  document: "Document",
  self_report: "Déclaration",
  appointment: "Rendez-vous",
};

export function labelOf<K extends string>(map: Record<K, string>, key: string | null | undefined, fallback = "—"): string {
  if (!key) return fallback;
  return (map as Record<string, string>)[key] ?? key;
}

export function optionsOf<K extends string>(map: Record<K, string>): [K, string][] {
  return Object.entries(map) as [K, string][];
}

// --- Journal d'audit : libellés lisibles -------------------------------------

const AUDIT_ENTITY_LABELS: Record<string, string> = {
  auth: "Authentification",
  account: "Compte",
  user: "Compte",
  structure: "Structure",
  patient: "Dossier patiente",
  medical_profile: "Profil médical",
  antecedent: "Antécédent",
  pregnancy: "Grossesse",
  consultation: "Consultation",
  vital_signs: "Constantes",
  exam_result: "Examen",
  prescription: "Prescription",
  care_instruction: "Consigne",
  alert: "Alerte",
  referral: "Orientation",
  document: "Document",
  appointment: "Rendez-vous",
  teleexpertise_request: "Téléexpertise",
  self_report: "Déclaration patiente",
  portal: "Espace patiente",
  sync: "Synchronisation",
  audit: "Journal d'audit",
  message: "Messagerie",
};

const AUDIT_VERB_LABELS: Record<string, string> = {
  login: "connexion",
  logout: "déconnexion",
  lockout: "verrouillage après échecs",
  password_change: "changement de mot de passe",
  register: "inscription",
  create: "création",
  update: "modification",
  read: "consultation",
  list: "liste consultée",
  history: "historique consulté",
  void: "annulation (saisie erronée)",
  access: "accès refusé",
  activate: "activation",
  deactivate: "désactivation",
  validate: "validation",
  submit: "soumission",
  accept: "prise en charge",
  answer: "avis rendu",
  close: "clôture",
  cancel: "annulation",
  attach: "pièce jointe ajoutée",
  info_request: "compléments demandés",
  info_response: "compléments fournis",
  regenerate_summary: "résumé régénéré",
  acknowledge: "prise en compte",
  resolve: "résolution",
  review: "lecture",
  download: "téléchargement",
  link: "liaison du compte",
  consent: "consentement enregistré",
  push: "envoi hors ligne",
  pull: "réception hors ligne",
  issue: "code de liaison généré",
  grant: "accès d'urgence ouvert",
  revoke: "accès d'urgence révoqué",
  record: "synthèse consultée",
  timeline: "chronologie consultée",
  profile: "profil consulté",
  instructions: "consignes consultées",
  prescriptions: "prescriptions consultées",
  documents: "documents consultés",
  confirm: "confirmation",
  decline: "refus",
  complete: "rendez-vous honoré",
  no_show: "absence constatée",
  open: "conversation ouverte",
  send: "envoi",
  receive: "réception",
  message: "message échangé",
};

/** « teleexpertise_request.accept » → « Téléexpertise · prise en charge ». */
export function describeAuditAction(action: string): string {
  const parts = action.split(".");
  const entity = AUDIT_ENTITY_LABELS[parts[0]] ?? parts[0];
  const verb = parts.length > 1 ? AUDIT_VERB_LABELS[parts[parts.length - 1]] ?? parts.slice(1).join(" ") : "";
  return verb ? `${entity} · ${verb}` : entity;
}
