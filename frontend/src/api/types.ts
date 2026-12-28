/**
 * Types du contrat d'API GYFFAWO v1.
 *
 * Source de vérité : les serializers du backend (backend/apps/*) et
 * docs/api/openapi.yaml. Chaque interface reprend exactement les champs exposés.
 */

export type Role =
  | "patiente"
  | "sage_femme"
  | "infirmier"
  | "gynecologue"
  | "admin"
  | "super_admin";

export type UUID = string;
/** Date ISO 8601 (AAAA-MM-JJ). */
export type ISODate = string;
/** Horodatage ISO 8601. */
export type ISODateTime = string;

export interface Page<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

// --- Comptes -------------------------------------------------------------

/** MeSerializer (auth/login, auth/me). */
export interface User {
  id: UUID;
  email: string;
  first_name: string;
  last_name: string;
  phone: string;
  role: Role;
  structure_id: UUID | null;
  structure_name: string | null;
  patient_id: UUID | null;
}

export interface LoginResponse {
  access: string;
  access_expires_at: ISODateTime;
  user: User;
}

export interface RefreshResponse {
  access: string;
  access_expires_at: ISODateTime;
}

/** UserAdminSerializer (users/). */
export interface ManagedUser {
  id: UUID;
  email: string;
  first_name: string;
  last_name: string;
  phone: string;
  role: Role;
  structure_id: UUID | null;
  is_active: boolean;
  is_locked: boolean;
  date_joined: ISODateTime;
  last_login: ISODateTime | null;
}

export type StructureKind = "poste_sante" | "centre_sante" | "hopital";

/** StructureSerializer. */
export interface Structure {
  id: UUID;
  name: string;
  /** Code de structure (préfixe des n° de dossier) ; figé dès le premier dossier numéroté. */
  code: string;
  code_locked: boolean;
  kind: StructureKind;
  region: string;
  district: string;
  is_active: boolean;
  created_at: ISODateTime;
}

// --- Patientes -----------------------------------------------------------

/** PatientSerializer. */
export interface Patient {
  id: UUID;
  structure_id: UUID;
  record_number: string;
  first_name: string;
  last_name: string;
  birth_date: ISODate | null;
  phone: string;
  locality: string;
  emergency_contact_name: string;
  emergency_contact_phone: string;
  has_account: boolean;
  structure_name: string;
  structure_code: string;
  created_by_name: string | null;
  created_by_role: Role | null;
  version: number;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export type ConsentKind = "care_data" | "teleexpertise" | "patient_portal";
export type ConsentMethod = "oral" | "written" | "online";

export interface Consent {
  id: UUID;
  kind: ConsentKind;
  granted: boolean;
  method: ConsentMethod;
  notes: string;
  recorded_by_id: UUID | null;
  recorded_at: ISODateTime;
}

export interface LinkCode {
  code: string;
  expires_at: ISODateTime;
}

export interface EmergencyAccess {
  id: UUID;
  patient_id: UUID;
  justification: string;
  created_at: ISODateTime;
  expires_at: ISODateTime;
  revoked_at: ISODateTime | null;
  is_active: boolean;
}

/** RevisionSerializer (`GET …/{id}/history/`) : état AVANT chaque modification. */
export interface Revision {
  id: UUID;
  version: number;
  change: string;
  snapshot: Record<string, unknown>;
  changed_by_id: UUID | null;
  changed_at: ISODateTime;
}

// --- Dossier médical -----------------------------------------------------

export type RecordStatus = "active" | "entered_in_error";

/** Champs communs (COMMON_FIELDS) des données du dossier. */
export interface ClinicalEntry {
  id: UUID;
  patient: UUID;
  status: RecordStatus;
  void_reason: string;
  recorded_by_id: UUID | null;
  version: number;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export type BloodGroup = "A" | "B" | "AB" | "O" | "unknown";
export type Rhesus = "positive" | "negative" | "unknown";

export interface MedicalProfile extends ClinicalEntry {
  blood_group: BloodGroup;
  rhesus: Rhesus;
  allergies: string;
  chronic_conditions: string;
  notes: string;
}

export type AntecedentCategory =
  | "medical"
  | "surgical"
  | "gynecological"
  | "obstetrical"
  | "family"
  | "allergy"
  | "other";

export interface Antecedent extends ClinicalEntry {
  category: AntecedentCategory;
  label: string;
  details: string;
  onset_date: ISODate | null;
  extra: Record<string, unknown>;
}

export interface Pregnancy extends ClinicalEntry {
  state: "ongoing" | "ended";
  last_menstrual_period: ISODate | null;
  estimated_due_date: ISODate | null;
  gravidity: number | null;
  parity: number | null;
  end_date: ISODate | null;
  outcome: string;
  notes: string;
  extra: Record<string, unknown>;
}

export type ConsultationKind = "prenatal" | "gynecological" | "postnatal" | "other";
export type ConsultationStatus = "draft" | "validated" | "entered_in_error";

export interface Consultation extends Omit<ClinicalEntry, "status"> {
  status: ConsultationStatus;
  kind: ConsultationKind;
  pregnancy: UUID | null;
  structure_id: UUID | null;
  occurred_at: ISODateTime;
  reason: string;
  history: string;
  symptoms: string;
  examination: string;
  assessment: string;
  plan: string;
  extra: Record<string, unknown>;
  shared_with_patient: boolean;
  patient_summary: string;
  validated_at: ISODateTime | null;
  validated_by_id: UUID | null;
}

/** Les décimaux arrivent en chaîne (DecimalField DRF). */
export type Decimal = string | number;

export interface VitalSigns extends ClinicalEntry {
  consultation: UUID | null;
  measured_at: ISODateTime;
  systolic_bp: number | null;
  diastolic_bp: number | null;
  pulse: number | null;
  temperature_c: Decimal | null;
  weight_kg: Decimal | null;
  height_cm: Decimal | null;
  fundal_height_cm: Decimal | null;
  fetal_heart_rate: number | null;
  notes: string;
  extra: Record<string, unknown>;
}

export type ExamCategory = "biology" | "imaging" | "rapid_test" | "other";

export interface ExamResult extends ClinicalEntry {
  consultation: UUID | null;
  category: ExamCategory;
  name: string;
  performed_on: ISODate | null;
  result: string;
  document: UUID | null;
}

export interface Prescription extends ClinicalEntry {
  consultation: UUID | null;
  medication: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions: string;
  stopped_at: ISODate | null;
  shared_with_patient: boolean;
}

export interface CareInstruction extends ClinicalEntry {
  consultation: UUID | null;
  title: string;
  content: string;
  visible_to_patient: boolean;
}

export type ReferralDecision =
  | "local_care"
  | "enhanced_monitoring"
  | "scheduled_review"
  | "referral"
  | "emergency_referral";
export type ReferralState = "decided" | "sent" | "received" | "completed" | "cancelled";

export interface Referral extends ClinicalEntry {
  consultation: UUID | null;
  teleexpertise_request: UUID | null;
  decision: ReferralDecision;
  state: ReferralState;
  from_structure_id: UUID;
  to_structure: UUID | null;
  destination_label: string;
  reason: string;
  notes: string;
  sent_at: ISODateTime | null;
  received_at: ISODateTime | null;
  completed_at: ISODateTime | null;
}

export type AlertSeverity = "info" | "warning" | "critical";
export type AlertState = "open" | "acknowledged" | "resolved";

export interface MedicalAlert extends ClinicalEntry {
  consultation: UUID | null;
  source: string;
  protocol_version: string;
  severity: AlertSeverity;
  title: string;
  description: string;
  state: AlertState;
  acknowledged_at: ISODateTime | null;
  acknowledged_by_id: UUID | null;
  resolved_at: ISODateTime | null;
  resolved_by_id: UUID | null;
  resolution_note: string;
}

export type DocumentCategory = "exam_result" | "imaging" | "report" | "audio" | "other";

export interface MedicalDocument extends ClinicalEntry {
  consultation: UUID | null;
  category: DocumentCategory;
  title: string;
  origin: "professional" | "patient";
  content_type: string;
  size_bytes: number;
  sha256: string;
  shared_with_patient: boolean;
}

export type SelfReportCategory = "symptom" | "measurement" | "question" | "information";

export interface SelfReport {
  id: UUID;
  patient_id: UUID;
  category: SelfReportCategory;
  content: string;
  reviewed_at: ISODateTime | null;
  reviewed_by_id: UUID | null;
  version: number;
  created_at: ISODateTime;
}

/** Vue soignant d'une déclaration (`GET care/self-reports/`). */
export interface StaffSelfReport extends SelfReport {
  reference: string;
  status: "pending" | "reviewed";
  patient_record_number: string;
  patient_name: string;
  structure_name: string;
  submitted_by_name: string | null;
  submitted_by_role: Role;
  reviewed_by_name: string | null;
}

/** `GET patients/{id}/record/` (care.selectors.record_overview). */
export interface RecordOverview {
  patient: {
    id: UUID;
    record_number: string;
    first_name: string;
    last_name: string;
    birth_date: ISODate | null;
    age_years: number | null;
    locality: string;
    structure_id: UUID;
  };
  medical_profile:
    | (Pick<MedicalProfile, "blood_group" | "rhesus" | "allergies" | "chronic_conditions" | "notes"> & {
        id: UUID;
      })
    | null;
  ongoing_pregnancy:
    | (Pick<
        Pregnancy,
        "last_menstrual_period" | "estimated_due_date" | "gravidity" | "parity" | "notes"
      > & { id: UUID })
    | null;
  antecedents: (Pick<Antecedent, "category" | "label" | "details" | "onset_date"> & { id: UUID })[];
  latest_vital_signs: (Pick<
    VitalSigns,
    | "measured_at"
    | "systolic_bp"
    | "diastolic_bp"
    | "pulse"
    | "temperature_c"
    | "weight_kg"
    | "fundal_height_cm"
    | "fetal_heart_rate"
  > & { id: UUID })[];
  recent_consultations: (Pick<
    Consultation,
    "kind" | "occurred_at" | "reason" | "assessment" | "plan" | "status"
  > & { id: UUID })[];
  recent_exams: (Pick<ExamResult, "category" | "name" | "performed_on" | "result"> & { id: UUID })[];
  active_prescriptions: (Pick<Prescription, "medication" | "dosage" | "frequency" | "duration"> & {
    id: UUID;
  })[];
  open_alerts: (Pick<MedicalAlert, "severity" | "title" | "state" | "created_at"> & { id: UUID })[];
  open_referrals: (Pick<Referral, "decision" | "state" | "reason"> & { id: UUID })[];
  open_teleexpertise_requests: {
    id: UUID;
    mode: TeleMode;
    priority: TelePriority;
    status: TeleStatus;
    submitted_at: ISODateTime | null;
  }[];
}

export interface TimelineEvent {
  type: string;
  id: UUID;
  occurred_at: ISODateTime;
  title: string;
  status?: string | null;
  state?: string;
  severity?: AlertSeverity;
  request_id?: UUID;
}

// --- Téléexpertise -------------------------------------------------------

export type TeleMode = "teleexpertise" | "teleassistance";
export type TelePriority = "routine" | "urgent" | "emergency";
export type TeleStatus =
  | "draft"
  | "submitted"
  | "accepted"
  | "info_requested"
  | "answered"
  | "closed"
  | "cancelled";

/** TeleexpertiseRequestSerializer : vue complète (demandeur ou spécialiste assigné). */
export interface TeleRequest {
  id: UUID;
  patient: UUID;
  consultation: UUID | null;
  requester_id: UUID;
  requester_structure_id: UUID;
  requester_structure_name: string;
  requester_name: string | null;
  patient_record_number: string;
  specialist: UUID | null;
  specialist_name: string | null;
  mode: TeleMode;
  priority: TelePriority;
  status: TeleStatus;
  reason: string;
  question: string;
  clinical_summary: Record<string, unknown>;
  summary_generated_at: ISODateTime | null;
  summary_validated_at: ISODateTime | null;
  attachments: UUID[];
  session_url: string;
  session_scheduled_at: ISODateTime | null;
  final_decision: string;
  submitted_at: ISODateTime | null;
  accepted_at: ISODateTime | null;
  answered_at: ISODateTime | null;
  closed_at: ISODateTime | null;
  version: number;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

/** SpecialistSerializer : identité professionnelle minimale (sans coordonnées). */
export interface Specialist {
  id: UUID;
  first_name: string;
  last_name: string;
}

/** PoolItemSerializer : vue réduite d'une demande en file commune. */
export interface TelePoolItem {
  id: UUID;
  mode: TeleMode;
  priority: TelePriority;
  status: TeleStatus;
  reason: string;
  requester_structure_name: string;
  submitted_at: ISODateTime | null;
  in_pool: true;
}

export type TeleListItem = TeleRequest | TelePoolItem;

export const isPoolItem = (item: TeleListItem): item is TelePoolItem =>
  (item as TelePoolItem).in_pool === true;

export type TeleMessageKind = "message" | "info_request" | "info_response";

export interface TeleMessage {
  id: UUID;
  kind: TeleMessageKind;
  body: string;
  document: UUID | null;
  author_id: UUID;
  author_role: Role;
  created_at: ISODateTime;
}

export type OpinionRecommendation =
  | "conduct"
  | "monitoring"
  | "referral"
  | "teleassistance"
  | "other";

/** Téléassistance : disponibilité de la vidéo (aucun secret exposé). */
export interface VideoStatus {
  enabled: boolean;
  provider: "jaas";
  join_early_minutes: number;
}

/** Entrée en séance JaaS : jeton de courte durée, gardé en mémoire uniquement. */
export interface SessionJoin {
  domain: string;
  script_url: string;
  room_name: string;
  jwt: string;
  display_name: string;
  moderator: boolean;
  /** Expiration du jeton, en secondes Unix. */
  expires_at: number;
}

export interface SpecialistOpinion {
  id: UUID;
  opinion: string;
  recommendation: OpinionRecommendation;
  recommended_structure: UUID | null;
  audio: UUID | null;
  specialist_id: UUID;
  created_at: ISODateTime;
}

// --- Rendez-vous, notifications -----------------------------------------

export type AppointmentStatus =
  | "requested"
  | "confirmed"
  | "declined"
  | "cancelled"
  | "completed"
  | "no_show";

export interface Appointment {
  id: UUID;
  /** Référence courte dérivée de l'identifiant (RDV-XXXXXXXX). */
  reference: string;
  structure: UUID;
  structure_name: string;
  patient: UUID | null;
  patient_record_number: string | null;
  patient_name: string | null;
  patient_account: UUID | null;
  requested_by_name: string | null;
  requested_by_role: Role;
  handled_by: UUID | null;
  handled_by_name: string | null;
  requested_start: ISODateTime;
  scheduled_start: ISODateTime | null;
  reason: string;
  status: AppointmentStatus;
  response_note: string;
  version: number;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface Notification {
  id: UUID;
  kind: string;
  title: string;
  body: string;
  resource_type: string;
  resource_id: string | null;
  created_at: ISODateTime;
  read_at: ISODateTime | null;
  is_read: boolean;
  actor_name: string | null;
  actor_role: Role | "";
  structure_name: string | null;
  record_number: string;
  status: string;
}

export interface AppointmentStats {
  today: number;
  requested: number;
  confirmed_upcoming: number;
  cancelled: number;
}

export interface AppointmentHistoryEntry {
  occurred_at: ISODateTime;
  action: string;
  from_status: string | null;
  to_status: string | null;
  actor_name: string | null;
  actor_role: Role | "";
}

// --- Messagerie ----------------------------------------------------------

export interface MessagingContact {
  id: UUID;
  name: string;
  role: Role;
  structure_name: string | null;
}

export interface Conversation {
  id: UUID;
  interlocutor: MessagingContact;
  last_message: string | null;
  last_message_is_mine: boolean;
  last_message_at: ISODateTime | null;
  unread_count: number;
  created_at: ISODateTime;
}

export interface DirectMessage {
  id: UUID;
  conversation: UUID;
  sender: UUID;
  body: string;
  created_at: ISODateTime;
  is_mine: boolean;
  /** Message envoyé : l'interlocuteur a ouvert la conversation depuis. */
  read_by_recipient: boolean;
}

// --- Espace patiente -----------------------------------------------------

export interface PortalProfile {
  id: UUID;
  record_number: string;
  first_name: string;
  last_name: string;
  birth_date: ISODate | null;
  structure_name: string;
  phone: string;
  locality: string;
  emergency_contact_name: string;
  emergency_contact_phone: string;
  version: number;
}

export interface PortalDocument {
  id: UUID;
  category: DocumentCategory;
  title: string;
  origin: "professional" | "patient";
  content_type: string;
  size_bytes: number;
  created_at: ISODateTime;
}

export interface PortalRecord {
  profile: PortalProfile;
  pregnancies: { id: UUID; state: "ongoing" | "ended"; estimated_due_date: ISODate | null }[];
  consultations: {
    id: UUID;
    kind: ConsultationKind;
    occurred_at: ISODateTime;
    structure_name: string;
    patient_summary: string;
  }[];
  instructions: { id: UUID; title: string; content: string; created_at: ISODateTime }[];
  prescriptions: {
    id: UUID;
    medication: string;
    dosage: string;
    frequency: string;
    duration: string;
    instructions: string;
    stopped_at: ISODate | null;
    created_at: ISODateTime;
  }[];
  documents: PortalDocument[];
}

// --- Administration, statistiques, audit --------------------------------

export interface AuditLog {
  id: UUID;
  occurred_at: ISODateTime;
  actor_id: UUID | null;
  actor_email: string | null;
  actor_name: string | null;
  actor_role: string;
  structure_id: UUID | null;
  structure_name: string | null;
  structure_code: string | null;
  action: string;
  resource_type: string;
  resource_id: string;
  outcome: string;
  ip_address: string | null;
  metadata: Record<string, unknown>;
}

export interface DashboardStats {
  period: { from: ISODate; to: ISODate };
  structure_id: UUID | null;
  consultations: { validated: number; by_kind: Record<string, number> };
  alerts: { total: number; by_severity: Record<string, number>; open: number };
  teleexpertise: {
    submitted: number;
    by_status: Record<string, number>;
    by_priority: Record<string, number>;
    answered: number;
    average_response_hours: number | null;
  };
  referrals: { total: number; by_decision: Record<string, number> };
  usage: {
    by_structure: Record<string, number> | null;
    by_user: { user_id: UUID; name: string; consultations: number }[];
  };
  record_completeness: null;
}

// --- Synchronisation -----------------------------------------------------

export type SyncEntity =
  | "patient"
  | "medical_profile"
  | "antecedent"
  | "pregnancy"
  | "consultation"
  | "vital_signs"
  | "exam_result"
  | "prescription"
  | "care_instruction"
  | "alert"
  | "referral";

export interface SyncOperation {
  op_id: UUID;
  entity: SyncEntity;
  action: "create" | "update";
  id: UUID;
  base_version?: number;
  data: Record<string, unknown>;
  client_timestamp: ISODateTime;
}

export type SyncResultKind =
  | "applied"
  | "duplicate"
  | "conflict"
  | "rejected"
  | "forbidden"
  | "not_found"
  | "error";

export interface SyncResult {
  op_id: UUID;
  entity: SyncEntity;
  id: UUID;
  result: SyncResultKind;
  data?: Record<string, unknown>;
  current?: Record<string, unknown>;
  errors?: Record<string, string[]>;
  detail?: string;
  code?: string;
  replayed?: boolean;
}
