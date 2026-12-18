export type Role =
  | "patiente"
  | "sage_femme"
  | "infirmier"
  | "gynecologue"
  | "admin"
  | "super_admin";

export interface User {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  phone: string;
  role: Role;
  structure_id: string | null;
  structure_name?: string | null;
  patient_id?: string | null;
}

export interface Patient {
  id: string;
  structure_id: string;
  structure_name?: string;
  record_number: string;
  first_name: string;
  last_name: string;
  birth_date: string | null;
  phone: string;
  locality: string;
  has_account?: boolean;
  version?: number;
  created_at: string;
  updated_at: string;
}

export type NewPatient = Pick<
  Patient,
  | "id"
  | "record_number"
  | "first_name"
  | "last_name"
  | "birth_date"
  | "phone"
  | "locality"
>;

export interface Page<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface DashboardStats {
  period: {
    from: string;
    to: string;
  };
  structure_id: string | null;
  consultations: {
    validated: number;
    by_kind: Record<string, number>;
  };
  alerts: {
    total: number;
    by_severity: Record<string, number>;
    open: number;
  };
  teleexpertise: {
    submitted: number;
    by_status: Record<string, number>;
    by_priority: Record<string, number>;
    answered: number;
    average_response_hours: number | null;
  };
  referrals: {
    total: number;
    by_decision: Record<string, number>;
  };
  usage: {
    by_structure: Record<string, number> | null;
    by_user: {
      user_id: string;
      name: string;
      consultations: number;
    }[];
  };
  record_completeness: null;
}

interface AuthResponse {
  access: string;
  access_expires_at: string;
  user: User;
}

interface RefreshResponse {
  access: string;
  access_expires_at: string;
}

const BASE = (import.meta.env.VITE_API_URL ?? "/api/v1").replace(/\/+$/, "");

let accessToken: string | null = null;
let renewing: Promise<boolean> | null = null;
let onExpire = () => {};

export const setOnExpire = (callback: () => void) => {
  onExpire = callback;
};

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function send(
  path: string,
  body?: unknown,
  method?: "GET" | "POST" | "PATCH",
): Promise<Response> {
  try {
    return await fetch(`${BASE}${path}`, {
      method: method ?? (body === undefined ? "GET" : "POST"),
      credentials: "include",
      headers: {
  ...(body !== undefined && !(body instanceof FormData)
    ? { "Content-Type": "application/json" }
    : {}),
        ...(accessToken && !["/auth/login/", "/auth/refresh/"].includes(path)
          ? { Authorization: `Bearer ${accessToken}` }
          : {}),
      },
      ...(body !== undefined ? { body: body instanceof FormData ? body : JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiError(
      0,
      "Serveur injoignable. Vérifiez votre connexion puis réessayez.",
    );
  }
}

async function readError(response: Response): Promise<ApiError> {
  const data = await response.json().catch(() => null);

  const messages: Record<number, string> = {
    400: "Les informations fournies sont invalides.",
    401: "Identifiants invalides ou session expirée.",
    403: "Accès refusé pour votre rôle.",
    404: "Élément introuvable.",
    409: "Conflit avec les données enregistrées.",
    423: "Compte temporairement verrouillé.",
    429: "Trop de tentatives. Patientez avant de réessayer.",
    503: "Service temporairement indisponible.",
  };

  let message =
    typeof data?.detail === "string"
      ? data.detail
      : (messages[response.status] ?? "Une erreur est survenue. Réessayez.");

  if (data?.errors && typeof data.errors === "object") {
    const fieldErrors = Object.entries(data.errors)
      .flatMap(([field, errors]) =>
        Array.isArray(errors)
          ? errors.map((error) => `${field} : ${error}`)
          : [],
      )
      .join(" ");

    if (fieldErrors) message = fieldErrors;
  }

  return new ApiError(response.status, message, data?.code, data);
}

async function renewAccessToken(): Promise<boolean> {
  if (renewing) return renewing;

  renewing = (async () => {
    const response = await send("/auth/refresh/", {});

    if (!response.ok) return false;

    const data = (await response.json()) as RefreshResponse;

    if (!data.access) return false;

    accessToken = data.access;
    return true;
  })()
    .catch(() => false)
    .finally(() => {
      renewing = null;
    });

  return renewing;
}

async function request<T>(
  path: string,
  body?: unknown,
  method?: "GET" | "POST" | "PATCH",
): Promise<T> {
  let response = await send(path, body, method);

  if (
    response.status === 401 &&
    accessToken &&
    !["/auth/login/", "/auth/refresh/"].includes(path)
  ) {
    const renewed = await renewAccessToken();

    if (renewed) {
      response = await send(path, body, method);
    }

    if (response.status === 401) {
      accessToken = null;
      onExpire();
    }
  }

  if (!response.ok) {
    throw await readError(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export interface PatientRecord {
  patient: {
    id: string;
    record_number: string;
    first_name: string;
    last_name: string;
    birth_date: string | null;
    age_years: number | null;
    locality: string;
    structure_id: string;
  };
  medical_profile: {
    blood_group: string;
    rhesus: string;
    allergies: string;
    chronic_conditions: string;
    notes: string;
  } | null;
  ongoing_pregnancy: {
    last_menstrual_period: string | null;
    estimated_due_date: string | null;
    gravidity: number | null;
    parity: number | null;
    notes: string;
  } | null;
  antecedents: {
    id: string;
    category: string;
    label: string;
    details: string;
    onset_date: string | null;
  }[];
  latest_vital_signs: {
    measured_at: string;
    systolic_bp: number | null;
    diastolic_bp: number | null;
    pulse: number | null;
    temperature_c: number | null;
    weight_kg: number | null;
    fundal_height_cm: number | null;
    fetal_heart_rate: number | null;
  }[];
  recent_consultations: {
    id: string;
    kind: string;
    occurred_at: string;
    reason: string;
    assessment: string;
    plan: string;
    status: string;
  }[];
  recent_exams: {
    category: string;
    name: string;
    performed_on: string | null;
    result: string;
  }[];
  active_prescriptions: {
    medication: string;
    dosage: string;
    frequency: string;
    duration: string;
  }[];
  open_alerts: {
    severity: string;
    title: string;
    state: string;
    created_at: string;
  }[];
  open_referrals: {
    decision: string;
    state: string;
    reason: string;
  }[];
  open_teleexpertise_requests: {
    mode: string;
    priority: string;
    status: string;
    submitted_at: string | null;
  }[];
}

export interface Pregnancy {
  id: string;
  patient: string;
  state: "ongoing" | "ended";
  last_menstrual_period: string | null;
  estimated_due_date: string | null;
  gravidity: number | null;
  parity: number | null;
  end_date: string | null;
  outcome: string;
  notes: string;
  version: number;
}
export interface Consultation {
  id: string;
  patient: string;
  status: "draft" | "validated" | "entered_in_error";
  kind: "prenatal" | "gynecological" | "postnatal" | "other";
  pregnancy: string | null;
  occurred_at: string;
  reason: string;
  history: string;
  symptoms: string;
  examination: string;
  assessment: string;
  plan: string;
  extra: Record<string, unknown>;
  shared_with_patient: boolean;
  patient_summary: string;
  version: number;
  validated_at: string | null;
}

export interface VitalSigns {
  id: string;
  patient: string;
  consultation: string | null;
  status: string;
  measured_at: string;
  systolic_bp: number | null;
  diastolic_bp: number | null;
  pulse: number | null;
  temperature_c: number | string | null;
  weight_kg: number | string | null;
  height_cm: number | string | null;
  fundal_height_cm: number | string | null;
  fetal_heart_rate: number | null;
  notes: string;
  version: number;
}

export interface ExamResult {
  id: string;
  patient: string;
  consultation: string | null;
  status: string;
  category: "biology" | "imaging" | "rapid_test" | "other";
  name: string;
  performed_on: string | null;
  result: string;
  document: string | null;
  version: number;
}


export interface Prescription{id:string;patient:string;consultation:string|null;status:string;medication:string;dosage:string;frequency:string;duration:string;instructions:string;stopped_at:string|null;shared_with_patient:boolean;version:number}
export interface Referral{id:string;patient:string;consultation:string|null;state:"decided"|"sent"|"received"|"completed"|"cancelled";decision:string;from_structure_id:string;to_structure:string|null;destination_label:string;reason:string;notes:string;sent_at:string|null;received_at:string|null;completed_at:string|null;version:number}
export interface MedicalAlert{id:string;patient:string;source:string;severity:"info"|"warning"|"critical";title:string;description:string;state:"open"|"acknowledged"|"resolved";resolution_note:string;acknowledged_at:string|null;resolved_at:string|null;version:number}
const q=encodeURIComponent
export const api = {
  async login(email: string, password: string): Promise<User> {
    accessToken = null;

    const result = await request<AuthResponse>("/auth/login/", {
      email,
      password,
    });

    accessToken = result.access;

    return result.user;
  },

  async restoreSession(): Promise<User | null> {
    const renewed = await renewAccessToken();

    if (!renewed) return null;

    try {
      return await request<User>("/auth/me/");
    } catch {
      accessToken = null;
      return null;
    }
  },

  async logout(): Promise<void> {
    try {
      await request<void>("/auth/logout/", {});
    } finally {
      accessToken = null;
    }
  },

  patients(page: number) {
    return request<Page<Patient>>(`/patients/?page=${page}`);
  },

  patient(id: string) {
    return request<Patient>(`/patients/${encodeURIComponent(id)}/`);
  },

  patientRecord(id: string) {
    return request<PatientRecord>(
      `/patients/${encodeURIComponent(id)}/record/`,
    );
  },

  createPatient(patient: NewPatient) {
    return request<Patient>("/patients/", patient);
  },

  createPregnancy(pregnancy: {
    id: string;
    patient: string;
    state: "ongoing";
    last_menstrual_period: string | null;
    estimated_due_date: string | null;
    gravidity: number | null;
    parity: number | null;
    notes: string;
  }) {
    return request<Pregnancy>("/care/pregnancies/", pregnancy);
  },
  pregnancies(patientId: string) {
    return request<Page<Pregnancy>>(
      `/care/pregnancies/?patient=${encodeURIComponent(patientId)}`,
    );
  },

  updatePregnancy(id: string, version: number, changes: Partial<Pregnancy>) {
    return request<Pregnancy>(
      `/care/pregnancies/${encodeURIComponent(id)}/`,
      { ...changes, version },
      "PATCH",
    );
  },

  consultations(patientId: string) {
    return request<Page<Consultation>>(
      `/care/consultations/?patient=${encodeURIComponent(patientId)}`,
    );
  },

  createConsultation(consultation: {
    id: string;
    patient: string;
    kind: Consultation["kind"];
    pregnancy: string | null;
    occurred_at: string;
    reason: string;
    history: string;
    symptoms: string;
    examination: string;
    assessment: string;
    plan: string;
  }) {
    return request<Consultation>("/care/consultations/", consultation);
  },

  updateConsultation(
    id: string,
    version: number,
    changes: Partial<Consultation>,
  ) {
    return request<Consultation>(
      `/care/consultations/${encodeURIComponent(id)}/`,
      { ...changes, version },
      "PATCH",
    );
  },

  validateConsultation(id: string, version: number) {
    return request<Consultation>(
      `/care/consultations/${encodeURIComponent(id)}/validate/`,
      { version },
    );
  },

    vitalSigns(patientId: string) {
    return request<Page<VitalSigns>>(
      `/care/vital-signs/?patient=${encodeURIComponent(patientId)}`,
    );
  },

  createVitalSigns(vitalSigns: {
    id: string;
    patient: string;
    consultation: string | null;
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
  }) {
    return request<VitalSigns>("/care/vital-signs/", vitalSigns);
  },
    examResults(patientId: string) {
    return request<Page<ExamResult>>(
      `/care/exam-results/?patient=${encodeURIComponent(patientId)}`,
    );
  },

  createExamResult(exam: {
    id: string;
    patient: string;
    consultation: string | null;
    category: ExamResult["category"];
    name: string;
    performed_on: string | null;
    result: string;
    document: string | null;
  }) {
    return request<ExamResult>("/care/exam-results/", exam);
  },

  prescriptions(p:string){return request<Page<Prescription>>(`/care/prescriptions/?patient=${q(p)}`)},
  createPrescription(b:Pick<Prescription,"id"|"patient"|"consultation"|"medication"|"dosage"|"frequency"|"duration"|"instructions">){return request<Prescription>("/care/prescriptions/",b)},
  updatePrescription(x:Prescription,c:Partial<Pick<Prescription,"stopped_at"|"shared_with_patient">>){return request<Prescription>(`/care/prescriptions/${q(x.id)}/`,{...c,version:x.version},"PATCH")},
  referrals(p:string){return request<Page<Referral>>(`/care/referrals/?patient=${q(p)}`)},
  createReferral(b:{id:string;patient:string;decision:string;reason:string;notes:string;destination_label:string;to_structure:string|null;consultation:string|null}){return request<Referral>("/care/referrals/",b)},
  referralAction(x:Referral,a:"send"|"receive"|"complete"|"cancel"){return request<Referral>(`/care/referrals/${q(x.id)}/${a}/`,{version:x.version})},
  alerts(p:string){return request<Page<MedicalAlert>>(`/alerts/?patient=${q(p)}`)},
  createAlert(b:{id:string;patient:string;severity:string;title:string;description:string;consultation:string|null}){return request<MedicalAlert>("/alerts/",b)},
  acknowledgeAlert(x:MedicalAlert){return request<MedicalAlert>(`/alerts/${q(x.id)}/acknowledge/`,{version:x.version})},
  resolveAlert(x:MedicalAlert,note:string){return request<MedicalAlert>(`/alerts/${q(x.id)}/resolve/`,{resolution_note:note,version:x.version})},
  dashboardStats() {
    return request<DashboardStats>("/dashboard/stats/");
  },

  health() {
    return request<unknown>("/health/");
  },

  ready() {
    return request<unknown>("/health/ready/");
  },
};

export const raw={get:<T,>(p:string)=>request<T>(p),post:<T,>(p:string,b:unknown={})=>request<T>(p,b),patch:<T,>(p:string,b:unknown)=>request<T>(p,b,"PATCH")}
export const files={
  upload:<T,>(p:string,f:FormData)=>request<T>(p,f),
  async open(p:string,name:string){await request('/auth/me/');const r=await send(p);if(!r.ok)throw new ApiError(r.status,r.status===403?'Accès refusé.':'Téléchargement impossible.');const u=URL.createObjectURL(await r.blob());const l=document.createElement('a');l.href=u;l.download=name;l.click();setTimeout(()=>URL.revokeObjectURL(u),1000)},
}
