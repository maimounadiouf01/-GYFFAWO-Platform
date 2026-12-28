/**
 * Catalogue des routes de l'API GYFFAWO v1 utilisées par le frontend.
 *
 * Chaque fonction correspond à une route RÉELLE du backend (config/urls.py et
 * apps/<module>/urls.py). Aucune route n'est inventée ici : une fonctionnalité sans
 * route backend n'a pas d'entrée dans ce fichier.
 */
import { downloadFile, http, type Query } from "./client";
import type {
  Antecedent,
  Specialist,
  Appointment,
  AppointmentHistoryEntry,
  AppointmentStats,
  AuditLog,
  Conversation,
  DirectMessage,
  MessagingContact,
  StaffSelfReport,
  CareInstruction,
  Consent,
  ConsentKind,
  ConsentMethod,
  Consultation,
  DashboardStats,
  EmergencyAccess,
  ExamResult,
  LinkCode,
  ManagedUser,
  MedicalAlert,
  MedicalDocument,
  MedicalProfile,
  Notification,
  OpinionRecommendation,
  Page,
  Patient,
  PortalDocument,
  PortalProfile,
  PortalRecord,
  Pregnancy,
  Prescription,
  RecordOverview,
  Referral,
  Revision,
  Role,
  SelfReport,
  SelfReportCategory,
  SpecialistOpinion,
  Structure,
  SyncOperation,
  SyncResult,
  TeleListItem,
  TeleMessage,
  TeleMessageKind,
  TeleRequest,
  SessionJoin,
  VideoStatus,
  TimelineEvent,
  User,
  UUID,
} from "./types";

const id = encodeURIComponent;

/** Ressource du dossier médical (care.framework.PatientRecordViewSet). */
function clinicalResource<T extends { id: UUID; version: number }, Create>(base: string) {
  return {
    list: (query: Query & { patient?: UUID }) => http.get<Page<T>>(base, { page_size: 100, ...query }),
    get: (itemId: UUID) => http.get<T>(`${base}${id(itemId)}/`),
    create: (body: Create & { id: UUID; patient: UUID }) => http.post<T>(base, body),
    update: (item: Pick<T, "id" | "version">, changes: Partial<Create>) =>
      http.patch<T>(`${base}${id(item.id)}/`, { ...changes, version: item.version }),
    void: (itemId: UUID, reason: string) => http.post<T>(`${base}${id(itemId)}/void/`, { reason }),
    history: (itemId: UUID) => http.get<Revision[]>(`${base}${id(itemId)}/history/`),
  };
}

type Editable<T, K extends keyof T> = Pick<T, K>;

export const api = {
  auth: {
    me: () => http.get<User>("/auth/me/"),
    updateMe: (changes: Pick<User, "first_name" | "last_name" | "phone">) =>
      http.patch<User>("/auth/me/", changes),
    register: (body: { email: string; password: string; first_name: string; last_name: string; phone?: string }) =>
      http.post<User>("/auth/register/", body),
    changePassword: (current_password: string, new_password: string) =>
      http.post<void>("/auth/password/change/", { current_password, new_password }),
  },

  health: {
    live: () => http.get<unknown>("/health/"),
    ready: () => http.get<unknown>("/health/ready/"),
  },

  patients: {
    list: (query: {
      search?: string;
      ordering?: "last_name" | "-last_name" | "record_number" | "created_at" | "-created_at" | "updated_at" | "-updated_at";
      account?: "true" | "false";
      origin?: "own" | "shared";
      page?: number;
      page_size?: number;
    }) => http.get<Page<Patient>>("/patients/", query),
    get: (patientId: UUID) => http.get<Patient>(`/patients/${id(patientId)}/`),
    create: (
      body: Editable<
        Patient,
        | "first_name"
        | "last_name"
        | "birth_date"
        | "phone"
        | "locality"
        | "emergency_contact_name"
        | "emergency_contact_phone"
      > & { id: UUID },
    ) => http.post<Patient>("/patients/", body),
    update: (patient: Pick<Patient, "id" | "version">, changes: Partial<Patient>) =>
      http.patch<Patient>(`/patients/${id(patient.id)}/`, { ...changes, version: patient.version }),
    history: (patientId: UUID) => http.get<Revision[]>(`/patients/${id(patientId)}/history/`),
    record: (patientId: UUID) => http.get<RecordOverview>(`/patients/${id(patientId)}/record/`),
    timeline: (patientId: UUID, limit = 200) =>
      http.get<{ results: TimelineEvent[] }>(`/patients/${id(patientId)}/timeline/`, { limit }),
    linkCode: (patientId: UUID) => http.post<LinkCode>(`/patients/${id(patientId)}/link-code/`),
    consents: (patientId: UUID) => http.get<Consent[]>(`/patients/${id(patientId)}/consents/`),
    addConsent: (
      patientId: UUID,
      body: { kind: ConsentKind; granted: boolean; method: Exclude<ConsentMethod, "online">; notes: string },
    ) => http.post<Consent>(`/patients/${id(patientId)}/consents/`, body),
  },

  emergency: {
    list: (page = 1) => http.get<Page<EmergencyAccess>>("/patients/emergency-access/", { page }),
    open: (body: { patient_id: UUID; justification: string; duration_minutes: number }) =>
      http.post<EmergencyAccess>("/patients/emergency-access/", body),
    revoke: (grantId: UUID) => http.post<EmergencyAccess>(`/patients/emergency-access/${id(grantId)}/revoke/`),
  },

  care: {
    medicalProfiles: clinicalResource<
      MedicalProfile,
      Editable<MedicalProfile, "blood_group" | "rhesus" | "allergies" | "chronic_conditions" | "notes">
    >("/care/medical-profiles/"),
    antecedents: clinicalResource<
      Antecedent,
      Editable<Antecedent, "category" | "label" | "details" | "onset_date">
    >("/care/antecedents/"),
    pregnancies: clinicalResource<
      Pregnancy,
      Editable<
        Pregnancy,
        "state" | "last_menstrual_period" | "estimated_due_date" | "gravidity" | "parity" | "end_date" | "outcome" | "notes"
      >
    >("/care/pregnancies/"),
    consultations: {
      ...clinicalResource<
        Consultation,
        Editable<
          Consultation,
          | "kind"
          | "pregnancy"
          | "occurred_at"
          | "reason"
          | "history"
          | "symptoms"
          | "examination"
          | "assessment"
          | "plan"
          | "shared_with_patient"
          | "patient_summary"
        >
      >("/care/consultations/"),
      validate: (item: Pick<Consultation, "id" | "version">) =>
        http.post<Consultation>(`/care/consultations/${id(item.id)}/validate/`, { version: item.version }),
    },
    vitalSigns: clinicalResource<
      import("./types").VitalSigns,
      {
        consultation: UUID | null;
        measured_at: string;
        systolic_bp: number | null;
        diastolic_bp: number | null;
        pulse: number | null;
        temperature_c: number | null;
        weight_kg: number | null;
        height_cm: number | null;
        fundal_height_cm: number | null;
        fetal_heart_rate: number | null;
        notes: string;
      }
    >("/care/vital-signs/"),
    examResults: clinicalResource<
      ExamResult,
      Editable<ExamResult, "consultation" | "category" | "name" | "performed_on" | "result" | "document">
    >("/care/exam-results/"),
    prescriptions: clinicalResource<
      Prescription,
      Editable<
        Prescription,
        "consultation" | "medication" | "dosage" | "frequency" | "duration" | "instructions" | "stopped_at" | "shared_with_patient"
      >
    >("/care/prescriptions/"),
    instructions: clinicalResource<
      CareInstruction,
      Editable<CareInstruction, "consultation" | "title" | "content" | "visible_to_patient">
    >("/care/instructions/"),
    referrals: {
      ...clinicalResource<
        Referral,
        Editable<Referral, "consultation" | "decision" | "to_structure" | "destination_label" | "reason" | "notes">
      >("/care/referrals/"),
      action: (item: Pick<Referral, "id">, action: "send" | "receive" | "complete" | "cancel") =>
        http.post<Referral>(`/care/referrals/${id(item.id)}/${action}/`),
    },
    selfReports: {
      list: (query: {
        patient?: UUID;
        reviewed?: "true" | "false" | "";
        category?: string;
        from?: string;
        to?: string;
        search?: string;
        page?: number;
        page_size?: number;
      }) => http.get<Page<StaffSelfReport>>("/care/self-reports/", query),
      get: (reportId: UUID) => http.get<StaffSelfReport>(`/care/self-reports/${id(reportId)}/`),
      review: (reportId: UUID) => http.post<StaffSelfReport>(`/care/self-reports/${id(reportId)}/review/`),
    },
  },

  alerts: {
    ...clinicalResource<MedicalAlert, Editable<MedicalAlert, "consultation" | "severity" | "title" | "description">>(
      "/alerts/",
    ),
    acknowledge: (alertId: UUID) => http.post<MedicalAlert>(`/alerts/${id(alertId)}/acknowledge/`),
    resolve: (alertId: UUID, resolution_note: string) =>
      http.post<MedicalAlert>(`/alerts/${id(alertId)}/resolve/`, { resolution_note }),
  },

  documents: {
    list: (query: { patient: UUID; page_size?: number }) =>
      http.get<Page<MedicalDocument>>("/documents/", { page_size: 100, ...query }),
    upload: (form: FormData) => http.upload<MedicalDocument>("/documents/", form),
    /** Seules les métadonnées sont modifiables (le fichier ne peut pas être remplacé). */
    update: (doc: Pick<MedicalDocument, "id" | "version">, changes: Partial<Pick<MedicalDocument, "title" | "category" | "shared_with_patient">>) =>
      http.patch<MedicalDocument>(`/documents/${id(doc.id)}/`, { ...changes, version: doc.version }),
    history: (documentId: UUID) => http.get<Revision[]>(`/documents/${id(documentId)}/history/`),
    void: (documentId: UUID, reason: string) =>
      http.post<MedicalDocument>(`/documents/${id(documentId)}/void/`, { reason }),
    download: (doc: Pick<MedicalDocument, "id" | "title">) =>
      downloadFile(`/documents/${id(doc.id)}/download/`, doc.title),
  },

  tele: {
    list: (query: { scope?: "pool" | "mine"; status?: string; priority?: string; ordering?: "urgency"; patient?: UUID; page?: number }) =>
      http.get<Page<TeleListItem>>("/teleexpertise/requests/", query),
    get: (requestId: UUID) => http.get<TeleListItem>(`/teleexpertise/requests/${id(requestId)}/`),
    /** Spécialistes sollicitables nommément (soignants demandeurs uniquement). */
    specialists: () => http.get<Specialist[]>("/teleexpertise/requests/specialists/"),
    create: (body: {
      id: UUID;
      patient: UUID;
      consultation?: UUID | null;
      specialist?: UUID | null;
      mode: TeleRequest["mode"];
      priority: TeleRequest["priority"];
      reason: string;
      question: string;
    }) => http.post<TeleRequest>("/teleexpertise/requests/", body),
    update: (
      item: Pick<TeleRequest, "id" | "version">,
      changes: Partial<Pick<TeleRequest, "reason" | "question" | "priority" | "mode" | "clinical_summary">>,
    ) => http.patch<TeleRequest>(`/teleexpertise/requests/${id(item.id)}/`, { ...changes, version: item.version }),
    regenerateSummary: (requestId: UUID) =>
      http.post<TeleRequest>(`/teleexpertise/requests/${id(requestId)}/regenerate-summary/`),
    attach: (requestId: UUID, document: UUID) =>
      http.post<TeleRequest>(`/teleexpertise/requests/${id(requestId)}/attachments/`, { document }),
    submit: (item: Pick<TeleRequest, "id" | "version">) =>
      http.post<TeleRequest>(`/teleexpertise/requests/${id(item.id)}/submit/`, {
        version: item.version,
        summary_reviewed: true,
      }),
    accept: (requestId: UUID) => http.post<TeleRequest>(`/teleexpertise/requests/${id(requestId)}/accept/`),
    messages: (requestId: UUID) => http.get<TeleMessage[]>(`/teleexpertise/requests/${id(requestId)}/messages/`),
    sendMessage: (requestId: UUID, body: { kind: TeleMessageKind; body: string; document?: UUID | null }) =>
      http.post<TeleMessage>(`/teleexpertise/requests/${id(requestId)}/messages/`, body),
    opinions: (requestId: UUID) =>
      http.get<SpecialistOpinion[]>(`/teleexpertise/requests/${id(requestId)}/opinions/`),
    giveOpinion: (
      requestId: UUID,
      body: { opinion: string; recommendation: OpinionRecommendation; recommended_structure?: UUID | null },
    ) => http.post<SpecialistOpinion>(`/teleexpertise/requests/${id(requestId)}/opinions/`, body),
    close: (requestId: UUID, final_decision: string) =>
      http.post<TeleRequest>(`/teleexpertise/requests/${id(requestId)}/close/`, { final_decision }),
    /** Téléassistance : disponibilité de la vidéo sur ce serveur (JaaS configuré ou non). */
    videoStatus: () => http.get<VideoStatus>("/teleexpertise/requests/video-status/"),
    /** Spécialiste en charge : planifie ou replanifie la séance vidéo. */
    scheduleSession: (requestId: UUID, scheduled_at: string) =>
      http.post<TeleRequest>(`/teleexpertise/requests/${id(requestId)}/session/`, { scheduled_at }),
    cancelSession: (requestId: UUID) => http.delete<TeleRequest>(`/teleexpertise/requests/${id(requestId)}/session/`),
    /** Participants : jeton d'entrée de courte durée (gardé en mémoire, jamais stocké). */
    joinSession: (requestId: UUID) => http.post<SessionJoin>(`/teleexpertise/requests/${id(requestId)}/session/join/`),
    cancel: (requestId: UUID) => http.post<TeleRequest>(`/teleexpertise/requests/${id(requestId)}/cancel/`),
  },

  appointments: {
    list: (query: {
      status?: string;
      upcoming?: "true";
      from?: string;
      to?: string;
      structure?: UUID;
      handled_by?: UUID;
      patient?: UUID;
      search?: string;
      ordering?: "date" | "-date" | "status" | "-created_at" | "";
      page?: number;
      page_size?: number;
    }) => http.get<Page<Appointment>>("/appointments/", query),
    get: (appointmentId: UUID) => http.get<Appointment>(`/appointments/${id(appointmentId)}/`),
    stats: () => http.get<AppointmentStats>("/appointments/stats/"),
    history: (appointmentId: UUID) =>
      http.get<AppointmentHistoryEntry[]>(`/appointments/${id(appointmentId)}/history/`),
    /** Patiente : demande d'un créneau auprès d'une structure. */
    request: (body: { id: UUID; structure: UUID; requested_start: string; reason: string }) =>
      http.post<Appointment>("/appointments/", body),
    /** Soignant : rendez-vous fixé (confirmé) pour une patiente du périmètre. */
    schedule: (body: { id: UUID; patient: UUID; scheduled_start: string; reason: string }) =>
      http.post<Appointment>("/appointments/", body),
    confirm: (appointmentId: UUID, body: { scheduled_start?: string; response_note?: string }) =>
      http.post<Appointment>(`/appointments/${id(appointmentId)}/confirm/`, body),
    decline: (appointmentId: UUID, response_note: string) =>
      http.post<Appointment>(`/appointments/${id(appointmentId)}/decline/`, { response_note }),
    /** Motif obligatoire pour la structure, facultatif pour la patiente. */
    cancel: (appointmentId: UUID, reason = "") =>
      http.post<Appointment>(`/appointments/${id(appointmentId)}/cancel/`, reason ? { reason } : {}),
    complete: (appointmentId: UUID) => http.post<Appointment>(`/appointments/${id(appointmentId)}/complete/`),
    noShow: (appointmentId: UUID) => http.post<Appointment>(`/appointments/${id(appointmentId)}/no-show/`),
  },

  notifications: {
    list: (query: {
      unread?: "true";
      read?: "true";
      kind?: string;
      from?: string;
      to?: string;
      page?: number;
      page_size?: number;
    }) => http.get<Page<Notification>>("/notifications/", query),
    unreadCount: () => http.get<{ unread: number }>("/notifications/unread-count/"),
    read: (notificationId: UUID) => http.post<Notification>(`/notifications/${id(notificationId)}/read/`),
    readAll: () => http.post<{ marked: number }>("/notifications/read-all/"),
  },

  messaging: {
    conversations: (query: { search?: string } = {}) =>
      http.get<{ results: Conversation[] }>("/messaging/conversations/", query),
    /** Ouvre (ou retrouve) la conversation privée avec un contact autorisé. */
    open: (userId: UUID) => http.post<Conversation>("/messaging/conversations/", { user: userId }),
    conversation: (conversationId: UUID) =>
      http.get<Conversation>(`/messaging/conversations/${id(conversationId)}/`),
    messages: (conversationId: UUID, query: { after?: string; before?: string } = {}) =>
      http.get<{ results: DirectMessage[]; has_more: boolean }>(
        `/messaging/conversations/${id(conversationId)}/messages/`,
        query,
      ),
    send: (conversationId: UUID, body: string) =>
      http.post<DirectMessage>(`/messaging/conversations/${id(conversationId)}/messages/`, { body }),
    read: (conversationId: UUID) =>
      http.post<{ unread: number }>(`/messaging/conversations/${id(conversationId)}/read/`),
    contacts: (query: { search?: string } = {}) =>
      http.get<{ results: MessagingContact[] }>("/messaging/conversations/contacts/", query),
    unreadCount: () => http.get<{ unread: number }>("/messaging/conversations/unread-count/"),
  },

  portal: {
    link: (code: string) => http.post<PortalProfile>("/portal/link/", { code }),
    profile: () => http.get<PortalProfile>("/portal/profile/"),
    updateProfile: (
      profile: Pick<PortalProfile, "version">,
      changes: Pick<PortalProfile, "phone" | "locality" | "emergency_contact_name" | "emergency_contact_phone">,
    ) => http.patch<PortalProfile>("/portal/profile/", { ...changes, version: profile.version }),
    record: () => http.get<PortalRecord>("/portal/record/"),
    timeline: () => http.get<{ results: TimelineEvent[] }>("/portal/timeline/"),
    documents: () => http.get<PortalDocument[]>("/portal/documents/"),
    uploadDocument: (form: FormData) => http.upload<PortalDocument>("/portal/documents/", form),
    downloadDocument: (doc: Pick<PortalDocument, "id" | "title">) =>
      downloadFile(`/portal/documents/${id(doc.id)}/download/`, doc.title),
    selfReports: () => http.get<SelfReport[]>("/portal/self-reports/"),
    createSelfReport: (body: { id: UUID; category: SelfReportCategory; content: string }) =>
      http.post<SelfReport>("/portal/self-reports/", body),
  },

  users: {
    list: (query: { search?: string; role?: Role | ""; structure?: UUID; is_active?: "true" | "false" | ""; page?: number; page_size?: number }) =>
      http.get<Page<ManagedUser>>("/users/", query),
    create: (body: {
      email: string;
      first_name: string;
      last_name: string;
      phone: string;
      role: Role;
      structure_id: UUID | null;
      password: string;
    }) => http.post<ManagedUser>("/users/", body),
    update: (
      userId: UUID,
      changes: Partial<Pick<ManagedUser, "email" | "first_name" | "last_name" | "phone" | "role" | "structure_id">>,
    ) => http.patch<ManagedUser>(`/users/${id(userId)}/`, changes),
    activate: (userId: UUID) => http.post<ManagedUser>(`/users/${id(userId)}/activate/`),
    deactivate: (userId: UUID) => http.post<ManagedUser>(`/users/${id(userId)}/deactivate/`),
  },

  structures: {
    list: (query: { page?: number; page_size?: number } = {}) => http.get<Page<Structure>>("/structures/", query),
    create: (body: Pick<Structure, "name" | "kind" | "region" | "district" | "is_active"> & { code?: string }) =>
      http.post<Structure>("/structures/", body),
    update: (
      structureId: UUID,
      changes: Partial<Pick<Structure, "name" | "code" | "kind" | "region" | "district" | "is_active">>,
    ) =>
      http.patch<Structure>(`/structures/${id(structureId)}/`, changes),
  },

  audit: {
    list: (query: {
      page?: number;
      page_size?: number;
      action?: string;
      outcome?: string;
      resource_type?: string;
      structure?: UUID;
      actor?: UUID;
      actor_role?: string;
      search?: string;
      from?: string;
      to?: string;
    }) => http.get<Page<AuditLog>>("/audit/logs/", query),
    get: (entryId: number | string) => http.get<AuditLog>(`/audit/logs/${encodeURIComponent(String(entryId))}/`),
  },

  dashboard: {
    stats: (query: { from?: string; to?: string; structure?: UUID } = {}) =>
      http.get<DashboardStats>("/dashboard/stats/", query),
  },

  sync: {
    manifest: () =>
      http.get<{ entities: Record<string, { push: boolean }>; pull_max: number; push_max: number; settle_seconds: number }>(
        "/sync/manifest/",
      ),
    push: (operations: SyncOperation[], device_id: string) =>
      http.post<{ results: SyncResult[] }>("/sync/push/", { device_id, operations }),
  },
};

export type Api = typeof api;
