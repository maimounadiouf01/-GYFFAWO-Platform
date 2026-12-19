/**
 * Sections cliniques du dossier patiente. Chaque section lit et écrit via les routes
 * `care/*` et `alerts/*` ; les règles d'état reprennent celles du backend :
 *  - consultation validée : seuls le partage et la synthèse patiente restent modifiables ;
 *  - orientation : modifiable tant qu'elle n'est pas envoyée ; envoi réservé aux transferts ;
 *  - alerte résolue : figée.
 */
import { useState, type ReactNode } from "react";
import { api } from "../../api/endpoints";
import { useAction } from "../../api/hooks";
import type {
  Antecedent,
  CareInstruction,
  Consultation,
  ExamResult,
  MedicalAlert,
  MedicalProfile,
  Pregnancy,
  Prescription,
  Referral,
  VitalSigns,
} from "../../api/types";
import { useUser } from "../../auth/AuthContext";
import { Badge, Button, ConfirmDialog, useToast } from "../../components/ui";
import { formatDate, formatDateTime, gestationalAge, todayISO } from "../../lib/format";
import {
  ALERT_SEVERITY,
  ALERT_STATE,
  ANTECEDENT_LABELS,
  BLOOD_GROUP_LABELS,
  CONSULTATION_KIND_LABELS,
  CONSULTATION_STATUS,
  EXAM_CATEGORY_LABELS,
  REFERRAL_DECISION_LABELS as REFERRAL_DECISION,
  REFERRAL_STATE,
  RHESUS_LABELS,
  TRANSFER_DECISIONS,
  optionsOf,
} from "../../lib/labels";
import { useStructures } from "../shared/lookups";
import { ClinicalFormModal, type FieldSpec } from "./ClinicalForm";
import { ClinicalSection, useSectionQuery, type Resource } from "./ClinicalSection";

interface SectionProps {
  patientId: string;
  canWrite: boolean;
}

const r = <T,>(resource: unknown) => resource as Resource<T>;

/** Options « Consultation liée » (facultatif) à partir des consultations du dossier. */
function useConsultationOptions(patientId: string): [string, string][] {
  const query = useSectionQuery<Consultation>("consultations", patientId, api.care.consultations.list);
  return (query.data?.results ?? [])
    .filter((item) => item.status !== "entered_in_error")
    .map((item) => [item.id, `${formatDate(item.occurred_at)} · ${CONSULTATION_KIND_LABELS[item.kind]}`]);
}

function Line({ label, value }: { label: string; value: ReactNode }) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <p className="text-base">
      <span className="text-ink-muted">{label} : </span>
      <span className="whitespace-pre-line">{value}</span>
    </p>
  );
}

// --- Profil médical et antécédents -----------------------------------------

export function ProfileSection({ patientId, canWrite }: SectionProps) {
  return (
    <div className="space-y-5">
      <ClinicalSection<MedicalProfile>
        sectionKey="medical-profiles"
        title="Profil médical"
        icon="heart"
        patientId={patientId}
        resource={r(api.care.medicalProfiles)}
        canWrite={canWrite}
        entity="medical_profile"
        entryLabel="Profil médical"
        what="le profil médical"
        emptyText="Profil médical non renseigné"
        addLabel="Renseigner"
        maxActive={1}
        fields={[
          { name: "blood_group", label: "Groupe sanguin", type: "select", options: optionsOf(BLOOD_GROUP_LABELS), required: true },
          { name: "rhesus", label: "Rhésus", type: "select", options: optionsOf(RHESUS_LABELS), required: true },
          { name: "allergies", label: "Allergies", type: "textarea" },
          { name: "chronic_conditions", label: "Pathologies chroniques", type: "textarea" },
          { name: "notes", label: "Notes", type: "textarea" },
        ]}
        defaults={{ blood_group: "unknown", rhesus: "unknown" }}
        renderItem={(item) => (
          <div className="space-y-1">
            <p className="font-semibold">
              Groupe {BLOOD_GROUP_LABELS[item.blood_group]} · Rhésus {RHESUS_LABELS[item.rhesus]}
            </p>
            <Line label="Allergies" value={item.allergies} />
            <Line label="Pathologies chroniques" value={item.chronic_conditions} />
            <Line label="Notes" value={item.notes} />
          </div>
        )}
      />
      <ClinicalSection<Antecedent>
        sectionKey="antecedents"
        title="Antécédents"
        icon="history"
        patientId={patientId}
        resource={r(api.care.antecedents)}
        canWrite={canWrite}
        entity="antecedent"
        entryLabel="Antécédent"
        what="cet antécédent"
        emptyText="Aucun antécédent enregistré"
        fields={[
          { name: "category", label: "Catégorie", type: "select", options: optionsOf(ANTECEDENT_LABELS), required: true },
          { name: "label", label: "Intitulé", type: "text", required: true },
          { name: "onset_date", label: "Date de survenue", type: "date", max: todayISO() },
          { name: "details", label: "Détails", type: "textarea" },
        ]}
        defaults={{ category: "medical" }}
        renderItem={(item) => (
          <div>
            <p className="font-semibold">
              {item.label} <Badge tone="neutral">{ANTECEDENT_LABELS[item.category]}</Badge>
            </p>
            <Line label="Depuis" value={item.onset_date && formatDate(item.onset_date)} />
            <Line label="Détails" value={item.details} />
          </div>
        )}
      />
    </div>
  );
}

// --- Grossesses ---------------------------------------------------------------

export function PregnancySection({ patientId, canWrite }: SectionProps) {
  return (
    <ClinicalSection<Pregnancy>
      sectionKey="pregnancies"
      title="Grossesses"
      subtitle="Une seule grossesse en cours à la fois."
      icon="baby"
      patientId={patientId}
      resource={r(api.care.pregnancies)}
      canWrite={canWrite}
      entity="pregnancy"
      entryLabel="Grossesse"
      what="cette grossesse"
      emptyText="Aucune grossesse enregistrée"
      fields={[
        { name: "state", label: "État", type: "select", options: [["ongoing", "En cours"], ["ended", "Terminée"]], required: true },
        { name: "last_menstrual_period", label: "Date des dernières règles", type: "date", max: todayISO() },
        { name: "estimated_due_date", label: "Date prévue d'accouchement", type: "date" },
        { name: "gravidity", label: "Gestité", type: "number", min: 0 },
        { name: "parity", label: "Parité", type: "number", min: 0 },
        { name: "end_date", label: "Date de fin", type: "date", max: todayISO(), hint: "Si la grossesse est terminée." },
        { name: "outcome", label: "Issue", type: "text" },
        { name: "notes", label: "Notes", type: "textarea" },
      ]}
      defaults={{ state: "ongoing" }}
      renderItem={(item) => {
        const ga = item.state === "ongoing" ? gestationalAge(item.last_menstrual_period) : null;
        return (
          <div className="space-y-1">
            <p className="font-semibold">
              {item.state === "ongoing" ? <Badge tone="accent">En cours</Badge> : <Badge tone="neutral">Terminée</Badge>}{" "}
              {ga && `${ga.weeks} SA + ${ga.days} j (indicatif)`}
            </p>
            <Line label="DDR" value={item.last_menstrual_period && formatDate(item.last_menstrual_period)} />
            <Line label="Terme prévu" value={item.estimated_due_date && formatDate(item.estimated_due_date)} />
            <Line label="Gestité / parité" value={item.gravidity !== null || item.parity !== null ? `G${item.gravidity ?? "?"} P${item.parity ?? "?"}` : ""} />
            <Line label="Fin" value={item.end_date && formatDate(item.end_date)} />
            <Line label="Issue" value={item.outcome} />
            <Line label="Notes" value={item.notes} />
          </div>
        );
      }}
    />
  );
}

// --- Consultations ------------------------------------------------------------

function ConsultationActions({ item, patientId }: { item: Consultation; patientId: string }) {
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [sharing, setSharing] = useState(false);
  const validate = useAction(() => api.care.consultations.validate(item), {
    invalidates: [`consultations:${patientId}`, `record:${patientId}`],
    onSuccess: () => {
      setConfirming(false);
      toast("Consultation validée.", "success");
    },
  });
  return (
    <>
      {item.status === "draft" && (
        <Button size="sm" variant="subtle" icon="check" onClick={() => setConfirming(true)}>
          Valider
        </Button>
      )}
      {item.status === "validated" && (
        <Button size="sm" variant="ghost" icon="send" onClick={() => setSharing(true)}>
          {item.shared_with_patient ? "Partage" : "Partager"}
        </Button>
      )}
      <ConfirmDialog
        open={confirming}
        title="Valider la consultation"
        message="Après validation, le contenu clinique n'est plus modifiable (seuls le partage avec la patiente et sa synthèse le restent)."
        confirmLabel="Valider"
        busy={validate.busy}
        error={validate.error}
        onConfirm={() => void validate.run()}
        onClose={() => setConfirming(false)}
      />
      {sharing && (
        <ClinicalFormModal<Consultation>
          title="Partage avec la patiente"
          description="La synthèse partagée apparaît dans l'espace en ligne de la patiente. Rédigez-la en termes simples."
          fields={[
            { name: "shared_with_patient", label: "Partager cette consultation dans l'espace patiente", type: "checkbox" },
            { name: "patient_summary", label: "Synthèse destinée à la patiente", type: "textarea", rows: 5 },
          ]}
          item={item}
          patientId={patientId}
          label="Partage de consultation"
          create={() => Promise.reject(new Error("Création non prévue ici."))}
          update={(current, changes) => api.care.consultations.update(current, changes)}
          tags={[`consultations:${patientId}`]}
          onClose={() => setSharing(false)}
        />
      )}
    </>
  );
}

export function ConsultationSection({ patientId, canWrite }: SectionProps) {
  const pregnancies = useSectionQuery<Pregnancy>("pregnancies", patientId, api.care.pregnancies.list);
  const pregnancyOptions: [string, string][] = (pregnancies.data?.results ?? [])
    .filter((item) => item.status === "active")
    .map((item) => [item.id, `${item.state === "ongoing" ? "En cours" : "Terminée"} · DDR ${formatDate(item.last_menstrual_period)}`]);
  return (
    <ClinicalSection<Consultation>
      sectionKey="consultations"
      title="Consultations"
      subtitle="Brouillon modifiable, puis validation. La patiente ne voit que les consultations partagées."
      icon="clipboard"
      patientId={patientId}
      resource={r(api.care.consultations)}
      canWrite={canWrite}
      entity="consultation"
      entryLabel="Consultation"
      what="cette consultation"
      emptyText="Aucune consultation"
      addLabel="Nouvelle consultation"
      isEditable={(item) => item.status === "draft"}
      fields={[
        { name: "kind", label: "Type", type: "select", options: optionsOf(CONSULTATION_KIND_LABELS), required: true },
        { name: "occurred_at", label: "Date et heure", type: "datetime", required: true },
        { name: "pregnancy", label: "Grossesse liée", type: "select", options: pregnancyOptions, nullable: true, placeholder: "Aucune" },
        { name: "reason", label: "Motif", type: "text", required: true },
        { name: "history", label: "Histoire / anamnèse", type: "textarea" },
        { name: "symptoms", label: "Symptômes", type: "textarea" },
        { name: "examination", label: "Examen clinique", type: "textarea" },
        { name: "assessment", label: "Évaluation / conclusion", type: "textarea" },
        { name: "plan", label: "Conduite à tenir", type: "textarea" },
        { name: "shared_with_patient", label: "Partager avec la patiente", type: "checkbox" },
        { name: "patient_summary", label: "Synthèse destinée à la patiente", type: "textarea" },
      ]}
      defaults={{ kind: "prenatal" }}
      renderItem={(item) => (
        <div className="space-y-1">
          <p className="font-semibold">
            {CONSULTATION_KIND_LABELS[item.kind]} · {formatDateTime(item.occurred_at)}{" "}
            <Badge tone={CONSULTATION_STATUS[item.status].tone}>{CONSULTATION_STATUS[item.status].label}</Badge>{" "}
            {item.shared_with_patient && <Badge tone="brand">Partagée</Badge>}
          </p>
          <Line label="Motif" value={item.reason} />
          <Line label="Symptômes" value={item.symptoms} />
          <Line label="Examen" value={item.examination} />
          <Line label="Évaluation" value={item.assessment} />
          <Line label="Conduite à tenir" value={item.plan} />
          <Line label="Synthèse patiente" value={item.patient_summary} />
        </div>
      )}
      renderActions={canWrite ? (item) => <ConsultationActions item={item} patientId={patientId} /> : undefined}
    />
  );
}

// --- Constantes ---------------------------------------------------------------

export function VitalSignsSection({ patientId, canWrite }: SectionProps) {
  const consultations = useConsultationOptions(patientId);
  return (
    <ClinicalSection<VitalSigns>
      sectionKey="vital-signs"
      title="Constantes"
      icon="activity"
      patientId={patientId}
      resource={r(api.care.vitalSigns)}
      canWrite={canWrite}
      entity="vital_signs"
      entryLabel="Constantes"
      what="ces constantes"
      emptyText="Aucune mesure"
      addLabel="Nouvelle mesure"
      fields={[
        { name: "measured_at", label: "Mesurées le", type: "datetime", required: true },
        { name: "consultation", label: "Consultation liée", type: "select", options: consultations, nullable: true, placeholder: "Aucune" },
        { name: "systolic_bp", label: "TA systolique (mmHg)", type: "number", min: 40, max: 300 },
        { name: "diastolic_bp", label: "TA diastolique (mmHg)", type: "number", min: 20, max: 200 },
        { name: "pulse", label: "Pouls (bpm)", type: "number", min: 20, max: 250 },
        { name: "temperature_c", label: "Température (°C)", type: "number", step: "0.1" },
        { name: "weight_kg", label: "Poids (kg)", type: "number", step: "0.1" },
        { name: "height_cm", label: "Taille (cm)", type: "number", step: "0.1" },
        { name: "fundal_height_cm", label: "Hauteur utérine (cm)", type: "number", step: "0.1" },
        { name: "fetal_heart_rate", label: "BCF (bpm)", type: "number" },
        { name: "notes", label: "Notes", type: "textarea" },
      ]}
      columns={[
        { key: "date", header: "Mesure", primary: true, cell: (item) => <span className="font-medium whitespace-nowrap">{formatDateTime(item.measured_at)}</span> },
        { key: "bp", header: "TA (mmHg)", isEmpty: (item) => item.systolic_bp === null, cell: (item) => (item.systolic_bp !== null ? <span className="tabular">{item.systolic_bp}/{item.diastolic_bp ?? "?"}</span> : "—") },
        { key: "pulse", header: "Pouls", isEmpty: (item) => item.pulse === null, cell: (item) => (item.pulse !== null ? <span className="tabular">{item.pulse} bpm</span> : "—") },
        { key: "temp", header: "Temp.", label: "Température", isEmpty: (item) => item.temperature_c === null, cell: (item) => (item.temperature_c !== null ? <span className="tabular">{item.temperature_c} °C</span> : "—") },
        { key: "weight", header: "Poids", isEmpty: (item) => item.weight_kg === null, cell: (item) => (item.weight_kg !== null ? <span className="tabular">{item.weight_kg} kg</span> : "—") },
        { key: "height", header: "Taille", hideBelow: "xl", isEmpty: (item) => item.height_cm === null, cell: (item) => (item.height_cm !== null ? <span className="tabular">{item.height_cm} cm</span> : "—") },
        { key: "hu", header: "HU", label: "Hauteur utérine", hideBelow: "lg", isEmpty: (item) => item.fundal_height_cm === null, cell: (item) => (item.fundal_height_cm !== null ? <span className="tabular">{item.fundal_height_cm} cm</span> : "—") },
        { key: "bcf", header: "BCF", label: "Bruits du cœur fœtal", hideBelow: "lg", isEmpty: (item) => item.fetal_heart_rate === null, cell: (item) => (item.fetal_heart_rate !== null ? <span className="tabular">{item.fetal_heart_rate} bpm</span> : "—") },
        { key: "notes", header: "Notes", hideBelow: "xl", isEmpty: (item) => !item.notes, cell: (item) => (item.notes ? <span className="line-clamp-2 max-w-[220px] text-sm text-ink-soft">{item.notes}</span> : "—") },
      ]}
      renderItem={(item) => {
        const parts = [
          item.systolic_bp !== null && item.diastolic_bp !== null && `TA ${item.systolic_bp}/${item.diastolic_bp} mmHg`,
          item.pulse !== null && `Pouls ${item.pulse} bpm`,
          item.temperature_c !== null && `${item.temperature_c} °C`,
          item.weight_kg !== null && `${item.weight_kg} kg`,
          item.height_cm !== null && `${item.height_cm} cm`,
          item.fundal_height_cm !== null && `HU ${item.fundal_height_cm} cm`,
          item.fetal_heart_rate !== null && `BCF ${item.fetal_heart_rate} bpm`,
        ].filter(Boolean);
        return (
          <div>
            <p className="font-semibold">{formatDateTime(item.measured_at)}</p>
            <p className="text-base">{parts.length ? parts.join(" · ") : "Aucune valeur saisie"}</p>
            <Line label="Notes" value={item.notes} />
          </div>
        );
      }}
    />
  );
}

// --- Examens ------------------------------------------------------------------

export function ExamSection({ patientId, canWrite }: SectionProps) {
  const consultations = useConsultationOptions(patientId);
  return (
    <ClinicalSection<ExamResult>
      sectionKey="exam-results"
      title="Examens et résultats"
      icon="flask"
      patientId={patientId}
      resource={r(api.care.examResults)}
      canWrite={canWrite}
      entity="exam_result"
      entryLabel="Résultat d'examen"
      what="ce résultat"
      emptyText="Aucun résultat d'examen"
      fields={[
        { name: "category", label: "Catégorie", type: "select", options: optionsOf(EXAM_CATEGORY_LABELS), required: true },
        { name: "name", label: "Examen", type: "text", required: true },
        { name: "performed_on", label: "Réalisé le", type: "date", max: todayISO() },
        { name: "consultation", label: "Consultation liée", type: "select", options: consultations, nullable: true, placeholder: "Aucune" },
        { name: "result", label: "Résultat", type: "textarea", required: true },
      ]}
      defaults={{ category: "biology" }}
      renderItem={(item) => (
        <div>
          <p className="font-semibold">
            {item.name} <Badge tone="neutral">{EXAM_CATEGORY_LABELS[item.category]}</Badge>
          </p>
          <Line label="Date" value={item.performed_on && formatDate(item.performed_on)} />
          <Line label="Résultat" value={item.result} />
          {item.document && <p className="text-sm text-ink-muted">Document joint (onglet Documents)</p>}
        </div>
      )}
    />
  );
}

// --- Prescriptions ------------------------------------------------------------

export function PrescriptionSection({ patientId, canWrite }: SectionProps) {
  const consultations = useConsultationOptions(patientId);
  return (
    <ClinicalSection<Prescription>
      sectionKey="prescriptions"
      title="Prescriptions"
      subtitle="Une prescription n'est visible par la patiente que si elle est partagée."
      icon="pill"
      patientId={patientId}
      resource={r(api.care.prescriptions)}
      canWrite={canWrite}
      entity="prescription"
      entryLabel="Prescription"
      what="cette prescription"
      emptyText="Aucune prescription"
      fields={[
        { name: "medication", label: "Médicament", type: "text", required: true },
        { name: "dosage", label: "Dosage", type: "text" },
        { name: "frequency", label: "Fréquence", type: "text" },
        { name: "duration", label: "Durée", type: "text" },
        { name: "consultation", label: "Consultation liée", type: "select", options: consultations, nullable: true, placeholder: "Aucune" },
        { name: "stopped_at", label: "Arrêtée le", type: "date", hint: "Renseigner pour arrêter le traitement." },
        { name: "instructions", label: "Instructions", type: "textarea" },
        { name: "shared_with_patient", label: "Visible dans l'espace patiente", type: "checkbox" },
      ]}
      columns={[
        {
          key: "medication",
          header: "Médicament",
          primary: true,
          cell: (item) => (
            <span className="block min-w-0 md:max-w-[280px]">
              <span className="block font-medium">{item.medication}</span>
              {item.instructions && <span className="block text-xs whitespace-pre-line text-ink-muted">{item.instructions}</span>}
            </span>
          ),
        },
        {
          key: "posology",
          header: "Posologie",
          isEmpty: (item) => ![item.dosage, item.frequency, item.duration].some(Boolean),
          cell: (item) => [item.dosage, item.frequency, item.duration].filter(Boolean).join(" · ") || "—",
        },
        {
          key: "state",
          header: "Statut",
          cell: (item) => (
            <span className="inline-flex flex-wrap justify-end gap-1 md:justify-start">
              {item.stopped_at ? <Badge tone="muted">Arrêtée le {formatDate(item.stopped_at)}</Badge> : <Badge tone="success">En cours</Badge>}
              {item.shared_with_patient && <Badge tone="brand">Partagée</Badge>}
            </span>
          ),
        },
        { key: "date", header: "Prescrite le", hideBelow: "lg", cell: (item) => <span className="whitespace-nowrap">{formatDate(item.created_at)}</span> },
      ]}
      renderItem={(item) => (
        <div>
          <p className="font-semibold">
            {item.medication} {item.stopped_at ? <Badge tone="muted">Arrêtée le {formatDate(item.stopped_at)}</Badge> : <Badge tone="success">En cours</Badge>}{" "}
            {item.shared_with_patient && <Badge tone="brand">Partagée</Badge>}
          </p>
          <p className="text-base">{[item.dosage, item.frequency, item.duration].filter(Boolean).join(" · ")}</p>
          <Line label="Instructions" value={item.instructions} />
          <p className="text-sm text-ink-muted">Prescrite le {formatDate(item.created_at)}</p>
        </div>
      )}
    />
  );
}

// --- Consignes ----------------------------------------------------------------

export function InstructionSection({ patientId, canWrite }: SectionProps) {
  const consultations = useConsultationOptions(patientId);
  return (
    <ClinicalSection<CareInstruction>
      sectionKey="instructions"
      title="Consignes et recommandations"
      subtitle="Conseils et consignes de suivi ; visibles par la patiente si vous le choisissez."
      icon="info"
      patientId={patientId}
      resource={r(api.care.instructions)}
      canWrite={canWrite}
      entity="care_instruction"
      entryLabel="Consigne"
      what="cette consigne"
      emptyText="Aucune consigne"
      fields={[
        { name: "title", label: "Titre", type: "text", required: true, full: true },
        { name: "content", label: "Contenu", type: "textarea", required: true, rows: 4 },
        { name: "consultation", label: "Consultation liée", type: "select", options: consultations, nullable: true, placeholder: "Aucune" },
        { name: "visible_to_patient", label: "Visible dans l'espace patiente", type: "checkbox" },
      ]}
      defaults={{ visible_to_patient: true }}
      renderItem={(item) => (
        <div>
          <p className="font-semibold">
            {item.title} {item.visible_to_patient && <Badge tone="brand">Visible patiente</Badge>}
          </p>
          <p className="whitespace-pre-line text-base">{item.content}</p>
        </div>
      )}
    />
  );
}

// --- Alertes ------------------------------------------------------------------

export function AlertActions({ item, tags }: { item: MedicalAlert; tags: string[] }) {
  const toast = useToast();
  const [resolving, setResolving] = useState(false);
  const acknowledge = useAction(() => api.alerts.acknowledge(item.id), {
    invalidates: [...tags, "alerts"],
    onSuccess: () => toast("Alerte prise en compte.", "success"),
  });
  const resolve = useAction((note: string) => api.alerts.resolve(item.id, note), {
    invalidates: [...tags, "alerts"],
    onSuccess: () => {
      setResolving(false);
      toast("Alerte résolue.", "success");
    },
  });
  if (item.state === "resolved") return null;
  return (
    <>
      {item.state === "open" && (
        <Button size="sm" variant="subtle" icon="eye" loading={acknowledge.busy} onClick={() => void acknowledge.run()}>
          Prendre en compte
        </Button>
      )}
      <Button size="sm" variant="subtle" icon="check" onClick={() => setResolving(true)}>
        Résoudre
      </Button>
      {acknowledge.error && <span className="text-sm text-danger-600">{acknowledge.error}</span>}
      <ConfirmDialog
        open={resolving}
        title="Résoudre l'alerte"
        message={item.title}
        confirmLabel="Résoudre"
        reasonLabel="Note de résolution"
        reasonMinLength={1}
        busy={resolve.busy}
        error={resolve.error}
        onConfirm={(note) => void resolve.run(note)}
        onClose={() => setResolving(false)}
      />
    </>
  );
}

export function AlertSection({ patientId, canWrite }: SectionProps) {
  const consultations = useConsultationOptions(patientId);
  return (
    <ClinicalSection<MedicalAlert>
      sectionKey="alerts"
      title="Alertes"
      subtitle="Alertes saisies par l'équipe. Aucune alerte n'est générée automatiquement à ce stade."
      icon="alert"
      patientId={patientId}
      resource={r(api.alerts)}
      canWrite={canWrite}
      entity="alert"
      entryLabel="Alerte"
      what="cette alerte"
      emptyText="Aucune alerte"
      addLabel="Signaler"
      isEditable={(item) => item.state !== "resolved"}
      fields={[
        { name: "severity", label: "Gravité", type: "select", options: Object.entries(ALERT_SEVERITY).map(([key, value]) => [key, value.label]), required: true },
        { name: "title", label: "Intitulé", type: "text", required: true },
        { name: "consultation", label: "Consultation liée", type: "select", options: consultations, nullable: true, placeholder: "Aucune" },
        { name: "description", label: "Description", type: "textarea" },
      ]}
      defaults={{ severity: "warning" }}
      renderItem={(item) => (
        <div>
          <p className="font-semibold">
            {item.title} <Badge tone={ALERT_SEVERITY[item.severity].tone}>{ALERT_SEVERITY[item.severity].label}</Badge>{" "}
            <Badge tone={ALERT_STATE[item.state].tone}>{ALERT_STATE[item.state].label}</Badge>
          </p>
          <Line label="Description" value={item.description} />
          <Line label="Résolution" value={item.resolution_note} />
          <p className="text-sm text-ink-muted">Signalée le {formatDateTime(item.created_at)}</p>
        </div>
      )}
      renderActions={canWrite ? (item) => <AlertActions item={item} tags={[`alerts:${patientId}`, `record:${patientId}`]} /> : undefined}
    />
  );
}

// --- Orientations -------------------------------------------------------------

function ReferralActions({ item, patientId }: { item: Referral; patientId: string }) {
  const user = useUser();
  const toast = useToast();
  const tags = [`referrals:${patientId}`, `record:${patientId}`];
  const move = useAction((name: "send" | "receive" | "complete" | "cancel") => api.care.referrals.action(item, name), {
    invalidates: tags,
    onSuccess: () => toast("Orientation mise à jour.", "success"),
  });
  const isOrigin = user.structure_id === item.from_structure_id;
  const isDestination = Boolean(item.to_structure) && user.structure_id === item.to_structure;
  const buttons: [string, "send" | "receive" | "complete" | "cancel"][] = [];
  if (isOrigin && item.state === "decided" && TRANSFER_DECISIONS.includes(item.decision)) buttons.push(["Envoyer", "send"]);
  if (isDestination && item.state === "sent") buttons.push(["Accuser réception", "receive"]);
  if (item.state === "decided" || item.state === "received") buttons.push(["Terminer", "complete"]);
  if (isOrigin && (item.state === "decided" || item.state === "sent")) buttons.push(["Annuler l'orientation", "cancel"]);
  return (
    <>
      {buttons.map(([text, name]) => (
        <Button key={name} size="sm" variant={name === "cancel" ? "ghost" : "subtle"} loading={move.busy} onClick={() => void move.run(name)}>
          {text}
        </Button>
      ))}
      {move.error && <span className="text-sm text-danger-600">{move.error}</span>}
    </>
  );
}

export function ReferralSection({ patientId, canWrite }: SectionProps) {
  const consultations = useConsultationOptions(patientId);
  const { structures } = useStructures();
  const structureName = (id: string | null) => structures.find((item) => item.id === id)?.name;
  return (
    <ClinicalSection<Referral>
      sectionKey="referrals"
      title="Orientations et références"
      subtitle="Une référence vers une autre structure doit être envoyée pour que la structure d'accueil la reçoive."
      icon="route"
      patientId={patientId}
      resource={r(api.care.referrals)}
      canWrite={canWrite}
      entity="referral"
      entryLabel="Orientation"
      what="cette orientation"
      emptyText="Aucune orientation"
      addLabel="Décider une orientation"
      isEditable={(item) => item.state === "decided"}
      fields={[
        { name: "decision", label: "Décision", type: "select", options: Object.entries(REFERRAL_DECISION).map(([key, value]) => [key, value]), required: true },
        {
          name: "to_structure",
          label: "Structure d'accueil",
          type: "select",
          options: structures.filter((item) => item.is_active).map((item) => [item.id, item.name]),
          nullable: true,
          placeholder: "Aucune (ou hors réseau)",
          hint: "Requis pour envoyer une référence à une structure du réseau.",
        },
        { name: "destination_label", label: "Destination (hors réseau)", type: "text" },
        { name: "consultation", label: "Consultation liée", type: "select", options: consultations, nullable: true, placeholder: "Aucune" },
        { name: "reason", label: "Motif", type: "textarea", required: true },
        { name: "notes", label: "Notes", type: "textarea" },
      ]}
      defaults={{ decision: "local_care" }}
      renderItem={(item) => (
        <div>
          <p className="font-semibold">
            {REFERRAL_DECISION[item.decision]} <Badge tone={REFERRAL_STATE[item.state].tone}>{REFERRAL_STATE[item.state].label}</Badge>
          </p>
          <Line label="Vers" value={structureName(item.to_structure) ?? item.destination_label} />
          <Line label="Motif" value={item.reason} />
          <Line label="Notes" value={item.notes} />
          <p className="text-sm text-ink-muted">
            Décidée le {formatDate(item.created_at)}
            {item.sent_at && ` · envoyée le ${formatDate(item.sent_at)}`}
            {item.received_at && ` · reçue le ${formatDate(item.received_at)}`}
            {item.completed_at && ` · terminée le ${formatDate(item.completed_at)}`}
          </p>
        </div>
      )}
      renderActions={canWrite ? (item) => <ReferralActions item={item} patientId={patientId} /> : undefined}
    />
  );
}
