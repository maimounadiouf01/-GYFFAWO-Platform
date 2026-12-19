/** Documents, chronologie, accès à l'espace patiente et consentements. */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api/endpoints";
import { useAction, useQuery } from "../../api/hooks";
import type { ConsentKind, MedicalDocument, Patient } from "../../api/types";
import { useUser } from "../../auth/AuthContext";
import { Badge, Button, Card, CardHeader, Checkbox, EmptyState, ErrorState, FormActions, FormError, FormGrid, IconButton, Modal, Notice, SelectField, Skeleton, TextArea, useToast } from "../../components/ui";
import { formatDateTime, formatSize, formatTime } from "../../lib/format";
import { newId } from "../../lib/id";
import { ALERT_SEVERITY, CONSENT_KIND_LABELS, CONSENT_METHOD_LABELS, DOCUMENT_CATEGORY_LABELS, TIMELINE_LABELS, optionsOf } from "../../lib/labels";
import { isSpecialist } from "../../lib/roles";
import { HistoryButton, VoidButton } from "../shared/Revisions";
import { UploadModal } from "../shared/UploadForm";

// --- Documents ----------------------------------------------------------------

export function DocumentSection({ patientId, canWrite }: { patientId: string; canWrite: boolean }) {
  const user = useUser();
  const toast = useToast();
  const tags = [`documents:${patientId}`];
  const query = useQuery(() => api.documents.list({ patient: patientId }), [patientId], { tags });
  const [uploading, setUploading] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const canUpload = canWrite || isSpecialist(user.role);

  const upload = useAction((form: FormData) => api.documents.upload(form), {
    invalidates: tags,
    onSuccess: () => {
      setUploading(false);
      toast("Document ajouté au dossier.", "success");
    },
  });

  async function download(doc: MedicalDocument) {
    setDownloadError("");
    try {
      await api.documents.download(doc);
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : "Téléchargement impossible.");
    }
  }

  const items = (query.data?.results ?? []).filter((doc) => doc.status !== "entered_in_error");
  return (
    <Card>
      <CardHeader
        title="Documents"
        subtitle="Comptes rendus, résultats, images et enregistrements. Chaque téléchargement est tracé."
        icon="file"
        actions={
          canUpload && (
            <Button size="sm" variant="primary" icon="upload" onClick={() => setUploading(true)}>
              Téléverser
            </Button>
          )
        }
      />
      <FormError message={downloadError} />
      {query.error ? (
        <ErrorState error={query.error} onRetry={query.reload} />
      ) : !query.data ? (
        <Skeleton />
      ) : items.length === 0 ? (
        <EmptyState compact icon="file" title="Aucun document" />
      ) : (
        <ul className="ui-list">
          {items.map((doc) => (
            <li key={doc.id} className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold">
                  {doc.title} <Badge tone="neutral">{DOCUMENT_CATEGORY_LABELS[doc.category]}</Badge>{" "}
                  {doc.origin === "patient" && <Badge tone="accent">Déposé par la patiente</Badge>}{" "}
                  {doc.shared_with_patient && <Badge tone="brand">Partagé</Badge>}
                </p>
                <p className="text-[12.5px] text-ink-muted">
                  {formatDateTime(doc.created_at)} · {formatSize(doc.size_bytes)} · {doc.content_type}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <Button size="sm" variant="subtle" icon="download" onClick={() => void download(doc)}>
                  Télécharger
                </Button>
                {canWrite && <ShareDocument doc={doc} tags={tags} />}
                <HistoryButton load={() => api.documents.history(doc.id)} title={doc.title} />
                {canWrite && <VoidButton what="ce document" invalidates={tags} onVoid={(reason) => api.documents.void(doc.id, reason)} />}
              </div>
            </li>
          ))}
        </ul>
      )}
      {uploading && (
        <UploadModal
          title="Téléverser un document"
          onClose={() => setUploading(false)}
          busy={upload.busy}
          error={upload.error}
          fieldErrors={upload.fieldErrors}
          onSubmit={(form) => {
            form.set("id", newId());
            form.set("patient", patientId);
            form.set("shared_with_patient", form.get("share") === "on" ? "true" : "false");
            form.delete("share");
            void upload.run(form);
          }}
        >
          {canWrite && <Checkbox name="share" label="Partager dans l'espace patiente" />}
        </UploadModal>
      )}
    </Card>
  );
}

function ShareDocument({ doc, tags }: { doc: MedicalDocument; tags: string[] }) {
  const toast = useToast();
  const action = useAction(
    () => api.documents.update(doc, { shared_with_patient: !doc.shared_with_patient }),
    { invalidates: tags, onSuccess: () => toast(doc.shared_with_patient ? "Partage retiré." : "Document partagé avec la patiente.", "success") },
  );
  return (
    <Button size="sm" variant="ghost" icon={doc.shared_with_patient ? "eyeOff" : "eye"} loading={action.busy} onClick={() => void action.run()} title={action.error || undefined}>
      {doc.shared_with_patient ? "Ne plus partager" : "Partager"}
    </Button>
  );
}

// --- Chronologie --------------------------------------------------------------

export function TimelineSection({ patientId }: { patientId: string }) {
  const query = useQuery(() => api.patients.timeline(patientId), [patientId], { tags: [`record:${patientId}`] });
  const events = query.data?.results ?? [];
  let lastDay = "";
  return (
    <Card>
      <CardHeader title="Chronologie" subtitle="Tous les événements du dossier, du plus récent au plus ancien." icon="clock" />
      {query.error ? (
        <ErrorState error={query.error} onRetry={query.reload} />
      ) : !query.data ? (
        <Skeleton lines={6} />
      ) : events.length === 0 ? (
        <EmptyState compact icon="clock" title="Aucun événement" />
      ) : (
        <ol className="ui-timeline">
          {events.map((event) => {
            const day = new Date(event.occurred_at).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
            const header = day !== lastDay ? day : null;
            lastDay = day;
            return (
              <li key={`${event.type}-${event.id}`}>
                {header && <p className="mb-1 text-[12px] font-semibold tracking-wide text-ink-muted uppercase">{header}</p>}
                <p className="text-[14px]">
                  <span className="font-semibold">{TIMELINE_LABELS[event.type] ?? event.type}</span> · {event.title}{" "}
                  {event.severity && <Badge tone={ALERT_SEVERITY[event.severity].tone}>{ALERT_SEVERITY[event.severity].label}</Badge>}
                  {event.request_id && (
                    <Link to={`/teleexpertise/${event.request_id}`} className="ml-1 text-[13px] font-semibold text-brand-700 hover:underline">
                      Voir la demande
                    </Link>
                  )}
                </p>
                <p className="text-[12.5px] text-ink-muted">{formatTime(event.occurred_at)}</p>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}

// --- Espace patiente et consentements -----------------------------------------

const CODE_VISIBLE_MS = 2 * 60 * 1000;

function LinkCodeCard({ patient }: { patient: Patient }) {
  const toast = useToast();
  const [code, setCode] = useState<{ code: string; expires_at: string } | null>(null);
  const [visible, setVisible] = useState(false);
  const action = useAction(() => api.patients.linkCode(patient.id), {
    onSuccess: (result) => {
      setCode(result);
      setVisible(true);
    },
  });

  useEffect(() => {
    if (!code) return;
    const timer = setTimeout(() => {
      setCode(null);
      setVisible(false);
    }, CODE_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [code]);

  return (
    <Card>
      <CardHeader
        title="Espace patiente en ligne"
        subtitle={patient.has_account ? "La patiente a relié son compte à ce dossier." : "La patiente crée un compte, puis saisit le code de liaison."}
        icon="link"
      />
      {patient.has_account ? (
        <Notice tone="success" title="Compte relié">
          Elle voit les consultations, consignes, prescriptions et documents que vous partagez.
        </Notice>
      ) : (
        <div className="space-y-3">
          {code ? (
            <div className="flex flex-wrap items-center gap-3 rounded-[12px] border border-line bg-surface-soft p-4">
              <span className="font-mono text-[22px] font-semibold tracking-[0.25em]">{visible ? code.code : "••••••"}</span>
              <IconButton icon={visible ? "eyeOff" : "eye"} label={visible ? "Masquer le code" : "Afficher le code"} onClick={() => setVisible((value) => !value)} />
              <IconButton
                icon="copy"
                label="Copier le code"
                onClick={() => {
                  void navigator.clipboard?.writeText(code.code).then(() => toast("Code copié.", "info"));
                }}
              />
              <span className="text-[13px] text-ink-muted">Expire à {formatTime(code.expires_at)} · masqué de l'écran dans 2 min</span>
            </div>
          ) : (
            <p className="text-[13.5px] text-ink-muted">Le code est à usage unique et expire rapidement. Remettez-le en main propre à la patiente.</p>
          )}
          <FormError message={action.error} />
          <Button icon="key" loading={action.busy} onClick={() => void action.run()}>
            {code ? "Générer un nouveau code" : "Générer un code de liaison"}
          </Button>
        </div>
      )}
    </Card>
  );
}

function ConsentModal({ patientId, onClose }: { patientId: string; onClose: () => void }) {
  const toast = useToast();
  const [kind, setKind] = useState<ConsentKind>("care_data");
  const [granted, setGranted] = useState(true);
  const [method, setMethod] = useState<"oral" | "written">("oral");
  const [notes, setNotes] = useState("");
  const action = useAction(() => api.patients.addConsent(patientId, { kind, granted, method, notes }), {
    invalidates: [`consents:${patientId}`],
    onSuccess: () => {
      toast("Consentement enregistré.", "success");
      onClose();
    },
  });
  return (
    <Modal open onClose={onClose} title="Enregistrer un consentement" description="Chaque enregistrement est conservé : un retrait s'ajoute à l'historique.">
      <form
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          void action.run();
        }}
      >
        <FormGrid>
          <SelectField label="Objet" value={kind} onChange={(event) => setKind(event.target.value as ConsentKind)} options={optionsOf(CONSENT_KIND_LABELS)} error={action.fieldErrors.kind} />
          <SelectField
            label="Recueil"
            value={method}
            onChange={(event) => setMethod(event.target.value as "oral" | "written")}
            options={[
              ["oral", CONSENT_METHOD_LABELS.oral],
              ["written", CONSENT_METHOD_LABELS.written],
            ]}
          />
          <SelectField label="Décision" value={granted ? "yes" : "no"} onChange={(event) => setGranted(event.target.value === "yes")} options={[["yes", "Accordé"], ["no", "Refusé / retiré"]]} />
          <TextArea label="Notes" value={notes} onChange={(event) => setNotes(event.target.value)} optional />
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

export function AccessSection({ patient, canWrite }: { patient: Patient; canWrite: boolean }) {
  const consents = useQuery(() => api.patients.consents(patient.id), [patient.id], { tags: [`consents:${patient.id}`] });
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-5">
      {canWrite && <LinkCodeCard patient={patient} />}
      <Card>
        <CardHeader
          title="Consentements"
          icon="shield"
          actions={
            canWrite && (
              <Button size="sm" variant="primary" icon="plus" onClick={() => setAdding(true)}>
                Enregistrer
              </Button>
            )
          }
        />
        {consents.error ? (
          <ErrorState error={consents.error} onRetry={consents.reload} />
        ) : !consents.data ? (
          <Skeleton />
        ) : consents.data.length === 0 ? (
          <EmptyState compact icon="shield" title="Aucun consentement enregistré" />
        ) : (
          <ul className="ui-list">
            {consents.data.map((consent) => (
              <li key={consent.id}>
                <p className="font-semibold">
                  {CONSENT_KIND_LABELS[consent.kind]} <Badge tone={consent.granted ? "success" : "danger"}>{consent.granted ? "Accordé" : "Refusé / retiré"}</Badge>
                </p>
                <p className="text-[12.5px] text-ink-muted">
                  {CONSENT_METHOD_LABELS[consent.method]} · {formatDateTime(consent.recorded_at)}
                  {consent.notes ? ` · ${consent.notes}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {adding && <ConsentModal patientId={patient.id} onClose={() => setAdding(false)} />}
    </div>
  );
}
