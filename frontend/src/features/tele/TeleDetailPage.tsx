/**
 * Détail d'une demande de téléexpertise. Les actions proposées suivent exactement les
 * états autorisés par le backend (teleexpertise/services.py) :
 *  - brouillon : modifier (PATCH), régénérer le résumé, joindre un document, soumettre
 *    (relecture attestée), annuler ;
 *  - soumise : accepter (spécialiste), annuler (demandeur) ;
 *  - accepted / info_requested / answered : messages, demande de compléments (spécialiste,
 *    accepted|answered), compléments (demandeur), avis (spécialiste) ;
 *  - answered : clôture avec décision finale (demandeur).
 */
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../../api/endpoints";
import { isApiError } from "../../api/client";
import { invalidate, useAction, usePolling, useQuery } from "../../api/hooks";
import { isPoolItem, type OpinionRecommendation, type TeleMessageKind, type TeleRequest } from "../../api/types";
import { useUser } from "../../auth/AuthContext";
import { Icon } from "../../components/Icon";
import { Badge, Button, Card, CardHeader, Checkbox, ConfirmDialog, DescriptionList, EmptyState, ErrorState, FormActions, FormError, FormGrid, Modal, Notice, PageHeader, SelectField, Skeleton, TextArea, TextField, useToast } from "../../components/ui";
import { formatDate, formatDateTime, fullName } from "../../lib/format";
import {
  ALERT_SEVERITY,
  ANTECEDENT_LABELS,
  BLOOD_GROUP_LABELS,
  CONSULTATION_KIND_LABELS,
  DOCUMENT_CATEGORY_LABELS,
  OPINION_LABELS,
  RHESUS_LABELS,
  ROLE_SHORT,
  TELE_MESSAGE_LABELS,
  TELE_MODE_LABELS,
  TELE_PRIORITY,
  TELE_STATUS,
  optionsOf,
} from "../../lib/labels";
import { isFieldClinician, isSpecialist } from "../../lib/roles";
import { useOffline } from "../../offline/OfflineContext";
import { usePatients, useStructures } from "../shared/lookups";
import { TeleassistanceCard } from "./Teleassistance";


type Summary = Record<string, unknown>;
const asList = (value: unknown) => (Array.isArray(value) ? (value as Record<string, unknown>[]) : []);
const asObject = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null);
const text = (value: unknown) => (value === null || value === undefined || value === "" ? "—" : String(value));

/** Résumé clinique structuré généré par le backend (teleexpertise/summary.py). */
function ClinicalSummary({ summary }: { summary: Summary }) {
  const patient = asObject(summary.patient);
  const profile = asObject(summary.medical_profile);
  const pregnancy = asObject(summary.pregnancy);
  const vitals = asList(summary.vital_signs)[0];
  return (
    <div className="space-y-4 text-base">
      <DescriptionList
        cols={2}
        items={[
          { label: "Dossier", value: `${text(patient?.record_number)} · ${patient?.age_years ? `${patient.age_years} ans` : "âge inconnu"}` },
          { label: "Groupe / rhésus", value: profile ? `${BLOOD_GROUP_LABELS[profile.blood_group as keyof typeof BLOOD_GROUP_LABELS] ?? "—"} ${RHESUS_LABELS[profile.rhesus as keyof typeof RHESUS_LABELS] ?? ""}` : "—" },
          { label: "Allergies", value: text(profile?.allergies) },
          { label: "Pathologies chroniques", value: text(profile?.chronic_conditions) },
          { label: "Grossesse en cours", value: pregnancy ? `DDR ${formatDate(pregnancy.last_menstrual_period as string)} · terme ${formatDate(pregnancy.estimated_due_date as string)} · G${text(pregnancy.gravidity)} P${text(pregnancy.parity)}` : "Non" },
          {
            label: "Dernières constantes",
            value: vitals
              ? `${formatDateTime(vitals.measured_at as string)} · TA ${text(vitals.systolic_bp)}/${text(vitals.diastolic_bp)} · pouls ${text(vitals.pulse)} · T ${text(vitals.temperature_c)} °C · BCF ${text(vitals.fetal_heart_rate)}`
              : "—",
          },
          ...(asList(summary.antecedents).length
            ? [
                {
                  label: "Antécédents",
                  value: asList(summary.antecedents)
                    .map((item) => `${ANTECEDENT_LABELS[item.category as keyof typeof ANTECEDENT_LABELS] ?? item.category} : ${item.label}`)
                    .join(" · "),
                },
              ]
            : []),
          ...(asList(summary.treatments).length
            ? [{ label: "Traitements", value: asList(summary.treatments).map((item) => `${item.medication} ${text(item.dosage)}`).join(" · ") }]
            : []),
          ...(asList(summary.alerts).length
            ? [
                {
                  label: "Alertes ouvertes",
                  value: asList(summary.alerts)
                    .map((item) => `${ALERT_SEVERITY[item.severity as keyof typeof ALERT_SEVERITY]?.label ?? ""} ${item.title}`)
                    .join(" · "),
                },
              ]
            : []),
          ...(asList(summary.exams).length
            ? [
                {
                  label: "Examens",
                  value: (
                    <ul className="space-y-1">
                      {asList(summary.exams).map((item, index) => (
                        <li key={String(item.id ?? index)}>
                          {String(item.name)} ({formatDate(item.performed_on as string)}) : {text(item.result)}
                        </li>
                      ))}
                    </ul>
                  ),
                },
              ]
            : []),
          ...(asList(summary.recent_consultations).length
            ? [
                {
                  label: "Consultations récentes",
                  value: (
                    <ul className="space-y-1">
                      {asList(summary.recent_consultations).map((item) => (
                        <li key={String(item.id)}>
                          {formatDate(item.occurred_at as string)} · {CONSULTATION_KIND_LABELS[item.kind as keyof typeof CONSULTATION_KIND_LABELS] ?? text(item.kind)} ·{" "}
                          {text(item.assessment || item.reason)}
                        </li>
                      ))}
                    </ul>
                  ),
                },
              ]
            : []),
        ]}
      />
      {Boolean(summary.requester_notes) && (
        <Notice tone="neutral" title="Notes du demandeur">
          <span className="whitespace-pre-line">{String(summary.requester_notes)}</span>
        </Notice>
      )}
    </div>
  );
}

function EditDraftModal({ request, onClose }: { request: TeleRequest; onClose: () => void }) {
  const toast = useToast();
  const action = useAction((changes: Parameters<typeof api.tele.update>[1]) => api.tele.update(request, changes), {
    invalidates: ["tele", `tele:${request.id}`],
    onSuccess: () => {
      toast("Brouillon mis à jour.", "success");
      onClose();
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const notes = String(data.get("notes") ?? "").trim();
    const changes: Parameters<typeof api.tele.update>[1] = {
      reason: String(data.get("reason") ?? "").trim(),
      question: String(data.get("question") ?? "").trim(),
      priority: String(data.get("priority")) as TeleRequest["priority"],
      mode: String(data.get("mode")) as TeleRequest["mode"],
    };
    if (notes !== String(request.clinical_summary.requester_notes ?? "")) {
      changes.clinical_summary = { ...request.clinical_summary, requester_notes: notes };
    }
    void action.run(changes);
  }
  return (
    <Modal open onClose={onClose} size="lg" title="Modifier le brouillon">
      <form onSubmit={submit} noValidate className="space-y-5">
        <FormGrid>
          <SelectField label="Mode" name="mode" defaultValue={request.mode} options={optionsOf(TELE_MODE_LABELS)} />
          <SelectField label="Urgence" name="priority" defaultValue={request.priority} options={Object.entries(TELE_PRIORITY).map(([key, value]) => [key, value.label])} />
          <TextField label="Motif" name="reason" required defaultValue={request.reason} className="sm:col-span-2" error={action.fieldErrors.reason} />
          <TextArea label="Question" name="question" required rows={4} defaultValue={request.question} className="sm:col-span-2" error={action.fieldErrors.question} />
          <TextArea
            label="Notes complémentaires pour le spécialiste"
            name="notes"
            rows={4}
            defaultValue={String(request.clinical_summary.requester_notes ?? "")}
            hint="Ajoutées au résumé clinique. Le résumé devra être relu à nouveau avant soumission."
            className="sm:col-span-2"
          />
        </FormGrid>
        <FormError message={action.error} />
        <FormActions>
          <Button onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" loading={action.busy}>
            Enregistrer
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

function AttachModal({ request, onClose }: { request: TeleRequest; onClose: () => void }) {
  const toast = useToast();
  const docs = useQuery(() => api.documents.list({ patient: request.patient }), [request.patient]);
  const [selected, setSelected] = useState("");
  const action = useAction(() => api.tele.attach(request.id, selected), {
    invalidates: [`tele:${request.id}`],
    onSuccess: () => {
      toast("Document joint.", "success");
      onClose();
    },
  });
  const options = (docs.data?.results ?? [])
    .filter((doc) => doc.status !== "entered_in_error" && !request.attachments.includes(doc.id))
    .map((doc) => [doc.id, `${doc.title} · ${DOCUMENT_CATEGORY_LABELS[doc.category]} · ${formatDate(doc.created_at)}`] as [string, string]);
  return (
    <Modal open onClose={onClose} title="Joindre un document du dossier" description="Pour ajouter un nouveau fichier, téléversez-le d'abord dans l'onglet Documents du dossier.">
      {docs.error ? (
        <ErrorState error={docs.error} onRetry={docs.reload} />
      ) : !docs.data ? (
        <Skeleton />
      ) : options.length === 0 ? (
        <EmptyState compact icon="file" title="Aucun document disponible" action={<Link className="ui-btn ui-btn-secondary" to={`/patientes/${request.patient}?onglet=documents`}>Ouvrir les documents</Link>} />
      ) : (
        <div className="space-y-5">
          <SelectField label="Document" value={selected} onChange={(event) => setSelected(event.target.value)} placeholder="Choisir" options={options} />
          <FormError message={action.error} />
          <FormActions>
            <Button onClick={onClose}>Annuler</Button>
            <Button variant="primary" disabled={!selected} loading={action.busy} onClick={() => void action.run()}>
              Joindre
            </Button>
          </FormActions>
        </div>
      )}
    </Modal>
  );
}

/** Documents joints à la demande, téléchargeables avec les droits de l'utilisateur (accès audité). */
function AttachmentsCard({ request }: { request: TeleRequest }) {
  const toast = useToast();
  const docs = useQuery(() => api.documents.list({ patient: request.patient }), [request.patient, request.attachments.length], {
    enabled: request.attachments.length > 0,
  });
  const attached = (docs.data?.results ?? []).filter((doc) => request.attachments.includes(doc.id));
  return (
    <Card>
      <CardHeader title="Pièces jointes" subtitle={`${request.attachments.length} document(s)`} icon="file" />
      {request.attachments.length === 0 ? (
        <p className="text-base text-ink-muted">Aucun document joint à cette demande.</p>
      ) : docs.error ? (
        <ErrorState error={docs.error} onRetry={docs.reload} />
      ) : !docs.data ? (
        <Skeleton lines={2} />
      ) : (
        <ul className="divide-y divide-line">
          {attached.map((doc) => (
            <li key={doc.id} className="flex items-center justify-between gap-3 py-2.5">
              <span className="min-w-0">
                <span className="block truncate font-medium">{doc.title}</span>
                <span className="text-sm text-ink-muted">
                  {DOCUMENT_CATEGORY_LABELS[doc.category]} · {formatDate(doc.created_at)}
                </span>
              </span>
              <Button
                size="sm"
                variant="ghost"
                icon="download"
                onClick={() => void api.documents.download(doc).catch(() => toast("Téléchargement impossible.", "danger"))}
              >
                Ouvrir
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function OpinionModal({ request, onClose }: { request: TeleRequest; onClose: () => void }) {
  const toast = useToast();
  const { structures } = useStructures();
  const [recommendation, setRecommendation] = useState<OpinionRecommendation>("conduct");
  const action = useAction((body: Parameters<typeof api.tele.giveOpinion>[1]) => api.tele.giveOpinion(request.id, body), {
    invalidates: ["tele", `tele:${request.id}`],
    onSuccess: () => {
      toast("Avis transmis au demandeur.", "success");
      onClose();
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void action.run({
      opinion: String(data.get("opinion") ?? "").trim(),
      recommendation,
      recommended_structure: recommendation === "referral" ? String(data.get("recommended_structure") ?? "") || null : null,
    });
  }
  return (
    <Modal open onClose={onClose} size="lg" title="Rendre un avis">
      <form onSubmit={submit} noValidate className="space-y-5">
        <FormGrid cols={1}>
          <SelectField label="Recommandation" value={recommendation} onChange={(event) => setRecommendation(event.target.value as OpinionRecommendation)} options={optionsOf(OPINION_LABELS)} />
          {recommendation === "referral" && (
            <SelectField label="Structure recommandée" name="recommended_structure" placeholder="Non précisée" options={structures.map((item) => [item.id, item.name])} optional error={action.fieldErrors.recommended_structure} />
          )}
          <TextArea label="Avis détaillé" name="opinion" required rows={7} error={action.fieldErrors.opinion} />
        </FormGrid>
        <FormError message={action.error} />
        <FormActions>
          <Button onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" loading={action.busy}>
            Transmettre l'avis
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

/** Rafraîchissement des échanges ouverts et de l'état de la demande (onglet visible uniquement). */
const MESSAGES_MS = 15_000;
const REQUEST_MS = 30_000;

/** Étapes du circuit d'une demande, datées par le serveur ; l'étape en cours est mise en avant. */
function StatusTimeline({ request }: { request: TeleRequest }) {
  const cancelled = request.status === "cancelled";
  const steps: { label: string; at: string | null }[] = [
    { label: "Créée", at: request.created_at },
    { label: "Soumise aux spécialistes", at: request.submitted_at },
    { label: "Prise en charge", at: request.accepted_at },
    { label: "Avis rendu", at: request.answered_at },
  ];
  if (cancelled) {
    while (steps.length > 1 && !steps[steps.length - 1].at) steps.pop();
    steps.push({ label: "Annulée", at: request.closed_at });
  } else {
    steps.push({ label: "Clôturée", at: request.closed_at });
  }
  const current = steps.findIndex((step) => !step.at);
  return (
    <ol className="space-y-0">
      {steps.map((step, index) => {
        const done = Boolean(step.at);
        const isCurrent = index === current;
        const last = index === steps.length - 1;
        return (
          <li key={step.label} className="relative flex gap-3 pb-4 last:pb-0">
            {!last && <span aria-hidden="true" className={`absolute left-[11px] top-6 h-[calc(100%-20px)] w-px ${done ? "bg-brand-300" : "bg-line-strong"}`} />}
            <span
              aria-hidden="true"
              className={`relative mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
                done
                  ? cancelled && last
                    ? "border-danger-200 bg-danger-50 text-danger-600"
                    : "border-brand-600 bg-brand-600 text-white"
                  : isCurrent
                    ? "border-brand-500 bg-brand-50 text-brand-700"
                    : "border-line-strong bg-surface text-ink-muted"
              }`}
            >
              {done ? <Icon name={cancelled && last ? "x" : "check"} size={13} /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}
            </span>
            <span className="min-w-0">
              <span className={`block text-base ${done || isCurrent ? "font-medium text-ink" : "text-ink-muted"}`}>
                {step.label}
                {isCurrent && <span className="sr-only"> (étape en cours)</span>}
              </span>
              <span className="block text-sm text-ink-muted">{done ? formatDateTime(step.at) : isCurrent ? "En attente" : "À venir"}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Conversation({ request, isRequester, isAssigned }: { request: TeleRequest; isRequester: boolean; isAssigned: boolean }) {
  const toast = useToast();
  const messages = useQuery(() => api.tele.messages(request.id), [request.id], { tags: [`tele:${request.id}`] });
  const { online } = useOffline();
  const [body, setBody] = useState("");
  const open = ["accepted", "info_requested", "answered"].includes(request.status);
  usePolling(messages.reload, MESSAGES_MS, open && online);
  const kinds: [TeleMessageKind, string][] = [["message", TELE_MESSAGE_LABELS.message]];
  if (isAssigned && (request.status === "accepted" || request.status === "answered")) kinds.push(["info_request", TELE_MESSAGE_LABELS.info_request]);
  if (isRequester && request.status === "info_requested") kinds.unshift(["info_response", TELE_MESSAGE_LABELS.info_response]);
  const [kind, setKind] = useState<TeleMessageKind>(kinds[0][0]);
  const effectiveKind = kinds.some(([value]) => value === kind) ? kind : kinds[0][0];
  const send = useAction(() => api.tele.sendMessage(request.id, { kind: effectiveKind, body: body.trim() }), {
    invalidates: ["tele", `tele:${request.id}`],
    onSuccess: () => {
      setBody("");
      toast("Message envoyé.", "success");
    },
  });
  return (
    <Card>
      <CardHeader title="Échanges" icon="message" />
      {messages.error && !messages.data ? (
        <ErrorState error={messages.error} onRetry={messages.reload} />
      ) : !messages.data ? (
        <Skeleton />
      ) : messages.data.length === 0 ? (
        <p className="text-base text-ink-muted">Aucun message.</p>
      ) : (
        <ul className="space-y-3">
          {messages.data.map((message) => {
            const mine = isSpecialist(message.author_role) === isAssigned;
            return (
              <li key={message.id} className={`max-w-[85%] rounded-[14px] px-4 py-3 ${mine ? "ml-auto bg-brand-50" : "bg-surface-soft"}`}>
                <p className="text-xs font-semibold text-ink-muted">
                  {ROLE_SHORT[message.author_role]} · {formatDateTime(message.created_at)}
                  {message.kind !== "message" && (
                    <>
                      {" "}
                      <Badge tone={message.kind === "info_request" ? "warning" : "info"}>{TELE_MESSAGE_LABELS[message.kind]}</Badge>
                    </>
                  )}
                </p>
                <p className="mt-1 whitespace-pre-line text-base">{message.body}</p>
              </li>
            );
          })}
        </ul>
      )}
      {open && (isRequester || isAssigned) ? (
        <form
          className="mt-4 space-y-3 border-t border-line pt-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (body.trim() && online) void send.run();
          }}
        >
          {kinds.length > 1 && <SelectField label="Type" value={effectiveKind} onChange={(event) => setKind(event.target.value as TeleMessageKind)} options={kinds} />}
          <TextArea label="Message" value={body} onChange={(event) => setBody(event.target.value)} rows={3} required error={send.fieldErrors.body} />
          {!online && (
            <Notice tone="warning" icon="wifiOff">
              Hors connexion : l'envoi reprendra quand la connexion sera rétablie. Votre texte est conservé sur cette page.
            </Notice>
          )}
          <FormError message={send.error} />
          <FormActions>
            <Button type="submit" variant="primary" icon="send" loading={send.busy} disabled={!body.trim() || !online}>
              Envoyer
            </Button>
          </FormActions>
        </form>
      ) : (
        <p className="mt-3 text-sm text-ink-muted">
          {request.status === "closed" || request.status === "cancelled"
            ? "Demande terminée : les échanges sont conservés en lecture seule."
            : open
              ? "Seuls le demandeur et le spécialiste en charge peuvent écrire dans cet échange."
              : "Les échanges s'ouvrent une fois la demande prise en charge, jusqu'à sa clôture."}
        </p>
      )}
    </Card>
  );
}

export function TeleDetailPage() {
  const { requestId = "" } = useParams();
  const user = useUser();
  const toast = useToast();
  const navigate = useNavigate();
  const query = useQuery(() => api.tele.get(requestId), [requestId], { tags: [`tele:${requestId}`] });
  const item = query.data;
  usePolling(query.reload, REQUEST_MS, Boolean(item) && !["draft", "closed", "cancelled"].includes(item?.status ?? ""));
  const full = item && !isPoolItem(item) ? item : null;
  const opinions = useQuery(() => api.tele.opinions(requestId), [requestId], { tags: [`tele:${requestId}`], enabled: Boolean(full) });
  const names = usePatients([full?.patient]);
  const [modal, setModal] = useState<"edit" | "attach" | "opinion" | "submit" | "cancel" | "close" | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [finalDecision, setFinalDecision] = useState("");

  const isRequester = Boolean(full && isFieldClinician(user.role) && user.structure_id === full.requester_structure_id);
  const isAssigned = Boolean(full && full.specialist === user.id);
  // Nom du spécialiste désigné : annuaire réservé aux soignants demandeurs.
  const specialists = useQuery(() => api.tele.specialists(), [], { enabled: isFieldClinician(user.role) && Boolean(full?.specialist) });
  const assignedSpecialist = specialists.data?.find((item) => item.id === full?.specialist);
  const specialistLabel = !full?.specialist
    ? "File commune (non attribuée)"
    : isAssigned
      ? "Vous"
      : full.specialist_name
        ? `Dr ${full.specialist_name}`
        : assignedSpecialist
          ? `Dr ${assignedSpecialist.first_name} ${assignedSpecialist.last_name}`
          : "Spécialiste désigné";
  const tags = ["tele", `tele:${requestId}`];
  const done = (message: string) => () => {
    setModal(null);
    toast(message, "success");
  };

  const regenerate = useAction(() => api.tele.regenerateSummary(requestId), { invalidates: tags, onSuccess: () => toast("Résumé régénéré depuis le dossier.", "success") });
  const submit = useAction(() => api.tele.submit(full!), { invalidates: tags, onSuccess: done("Demande soumise aux spécialistes.") });
  const accept = useAction(() => api.tele.accept(requestId), {
    invalidates: tags,
    onSuccess: (accepted) => {
      invalidate("patients", `record:${accepted.patient}`);
      toast("Demande prise en charge : le dossier est accessible en lecture.", "success");
    },
  });
  const cancel = useAction(() => api.tele.cancel(requestId), { invalidates: tags, onSuccess: done("Demande annulée.") });
  const close = useAction(() => api.tele.close(requestId, finalDecision.trim()), { invalidates: tags, onSuccess: done("Demande clôturée.") });

  if (query.error && !item) {
    const status = isApiError(query.error) ? query.error.status : 0;
    return (
      <div className="space-y-5">
        <PageHeader title="Demande d'avis" back={{ to: "/teleexpertise", label: "Téléexpertise" }} />
        {status === 404 || status === 403 ? <EmptyState icon="lock" title="Demande introuvable ou non accessible" /> : <ErrorState error={query.error} onRetry={query.reload} />}
      </div>
    );
  }
  if (!item) {
    return (
      <Card>
        <Skeleton lines={8} />
      </Card>
    );
  }

  const patientName = full ? fullName(names[full.patient] ?? undefined) : "";
  const actionCards = full ? (
    <>
      {isRequester && (
        <Card>
          <CardHeader title="Actions" icon="list" />
          <div className="flex flex-col gap-2">
            {full.status === "draft" && (
              <Button variant="primary" icon="send" onClick={() => setModal("submit")}>
                Relire et soumettre
              </Button>
            )}
            {["draft", "accepted", "info_requested"].includes(full.status) && (
              <Button icon="file" onClick={() => setModal("attach")}>
                Joindre un document
              </Button>
            )}
            {full.status === "answered" && (
              <Button variant="primary" icon="check" onClick={() => setModal("close")}>
                Clôturer avec la décision finale
              </Button>
            )}
            {(full.status === "draft" || full.status === "submitted") && (
              <Button variant="ghost" icon="x" onClick={() => setModal("cancel")}>
                Annuler la demande
              </Button>
            )}
            {["closed", "cancelled"].includes(full.status) && <p className="text-base text-ink-muted">Demande terminée.</p>}
            {full.status === "submitted" && <p className="text-base text-ink-muted">En attente de prise en charge par un spécialiste.</p>}
          </div>
        </Card>
      )}
      {isAssigned && ["accepted", "info_requested", "answered"].includes(full.status) && (
        <Card>
          <CardHeader title="Votre avis" icon="stethoscope" />
          <Button variant="primary" icon="edit" className="w-full" onClick={() => setModal("opinion")}>
            {full.status === "answered" ? "Compléter l'avis" : "Rendre un avis"}
          </Button>
        </Card>
      )}
    </>
  ) : null;

  return (
    <div className="space-y-5">
      <PageHeader
        back={{ to: "/teleexpertise", label: "Téléexpertise" }}
        eyebrow={`${TELE_MODE_LABELS[item.mode]} · ${TELE_PRIORITY[item.priority].label}`}
        title={item.reason}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={TELE_STATUS[item.status].tone}>{TELE_STATUS[item.status].label}</Badge>
            {full && (
              <span className="inline-flex items-center gap-1">
                <Icon name="user" size={14} />
                {patientName || "Patiente"}
                {full.patient_record_number && <span className="font-mono text-sm">· {full.patient_record_number}</span>}
              </span>
            )}
            <span className="inline-flex items-center gap-1">
              <Icon name="hospital" size={14} />
              {item.requester_structure_name}
              {full?.requester_name && ` · ${full.requester_name}`}
            </span>
            {item.submitted_at && <span>Soumise le {formatDateTime(item.submitted_at)}</span>}
          </span>
        }
        actions={
          <>
            {/* Le spécialiste n'accède au dossier qu'après la prise en charge (règle backend). */}
            {full && !(isSpecialist(user.role) && ["submitted", "draft"].includes(full.status)) && (
              <Link to={`/patientes/${full.patient}`} className="ui-btn ui-btn-secondary">
                Dossier {patientName && `de ${patientName}`}
              </Link>
            )}
            {isSpecialist(user.role) && item.status === "submitted" && (
              <Button variant="primary" icon="check" loading={accept.busy} onClick={() => void accept.run()}>
                Prendre en charge
              </Button>
            )}
          </>
        }
      />
      {accept.error && <Notice tone="danger">{accept.error}</Notice>}
      {query.error && (
        <Notice tone="warning" icon="wifiOff" action={<Button size="sm" onClick={query.reload}>Réessayer</Button>}>
          Actualisation impossible pour le moment : les dernières informations reçues restent affichées.
        </Notice>
      )}

      {isPoolItem(item) ? (
        <Notice tone="info" title="Demande en attente de prise en charge">
          En la prenant en charge, vous accédez au résumé clinique, aux échanges et au dossier de la patiente (lecture seule).
        </Notice>
      ) : (
        full && (
          <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
            <div className="space-y-5">
              {/* Mobile et tablette : les actions passent avant le détail. */}
              <div className="space-y-5 empty:hidden xl:hidden">{actionCards}</div>
              <TeleassistanceCard request={full} isAssigned={isAssigned} isRequester={isRequester} title={full.patient_record_number ? `Dossier ${full.patient_record_number}` : "Demande d'avis"} />
              <Card>
                <CardHeader
                  title="Question"
                  icon="stethoscope"
                  actions={
                    isRequester &&
                    full.status === "draft" && (
                      <Button size="sm" icon="edit" onClick={() => setModal("edit")}>
                        Modifier
                      </Button>
                    )
                  }
                />
                <p className="whitespace-pre-line text-md">{full.question || "—"}</p>
              </Card>
              <Card>
                <CardHeader
                  title="Résumé clinique"
                  subtitle={
                    full.summary_validated_at
                      ? `Relu et validé le ${formatDateTime(full.summary_validated_at)}`
                      : full.summary_generated_at
                        ? `Généré depuis le dossier le ${formatDateTime(full.summary_generated_at)} · à relire avant soumission`
                        : undefined
                  }
                  icon="clipboard"
                  actions={
                    isRequester &&
                    full.status === "draft" && (
                      <Button size="sm" variant="ghost" icon="refresh" loading={regenerate.busy} onClick={() => void regenerate.run()}>
                        Régénérer
                      </Button>
                    )
                  }
                />
                {regenerate.error && <FormError message={regenerate.error} />}
                {Object.keys(full.clinical_summary).length ? <ClinicalSummary summary={full.clinical_summary} /> : <p className="text-ink-muted">Résumé vide.</p>}
                {full.status === "draft" && isRequester && (
                  <p className="mt-3 text-sm text-ink-muted">« Régénérer » remplace le résumé (y compris vos notes) par les données actuelles du dossier.</p>
                )}
              </Card>
              <Conversation request={full} isRequester={isRequester} isAssigned={isAssigned} />
            </div>

            <div className="space-y-5">
              <div className="hidden space-y-5 xl:block xl:empty:hidden">{actionCards}</div>
              <Card>
                <CardHeader title="Avis du spécialiste" icon="medical" />
                {opinions.error ? (
                  <ErrorState error={opinions.error} onRetry={opinions.reload} />
                ) : !opinions.data ? (
                  <Skeleton />
                ) : opinions.data.length === 0 ? (
                  <p className="text-base text-ink-muted">Aucun avis pour le moment.</p>
                ) : (
                  <ul className="space-y-4">
                    {opinions.data.map((opinion) => (
                      <li key={opinion.id}>
                        <p className="text-sm font-semibold text-ink-muted">{formatDateTime(opinion.created_at)}</p>
                        <Badge tone="accent">{OPINION_LABELS[opinion.recommendation]}</Badge>
                        <p className="mt-1 whitespace-pre-line text-base">{opinion.opinion}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              <AttachmentsCard request={full} />
              <Card>
                <CardHeader title="Suivi" icon="clock" />
                <DescriptionList
                  items={[
                    { label: "Demandeur", value: `${full.requester_name ?? "—"} · ${full.requester_structure_name}` },
                    { label: "Spécialiste", value: specialistLabel },
                  ]}
                />
                <div className="mt-4 border-t border-line pt-4">
                  <StatusTimeline request={full} />
                </div>
                {full.final_decision && (
                  <Notice tone="success" title="Décision finale">
                    <span className="whitespace-pre-line">{full.final_decision}</span>
                  </Notice>
                )}
              </Card>
            </div>
          </div>
        )
      )}

      {full && modal === "edit" && <EditDraftModal request={full} onClose={() => setModal(null)} />}
      {full && modal === "attach" && <AttachModal request={full} onClose={() => setModal(null)} />}
      {full && modal === "opinion" && <OpinionModal request={full} onClose={() => setModal(null)} />}
      {full && (
        <Modal
          open={modal === "submit"}
          onClose={() => setModal(null)}
          title="Soumettre la demande"
          footer={
            <>
              <Button onClick={() => setModal(null)}>Retour</Button>
              <Button variant="primary" icon="send" disabled={!reviewed} loading={submit.busy} onClick={() => void submit.run()}>
                Soumettre
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            <p className="text-base">Le résumé clinique sera transmis tel quel aux gynécologues du réseau.</p>
            <Checkbox checked={reviewed} onChange={(event) => setReviewed(event.target.checked)} label="J'ai relu le résumé clinique et je le valide." />
            <FormError message={submit.error} />
          </div>
        </Modal>
      )}
      <ConfirmDialog
        open={modal === "cancel"}
        title="Annuler la demande"
        message="La demande ne sera plus proposée aux spécialistes."
        confirmLabel="Annuler la demande"
        tone="danger"
        busy={cancel.busy}
        error={cancel.error}
        onConfirm={() => void cancel.run()}
        onClose={() => setModal(null)}
      />
      <Modal
        open={modal === "close"}
        onClose={() => setModal(null)}
        title="Clôturer la demande"
        description="La décision finale est intégrée au dossier de la patiente."
        footer={
          <>
            <Button onClick={() => setModal(null)}>Retour</Button>
            <Button variant="primary" disabled={!finalDecision.trim()} loading={close.busy} onClick={() => void close.run()}>
              Clôturer
            </Button>
          </>
        }
      >
        <TextArea label="Décision finale" value={finalDecision} onChange={(event) => setFinalDecision(event.target.value)} rows={5} required error={close.fieldErrors.final_decision} />
        <FormError message={close.error} />
      </Modal>
      {!full && !isPoolItem(item) && <Button onClick={() => navigate("/teleexpertise")}>Retour</Button>}
    </div>
  );
}
