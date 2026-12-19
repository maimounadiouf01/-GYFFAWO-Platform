/**
 * Dossier patiente : identité, synthèse (`/patients/{id}/record/`) et sections.
 * Lecture : soignants du périmètre, gynécologue (demande acceptée), super-admin (accès
 * d'urgence actif) ; écriture : sage-femme et infirmier·ère uniquement. Un refus du
 * serveur (403/404) est affiché tel quel : aucune donnée n'est déduite côté client.
 */
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api } from "../../api/endpoints";
import { isApiError } from "../../api/client";
import type { Patient, RecordOverview } from "../../api/types";
import { useUser } from "../../auth/AuthContext";
import { Avatar, Badge, Button, ButtonLink, Card, CardHeader, DescriptionList, EmptyState, ErrorState, Notice, PageHeader, Skeleton, Tabs } from "../../components/ui";
import { ageFrom, formatDate, formatDateTime, formatRelative, gestationalAge } from "../../lib/format";
import {
  ALERT_SEVERITY,
  ANTECEDENT_LABELS,
  BLOOD_GROUP_LABELS,
  CONSULTATION_KIND_LABELS,
  CONSULTATION_STATUS,
  REFERRAL_DECISION_LABELS,
  REFERRAL_STATE,
  RHESUS_LABELS,
  TELE_PRIORITY,
  TELE_STATUS,
} from "../../lib/labels";
import { canWriteRecords, isFieldClinician } from "../../lib/roles";
import { useCachedQuery } from "../../offline/OfflineContext";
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

const TABS: { value: Tab; label: string }[] = [
  { value: "synthese", label: "Synthèse" },
  { value: "consultations", label: "Consultations" },
  { value: "grossesse", label: "Grossesse" },
  { value: "constantes", label: "Constantes" },
  { value: "examens", label: "Examens" },
  { value: "prescriptions", label: "Prescriptions" },
  { value: "consignes", label: "Consignes" },
  { value: "profil", label: "Profil & antécédents" },
  { value: "alertes", label: "Alertes" },
  { value: "orientations", label: "Orientations" },
  { value: "documents", label: "Documents" },
  { value: "chronologie", label: "Chronologie" },
  { value: "acces", label: "Accès & consentements" },
];

function Overview({ record, onOpen }: { record: RecordOverview; onOpen: (tab: Tab) => void }) {
  const pregnancy = record.ongoing_pregnancy;
  const ga = gestationalAge(pregnancy?.last_menstrual_period);
  const vitals = record.latest_vital_signs[0];
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      {record.open_alerts.length > 0 && (
        <div className="xl:col-span-2">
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
              { label: "Terme prévu", value: formatDate(pregnancy.estimated_due_date) },
              { label: "DDR", value: formatDate(pregnancy.last_menstrual_period) },
              { label: "Gestité / parité", value: `G${pregnancy.gravidity ?? "?"} P${pregnancy.parity ?? "?"}` },
            ]}
          />
        ) : (
          <p className="text-[13.5px] text-ink-muted">Aucune grossesse en cours.</p>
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
          <p className="text-[13.5px] text-ink-muted">Profil non renseigné.</p>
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
            <p className="mb-2 text-[12.5px] text-ink-muted">{formatDateTime(vitals.measured_at)}</p>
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
          <p className="text-[13.5px] text-ink-muted">Aucune mesure.</p>
        )}
      </Card>
      <Card>
        <CardHeader title="Consultations récentes" icon="clipboard" actions={<Button size="sm" variant="ghost" onClick={() => onOpen("consultations")}>Toutes</Button>} />
        {record.recent_consultations.length ? (
          <ul className="divide-y divide-line">
            {record.recent_consultations.map((item) => (
              <li key={item.id} className="py-2.5">
                <p className="text-[14px] font-medium">
                  {CONSULTATION_KIND_LABELS[item.kind]} · {formatDate(item.occurred_at)}{" "}
                  <Badge tone={CONSULTATION_STATUS[item.status].tone}>{CONSULTATION_STATUS[item.status].label}</Badge>
                </p>
                <p className="line-clamp-2 text-[13px] text-ink-muted">{item.assessment || item.reason}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13.5px] text-ink-muted">Aucune consultation.</p>
        )}
      </Card>
      <Card>
        <CardHeader title="Traitements en cours" icon="pill" />
        {record.active_prescriptions.length ? (
          <ul className="space-y-1.5 text-[14px]">
            {record.active_prescriptions.map((item) => (
              <li key={item.id}>
                <span className="font-medium">{item.medication}</span>
                <span className="text-ink-muted"> {[item.dosage, item.frequency, item.duration].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13.5px] text-ink-muted">Aucun traitement en cours.</p>
        )}
      </Card>
      <Card>
        <CardHeader title="Orientations et avis en cours" icon="route" />
        {record.open_referrals.length === 0 && record.open_teleexpertise_requests.length === 0 ? (
          <p className="text-[13.5px] text-ink-muted">Aucune orientation ni demande d'avis en cours.</p>
        ) : (
          <ul className="space-y-2 text-[14px]">
            {record.open_referrals.map((item) => (
              <li key={item.id}>
                {REFERRAL_DECISION_LABELS[item.decision]} <Badge tone={REFERRAL_STATE[item.state].tone}>{REFERRAL_STATE[item.state].label}</Badge>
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
  return (
    <div className="space-y-5">
      <PageHeader
        back={{ to: "/patientes", label: "Patientes" }}
        eyebrow={data ? `Dossier n° ${data.record_number}` : "Dossier patiente"}
        title={
          data ? (
            <span className="flex items-center gap-3">
              <Avatar first={data.first_name} last={data.last_name} size="lg" tone="accent" />
              <span>
                {data.last_name.toUpperCase()} {data.first_name}
              </span>
            </span>
          ) : (
            "Chargement…"
          )
        }
        description={
          data && (
            <span>
              {age !== null ? `${age} ans · née le ${formatDate(data.birth_date)}` : "Date de naissance non renseignée"}
              {data.locality ? ` · ${data.locality}` : ""}
              {data.phone ? ` · ${data.phone}` : ""}
              {data.emergency_contact_name ? ` · À prévenir : ${data.emergency_contact_name} ${data.emergency_contact_phone}` : ""}
            </span>
          )
        }
        actions={
          data && (
            <>
              <HistoryButton load={() => api.patients.history(data.id)} title="Fiche d'identité" />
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

      <Tabs label="Sections du dossier" tabs={TABS} value={tab} onChange={setTab} />

      {!data ? (
        <Card>
          <Skeleton lines={6} />
        </Card>
      ) : (
        <div role="tabpanel">
          {tab === "synthese" &&
            (record.error ? <ErrorState error={record.error} onRetry={record.reload} /> : record.data ? <Overview record={record.data} onOpen={setTab} /> : <Skeleton lines={6} />)}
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
        </div>
      )}
      {editing && data && <PatientFormModal patient={data} onClose={() => setEditing(false)} />}
    </div>
  );
}
