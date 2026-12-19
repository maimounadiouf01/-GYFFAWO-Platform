/**
 * Dossier patiente : identité, synthèse (`/patients/{id}/record/`) et sections.
 * Lecture : soignants du périmètre, gynécologue (demande acceptée), super-admin (accès
 * d'urgence actif) ; écriture : sage-femme et infirmier·ère uniquement. Un refus du
 * serveur (403/404) est affiché tel quel : aucune donnée n'est déduite côté client.
 */
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api } from "../../api/endpoints";
import { useQuery } from "../../api/hooks";
import { isApiError } from "../../api/client";
import type { Patient, RecordOverview } from "../../api/types";
import { useUser } from "../../auth/AuthContext";
import { Icon, type IconName } from "../../components/Icon";
import { Avatar, Badge, Button, ButtonLink, Card, CardHeader, DescriptionList, EmptyState, ErrorState, Notice, PageHeader, Skeleton } from "../../components/ui";
import { ageFrom, estimatedDueDate, formatDate, formatDateTime, formatRelative, formatTime, gestationalAge } from "../../lib/format";
import {
  ALERT_SEVERITY,
  ANTECEDENT_LABELS,
  APPOINTMENT_STATUS,
  BLOOD_GROUP_LABELS,
  CONSULTATION_KIND_LABELS,
  CONSULTATION_STATUS,
  EXAM_CATEGORY_LABELS,
  REFERRAL_DECISION_LABELS,
  REFERRAL_STATE,
  RHESUS_LABELS,
  ROLE_LABELS,
  TELE_PRIORITY,
  TELE_STATUS,
} from "../../lib/labels";
import { canWriteRecords, isFieldClinician } from "../../lib/roles";
import { useCachedQuery } from "../../offline/OfflineContext";
import { ScheduleModal } from "../appointments/AppointmentsPage";
import { HistoryButton } from "../shared/Revisions";
import { PatientFormModal } from "./PatientForm";
import { AccessSection, DocumentSection, TimelineSection } from "./RecordExtras";
import {
  AlertSection,
  ConsultationSection,
  ExamSection,
  InstructionSection,
  PregnancySection,
  PrescriptionSection,
  ProfileSection,
  ReferralSection,
  VitalSignsSection,
} from "./RecordSections";

type Tab =
  | "synthese"
  | "identite"
  | "grossesse"
  | "consultations"
  | "constantes"
  | "examens"
  | "prescriptions"
  | "consignes"
  | "profil"
  | "alertes"
  | "orientations"
  | "documents"
  | "chronologie"
  | "acces";

interface SectionLink {
  value: Tab;
  label: string;
  icon: IconName;
}

/** Sections du dossier, regroupées par usage (navigation latérale sur grand écran, liste groupée sur mobile). */
const SECTION_GROUPS: { title: string; items: SectionLink[] }[] = [
  {
    title: "Vue d'ensemble",
    items: [
      { value: "synthese", label: "Synthèse", icon: "home" },
      { value: "identite", label: "Informations personnelles", icon: "user" },
      { value: "chronologie", label: "Chronologie", icon: "clock" },
    ],
  },
  {
    title: "Suivi médical",
    items: [
      { value: "consultations", label: "Consultations", icon: "clipboard" },
      { value: "grossesse", label: "Suivi prénatal", icon: "baby" },
      { value: "constantes", label: "Constantes", icon: "activity" },
      { value: "examens", label: "Examens et résultats", icon: "flask" },
    ],
  },
  {
    title: "Antécédents et traitements",
    items: [
      { value: "profil", label: "Profil et antécédents", icon: "heart" },
      { value: "prescriptions", label: "Prescriptions", icon: "pill" },
      { value: "consignes", label: "Consignes et recommandations", icon: "list" },
    ],
  },
  {
    title: "Coordination",
    items: [
      { value: "alertes", label: "Alertes", icon: "alert" },
      { value: "orientations", label: "Orientations", icon: "route" },
      { value: "documents", label: "Documents", icon: "file" },
      { value: "acces", label: "Accès et consentements", icon: "lock" },
    ],
  },
];
const TABS: SectionLink[] = SECTION_GROUPS.flatMap((group) => group.items);

function SectionNav({ value, onChange, counts }: { value: Tab; onChange: (tab: Tab) => void; counts: Partial<Record<Tab, number>> }) {
  const current = TABS.find((item) => item.value === value);
  return (
    <>
      {/* Mobile, tablette et écran intermédiaire : liste native groupée, toutes les sections accessibles sans défilement horizontal. */}
      <div className="xl:hidden">
        <label htmlFor="record-section" className="sr-only">
          Section du dossier
        </label>
        <div className="ui-select-wrap">
          <select id="record-section" className="ui-input ui-select font-medium" value={value} onChange={(event) => onChange(event.target.value as Tab)}>
            {SECTION_GROUPS.map((group) => (
              <optgroup key={group.title} label={group.title}>
                {group.items.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                    {counts[item.value] ? ` (${counts[item.value]})` : ""}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <Icon name="chevronDown" size={16} className="ui-select-icon" />
        </div>
        {current && <span className="sr-only">Section affichée : {current.label}</span>}
      </div>
      {/* Grand écran (≥ 1280 px) : navigation latérale collante. */}
      <nav className="ui-section-nav hidden xl:block" aria-label="Sections du dossier">
        {SECTION_GROUPS.map((group) => (
          <div key={group.title}>
            <p className="ui-section-nav-group">{group.title}</p>
            <ul className="space-y-0.5">
              {group.items.map((item) => (
                <li key={item.value}>
                  <button
                    type="button"
                    className={`ui-section-nav-link ${item.value === value ? "ui-section-nav-link-active" : ""}`}
                    aria-current={item.value === value ? "page" : undefined}
                    onClick={() => onChange(item.value)}
                  >
                    <Icon name={item.icon} size={16} className="mt-0.5 shrink-0" />
                    <span className="min-w-0 flex-1">{item.label}</span>
                    {counts[item.value] ? <span className="rounded-full bg-danger-50 px-1.5 text-2xs font-semibold text-danger-600">{counts[item.value]}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </>
  );
}

function IdentitySection({ patient, canWrite, onEdit }: { patient: Patient; canWrite: boolean; onEdit: () => void }) {
  const age = ageFrom(patient.birth_date);
  return (
    <Card>
      <CardHeader
        title="Informations personnelles"
        subtitle={`Dossier n° ${patient.record_number} · mis à jour ${formatRelative(patient.updated_at)}`}
        icon="user"
        actions={
          <>
            <HistoryButton load={() => api.patients.history(patient.id)} title="Fiche d'identité" />
            {canWrite && (
              <Button size="sm" icon="edit" onClick={onEdit}>
                Modifier
              </Button>
            )}
          </>
        }
      />
      <DescriptionList
        items={[
          { label: "Nom", value: patient.last_name.toUpperCase() },
          { label: "Prénom", value: patient.first_name },
          { label: "Date de naissance", value: patient.birth_date ? `${formatDate(patient.birth_date)}${age !== null ? ` (${age} ans)` : ""}` : "Non renseignée", empty: !patient.birth_date },
          { label: "Téléphone", value: patient.phone || "Non renseigné", empty: !patient.phone },
          { label: "Localité", value: patient.locality || "Non renseignée", empty: !patient.locality },
          {
            label: "Personne à prévenir",
            value: patient.emergency_contact_name ? `${patient.emergency_contact_name}${patient.emergency_contact_phone ? ` · ${patient.emergency_contact_phone}` : ""}` : "Non renseignée",
            empty: !patient.emergency_contact_name,
          },
          { label: "Espace patiente", value: patient.has_account ? "Compte relié au dossier" : "Aucun compte relié", empty: !patient.has_account },
          { label: "Structure de suivi", value: `${patient.structure_name}${patient.structure_code ? ` (${patient.structure_code})` : ""}` },
          {
            label: "Dossier créé",
            value: `le ${formatDate(patient.created_at)}${patient.created_by_name ? ` par ${patient.created_by_name}${patient.created_by_role ? ` (${ROLE_LABELS[patient.created_by_role]})` : ""}` : ""}`,
          },
          { label: "Dernière modification", value: formatDateTime(patient.updated_at) },
        ]}
      />
    </Card>
  );
}

/**
 * Prochains rendez-vous de la patiente (soignants de terrain uniquement : le filtre
 * `patient` de `/appointments/` reste borné au périmètre par le serveur).
 */
function UpcomingAppointments({ patient }: { patient: Patient }) {
  const [scheduling, setScheduling] = useState(false);
  const query = useQuery(() => api.appointments.list({ patient: patient.id, upcoming: "true", ordering: "date", page_size: 3 }), [patient.id], { tags: ["appointments"] });
  const items = (query.data?.results ?? [])
    .filter((item) => item.status === "confirmed" || item.status === "requested")
    .sort((x, y) => (x.scheduled_start ?? x.requested_start).localeCompare(y.scheduled_start ?? y.requested_start));
  return (
    <Card>
      <CardHeader
        title="Prochains rendez-vous"
        icon="calendar"
        actions={
          <Button size="sm" variant="ghost" icon="plus" onClick={() => setScheduling(true)}>
            Fixer
          </Button>
        }
      />
      {query.error ? (
        <ErrorState error={query.error} onRetry={query.reload} />
      ) : !query.data ? (
        <Skeleton lines={2} />
      ) : items.length ? (
        <ul className="divide-y divide-line">
          {items.map((item) => {
            const start = item.scheduled_start ?? item.requested_start;
            return (
              <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                <span className="min-w-0">
                  <span className="block text-base font-medium">
                    {formatDate(start)} à {formatTime(start)}
                  </span>
                  <span className="block truncate text-sm text-ink-muted">{item.reason || "Motif non précisé"}</span>
                </span>
                <Badge tone={APPOINTMENT_STATUS[item.status].tone}>{APPOINTMENT_STATUS[item.status].label}</Badge>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-base text-ink-muted">Aucun rendez-vous à venir.</p>
      )}
      {scheduling && <ScheduleModal initialPatient={patient} onClose={() => setScheduling(false)} />}
    </Card>
  );
}

function Overview({ record, patient, canWrite, onOpen }: { record: RecordOverview; patient: Patient; canWrite: boolean; onOpen: (tab: Tab) => void }) {
  const pregnancy = record.ongoing_pregnancy;
  const ga = gestationalAge(pregnancy?.last_menstrual_period);
  const indicativeTerm = pregnancy && !pregnancy.estimated_due_date ? estimatedDueDate(pregnancy.last_menstrual_period) : null;
  const vitals = record.latest_vital_signs[0];
  return (
    <div className="grid gap-5 min-[1400px]:grid-cols-2">
      {record.open_alerts.length > 0 && (
        <div className="min-[1400px]:col-span-2">
          <Notice tone="danger" title={`${record.open_alerts.length} alerte(s) non résolue(s)`} action={<Button size="sm" onClick={() => onOpen("alertes")}>Voir</Button>}>
            <ul className="mt-1 space-y-0.5">
              {record.open_alerts.map((alert) => (
                <li key={alert.id}>
                  <Badge tone={ALERT_SEVERITY[alert.severity].tone}>{ALERT_SEVERITY[alert.severity].label}</Badge> {alert.title} · {formatRelative(alert.created_at)}
                </li>
              ))}
            </ul>
          </Notice>
        </div>
      )}
      <Card>
        <CardHeader title="Grossesse" icon="baby" actions={<Button size="sm" variant="ghost" onClick={() => onOpen("grossesse")}>Détails</Button>} />
        {pregnancy ? (
          <DescriptionList
            items={[
              { label: "Âge gestationnel (indicatif)", value: ga ? `${ga.weeks} SA + ${ga.days} j` : "—" },
              pregnancy.estimated_due_date || !indicativeTerm
                ? { label: "Terme prévu", value: formatDate(pregnancy.estimated_due_date), empty: !pregnancy.estimated_due_date }
                : { label: "Terme estimé (DDR + 280 j)", value: formatDate(indicativeTerm) },
              { label: "DDR", value: formatDate(pregnancy.last_menstrual_period) },
              { label: "Gestité / parité", value: `G${pregnancy.gravidity ?? "?"} P${pregnancy.parity ?? "?"}` },
            ]}
          />
        ) : (
          <p className="text-base text-ink-muted">Aucune grossesse en cours.</p>
        )}
      </Card>
      <Card>
        <CardHeader title="Profil médical" icon="heart" actions={<Button size="sm" variant="ghost" onClick={() => onOpen("profil")}>Détails</Button>} />
        {record.medical_profile ? (
          <DescriptionList
            items={[
              { label: "Groupe / rhésus", value: `${BLOOD_GROUP_LABELS[record.medical_profile.blood_group]} ${RHESUS_LABELS[record.medical_profile.rhesus]}` },
              { label: "Allergies", value: record.medical_profile.allergies || "—" },
              { label: "Pathologies chroniques", value: record.medical_profile.chronic_conditions || "—" },
            ]}
          />
        ) : (
          <p className="text-base text-ink-muted">Profil non renseigné.</p>
        )}
        {record.antecedents.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-1.5">
            {record.antecedents.map((item) => (
              <li key={item.id}>
                <Badge tone="neutral">
                  {ANTECEDENT_LABELS[item.category]} : {item.label}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card>
        <CardHeader title="Dernières constantes" icon="activity" actions={<Button size="sm" variant="ghost" onClick={() => onOpen("constantes")}>Historique</Button>} />
        {vitals ? (
          <>
            <p className="mb-2 text-sm text-ink-muted">{formatDateTime(vitals.measured_at)}</p>
            <DescriptionList
              cols={2}
              items={[
                { label: "Tension", value: vitals.systolic_bp !== null ? `${vitals.systolic_bp}/${vitals.diastolic_bp ?? "?"} mmHg` : "—" },
                { label: "Pouls", value: vitals.pulse !== null ? `${vitals.pulse} bpm` : "—" },
                { label: "Température", value: vitals.temperature_c !== null ? `${vitals.temperature_c} °C` : "—" },
                { label: "Poids", value: vitals.weight_kg !== null ? `${vitals.weight_kg} kg` : "—" },
                { label: "Hauteur utérine", value: vitals.fundal_height_cm !== null ? `${vitals.fundal_height_cm} cm` : "—" },
                { label: "BCF", value: vitals.fetal_heart_rate !== null ? `${vitals.fetal_heart_rate} bpm` : "—" },
              ]}
            />
          </>
        ) : (
          <p className="text-base text-ink-muted">Aucune mesure.</p>
        )}
      </Card>
      <Card>
        <CardHeader title="Derniers examens" icon="flask" actions={<Button size="sm" variant="ghost" onClick={() => onOpen("examens")}>Tous</Button>} />
        {record.recent_exams.length ? (
          <ul className="divide-y divide-line">
            {record.recent_exams.map((item) => (
              <li key={item.id} className="py-2.5">
                <p className="text-base font-medium">
                  {item.name} <span className="text-sm font-normal text-ink-muted">· {EXAM_CATEGORY_LABELS[item.category]} · {formatDate(item.performed_on)}</span>
                </p>
                <p className="line-clamp-2 text-sm text-ink-muted">{item.result || "Résultat non renseigné"}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-base text-ink-muted">Aucun examen enregistré.</p>
        )}
      </Card>
      {canWrite && <UpcomingAppointments patient={patient} />}
      <Card>
        <CardHeader title="Consultations récentes" icon="clipboard" actions={<Button size="sm" variant="ghost" onClick={() => onOpen("consultations")}>Toutes</Button>} />
        {record.recent_consultations.length ? (
          <ul className="divide-y divide-line">
            {record.recent_consultations.map((item) => (
              <li key={item.id} className="py-2.5">
                <p className="text-base font-medium">
                  {CONSULTATION_KIND_LABELS[item.kind]} · {formatDate(item.occurred_at)}{" "}
                  <Badge tone={CONSULTATION_STATUS[item.status].tone}>{CONSULTATION_STATUS[item.status].label}</Badge>
                </p>
                <p className="line-clamp-2 text-sm text-ink-muted">{item.assessment || item.reason}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-base text-ink-muted">Aucune consultation.</p>
        )}
      </Card>
      <Card>
        <CardHeader title="Traitements en cours" icon="pill" />
        {record.active_prescriptions.length ? (
          <ul className="space-y-1.5 text-base">
            {record.active_prescriptions.map((item) => (
              <li key={item.id}>
                <span className="font-medium">{item.medication}</span>
                <span className="text-ink-muted"> {[item.dosage, item.frequency, item.duration].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-base text-ink-muted">Aucun traitement en cours.</p>
        )}
      </Card>
      <Card>
        <CardHeader title="Orientations et avis en cours" icon="route" />
        {record.open_referrals.length === 0 && record.open_teleexpertise_requests.length === 0 ? (
          <p className="text-base text-ink-muted">Aucune orientation ni demande d'avis en cours.</p>
        ) : (
          <ul className="space-y-2 text-base">
            {record.open_referrals.map((item) => (
              <li key={item.id}>
                <button type="button" onClick={() => onOpen("orientations")} className="text-left font-medium text-brand-700 hover:underline">
                  {REFERRAL_DECISION_LABELS[item.decision]}
                </button>{" "}
                <Badge tone={REFERRAL_STATE[item.state].tone}>{REFERRAL_STATE[item.state].label}</Badge>
                {item.reason && <span className="block line-clamp-1 text-sm text-ink-muted">{item.reason}</span>}
              </li>
            ))}
            {record.open_teleexpertise_requests.map((item) => (
              <li key={item.id}>
                <Link to={`/teleexpertise/${item.id}`} className="font-medium text-brand-700 hover:underline">
                  Demande d'avis
                </Link>{" "}
                <Badge tone={TELE_STATUS[item.status].tone}>{TELE_STATUS[item.status].label}</Badge>{" "}
                {item.priority !== "routine" && <Badge tone={TELE_PRIORITY[item.priority].tone}>{TELE_PRIORITY[item.priority].label}</Badge>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

export function PatientRecordPage() {
  const { patientId = "" } = useParams();
  const user = useUser();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.some((item) => item.value === params.get("onglet")) ? params.get("onglet") : "synthese") as Tab;
  const [editing, setEditing] = useState(false);

  const patient = useCachedQuery<Patient>(`patient:${patientId}`, () => api.patients.get(patientId), [patientId], {
    tags: [`patient:${patientId}`],
  });
  const record = useCachedQuery<RecordOverview>(`record:${patientId}`, () => api.patients.record(patientId), [patientId], {
    tags: [`record:${patientId}`],
  });

  // Écriture : soignants de terrain ; tout dossier qu'ils voient leur est inscriptible côté
  // backend (structure d'origine ou structure d'accueil d'une référence). Le serveur reste juge.
  const canWrite = canWriteRecords(user.role);
  const setTab = (value: Tab) => setParams(value === "synthese" ? {} : { onglet: value }, { replace: true });

  if (patient.error) {
    const status = isApiError(patient.error) ? patient.error.status : 0;
    return (
      <div className="space-y-5">
        <PageHeader title="Dossier patiente" back={{ to: "/patientes", label: "Patientes" }} />
        {status === 403 || status === 404 ? (
          <EmptyState
            icon="lock"
            title="Dossier non accessible"
            description={
              user.role === "super_admin"
                ? "Aucun accès d'urgence actif ne couvre ce dossier. Ouvrez un accès justifié depuis la page Accès d'urgence."
                : "Ce dossier n'existe pas ou ne fait pas partie de votre périmètre d'accès."
            }
            action={user.role === "super_admin" ? <ButtonLink to="/urgence" variant="primary">Accès d'urgence</ButtonLink> : undefined}
          />
        ) : (
          <ErrorState error={patient.error} onRetry={patient.reload} />
        )}
      </div>
    );
  }

  const data = patient.data;
  const age = ageFrom(data?.birth_date);
  const overview = record.data;
  const ga = gestationalAge(overview?.ongoing_pregnancy?.last_menstrual_period);
  const counts: Partial<Record<Tab, number>> = { alertes: overview?.open_alerts.length };
  return (
    <div className="space-y-5">
      <PageHeader
        back={{ to: "/patientes", label: "Patientes" }}
        eyebrow={
          data ? (
            <span className="inline-flex flex-wrap items-center gap-x-2">
              <span className="font-mono">Dossier n° {data.record_number}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <Icon name="hospital" size={13} />
                {data.structure_name}
              </span>
            </span>
          ) : (
            "Dossier patiente"
          )
        }
        title={
          data ? (
            <span className="flex min-w-0 items-center gap-3">
              <Avatar first={data.first_name} last={data.last_name} size="lg" tone="accent" />
              <span className="min-w-0 break-words">
                {data.last_name.toUpperCase()} {data.first_name}
              </span>
            </span>
          ) : (
            "Chargement…"
          )
        }
        description={
          data && (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span>{age !== null ? `${age} ans · née le ${formatDate(data.birth_date)}` : "Date de naissance non renseignée"}</span>
              {data.locality && <span className="inline-flex items-center gap-1"><Icon name="mapPin" size={14} />{data.locality}</span>}
              {data.phone && <span className="inline-flex items-center gap-1 tabular"><Icon name="phone" size={14} />{data.phone}</span>}
              {ga && <Badge tone="accent">Grossesse · {ga.weeks} SA + {ga.days} j</Badge>}
              {overview?.medical_profile && overview.medical_profile.blood_group !== "unknown" && (
                <Badge tone="neutral">
                  Groupe {BLOOD_GROUP_LABELS[overview.medical_profile.blood_group]} {RHESUS_LABELS[overview.medical_profile.rhesus]}
                </Badge>
              )}
              {overview && overview.open_alerts.length > 0 && (
                <button type="button" onClick={() => setTab("alertes")} className="ui-badge ui-tone-danger hover:brightness-95">
                  <span className="ui-badge-dot" aria-hidden="true" />
                  {overview.open_alerts.length} alerte(s) ouverte(s)
                </button>
              )}
            </span>
          )
        }
        actions={
          data && (
            <>
              {canWrite && (
                <Button icon="edit" onClick={() => setEditing(true)}>
                  Modifier
                </Button>
              )}
              {isFieldClinician(user.role) && (
                <ButtonLink to={`/teleexpertise/nouvelle?patiente=${data.id}`} icon="stethoscope" variant="primary">
                  Demander un avis
                </ButtonLink>
              )}
            </>
          )
        }
      />

      {!canWrite && data && (
        <Notice tone="info" icon="eye">
          {user.role === "super_admin"
            ? "Lecture seule dans le cadre d'un accès d'urgence. Chaque consultation du dossier est tracée."
            : "Lecture seule : accès ouvert par votre prise en charge d'une demande de téléexpertise (jusqu'à 30 jours après clôture)."}
        </Notice>
      )}
      {(patient.savedAt || record.savedAt) && (
        <Notice tone="warning" icon="wifiOff">
          Hors connexion : affichage de la copie chiffrée enregistrée sur l'appareil ({formatRelative(patient.savedAt ?? record.savedAt)}).
        </Notice>
      )}

      <div className="grid gap-5 xl:grid-cols-[224px_minmax(0,1fr)] xl:gap-8">
        <aside className="min-w-0">
          <SectionNav value={tab} onChange={setTab} counts={counts} />
        </aside>
        <div className="min-w-0" role="region" aria-label={TABS.find((item) => item.value === tab)?.label}>
          {!data ? (
            <Card>
              <Skeleton lines={6} />
            </Card>
          ) : (
            <>
              {tab === "synthese" &&
                (record.error ? <ErrorState error={record.error} onRetry={record.reload} /> : record.data ? <Overview record={record.data} patient={data} canWrite={canWrite} onOpen={setTab} /> : <Skeleton lines={6} />)}
              {tab === "identite" && <IdentitySection patient={data} canWrite={canWrite} onEdit={() => setEditing(true)} />}
              {tab === "grossesse" && <PregnancySection patientId={patientId} canWrite={canWrite} />}
              {tab === "consultations" && <ConsultationSection patientId={patientId} canWrite={canWrite} />}
              {tab === "constantes" && <VitalSignsSection patientId={patientId} canWrite={canWrite} />}
              {tab === "examens" && <ExamSection patientId={patientId} canWrite={canWrite} />}
              {tab === "prescriptions" && <PrescriptionSection patientId={patientId} canWrite={canWrite} />}
              {tab === "consignes" && <InstructionSection patientId={patientId} canWrite={canWrite} />}
              {tab === "profil" && <ProfileSection patientId={patientId} canWrite={canWrite} />}
              {tab === "alertes" && <AlertSection patientId={patientId} canWrite={canWrite} />}
              {tab === "orientations" && <ReferralSection patientId={patientId} canWrite={canWrite} />}
              {tab === "documents" && <DocumentSection patientId={patientId} canWrite={canWrite} />}
              {tab === "chronologie" && <TimelineSection patientId={patientId} />}
              {tab === "acces" && <AccessSection patient={data} canWrite={canWrite} />}
            </>
          )}
        </div>
      </div>
      {editing && data && <PatientFormModal patient={data} onClose={() => setEditing(false)} />}
    </div>
  );
}
