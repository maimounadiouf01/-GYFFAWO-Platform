import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  api,
  type Page,
  type Prescription,
  type Referral,
  type MedicalAlert,
} from "./api";

function useList<T>(load: () => Promise<Page<T>>) {
  const [state, setState] = useState<{ items?: T[]; error?: string }>({});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setState({});
    load().then(
      (page) => active && setState({ items: page.results }),
      (error: Error) => active && setState({ error: error.message }),
    );
    return () => {
      active = false;
    };
  }, [attempt]);

  return { ...state, reload: () => setAttempt((value) => value + 1) };
}

function Section({
  title,
  open,
  onToggle,
  form,
  error,
  onRetry,
  empty,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  form: ReactNode;
  error?: string;
  onRetry: () => void;
  empty: boolean | undefined;
  children: ReactNode;
}) {
  return (
    <section className="medical-section medical-data-section">
      <div className="medical-section-toolbar">
        <h2 className="medical-section-title">{title}</h2>
        <button
          type="button"
          className="btn btn-secondary medical-section-action"
          onClick={onToggle}
          aria-expanded={open}
        >
          <span aria-hidden="true">{open ? "−" : "+"}</span>
          {open ? "Fermer" : "Ajouter"}
        </button>
      </div>

      {open && <div className="medical-form-region">{form}</div>}

      {error ? (
        <div role="alert" className="medical-feedback-error">
          <span>{error}</span>
          <button type="button" className="text-link" onClick={onRetry}>
            Réessayer
          </button>
        </div>
      ) : empty === undefined ? (
        <p className="medical-loading" role="status">
          Chargement…
        </p>
      ) : empty ? (
        <div className="medical-empty-state">
          <div className="medical-empty-icon" aria-hidden="true">＋</div>
          <div>
            <strong>Aucun élément enregistré</strong>
            <p>Les informations ajoutées apparaîtront ici.</p>
          </div>
        </div>
      ) : (
        <div className="medical-list">{children}</div>
      )}
    </section>
  );
}

function useForm(
  run: (values: Record<string, string>) => Promise<unknown>,
  onDone: () => void,
) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  return {
    busy,
    error,
    submit: async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const form = event.currentTarget;
      setBusy(true);
      setError("");
      try {
        await run(Object.fromEntries(new FormData(form)) as Record<string, string>);
        form.reset();
        onDone();
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "L’enregistrement a échoué.");
      } finally {
        setBusy(false);
      }
    },
  };
}

function Field({
  label,
  name,
  type = "text",
  required = false,
}: {
  label: string;
  name: string;
  type?: string;
  required?: boolean;
}) {
  return (
    <label className="form-label">
      <span>
        {label}
        {required && <span className="required-mark"> *</span>}
      </span>
      <input className="field" name={name} type={type} required={required} />
    </label>
  );
}

const formatDate = (value: string | null) =>
  value ? new Date(value).toLocaleDateString("fr-FR") : "—";

function FormError({ children }: { children: ReactNode }) {
  return <p role="alert" className="form-error">{children}</p>;
}

export function PrescriptionsSection({ patientId }: { patientId: string }) {
  const list = useList<Prescription>(() => api.prescriptions(patientId));
  const [open, setOpen] = useState(false);
  const [actionError, setActionError] = useState("");
  const [busyId, setBusyId] = useState("");

  const form = useForm(
    (values) =>
      api.createPrescription({
        id: crypto.randomUUID(),
        patient: patientId,
        consultation: null,
        medication: values.medication,
        dosage: values.dosage,
        frequency: values.frequency,
        duration: values.duration,
        instructions: values.instructions,
      }),
    () => {
      setOpen(false);
      list.reload();
    },
  );

  async function update(
    prescription: Prescription,
    changes: Parameters<typeof api.updatePrescription>[1],
    confirmMessage?: string,
  ) {
    if (confirmMessage && !window.confirm(confirmMessage)) return;
    setBusyId(prescription.id);
    setActionError("");
    try {
      await api.updatePrescription(prescription, changes);
      list.reload();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Action impossible.");
    } finally {
      setBusyId("");
    }
  }

  return (
    <Section
      title="08. Prescriptions"
      open={open}
      onToggle={() => setOpen((value) => !value)}
      error={list.error}
      onRetry={list.reload}
      empty={list.items ? list.items.length === 0 : undefined}
      form={
        <form className="form-card" onSubmit={form.submit}>
          <div className="form-grid">
            <Field label="Médicament" name="medication" required />
            <Field label="Posologie" name="dosage" />
            <Field label="Fréquence" name="frequency" />
            <Field label="Durée" name="duration" />
          </div>
          <label className="form-label">
            <span>Instructions complémentaires</span>
            <textarea className="field" name="instructions" rows={3} />
          </label>
          {form.error && <FormError>{form.error}</FormError>}
          <div className="form-actions">
            <button className="btn btn-primary" disabled={form.busy}>
              {form.busy ? "Enregistrement…" : "Enregistrer la prescription"}
            </button>
          </div>
        </form>
      }
    >
      {actionError && <FormError>{actionError}</FormError>}
      {list.items?.map((prescription) => (
        <article className="medical-list-item" key={prescription.id}>
          <div className="medical-item-heading">
            <strong>{prescription.medication}</strong>
            <span className={`medical-status ${prescription.stopped_at ? "is-muted" : "is-active"}`}>
              {prescription.stopped_at ? `Arrêtée le ${formatDate(prescription.stopped_at)}` : "En cours"}
            </span>
          </div>
          <p className="medical-item-summary">
            {[prescription.dosage, prescription.frequency, prescription.duration]
              .filter(Boolean)
              .join(" · ") || "Posologie non renseignée"}
          </p>
          {prescription.instructions && <p>{prescription.instructions}</p>}
          <div className="medical-item-footer">
            <span className="medical-item-meta">
              {prescription.shared_with_patient ? "Visible dans l’espace patiente" : "Non partagée avec la patiente"}
            </span>
            {!prescription.stopped_at && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busyId === prescription.id}
                  onClick={() => update(prescription, { shared_with_patient: !prescription.shared_with_patient })}
                >
                  {prescription.shared_with_patient ? "Retirer du portail" : "Partager avec la patiente"}
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={busyId === prescription.id}
                  onClick={() => update(
                    prescription,
                    { stopped_at: new Date().toISOString().slice(0, 10) },
                    "Confirmer l’arrêt de cette prescription ?",
                  )}
                >
                  Arrêter
                </button>
              </div>
            )}
          </div>
        </article>
      ))}
    </Section>
  );
}

const referralStates: Record<Referral["state"], string> = {
  decided: "Décidée",
  sent: "Envoyée",
  received: "Reçue",
  completed: "Terminée",
  cancelled: "Annulée",
};

const referralDecisions: Record<string, string> = {
  local_care: "Prise en charge locale",
  enhanced_monitoring: "Surveillance renforcée",
  scheduled_review: "Nouvel avis programmé",
  referral: "Orientation vers un niveau supérieur",
  emergency_referral: "Référence en urgence",
};

const referralActions: Record<Referral["state"], ["send" | "receive" | "complete" | "cancel", string][]> = {
  decided: [["send", "Envoyer"], ["complete", "Terminer"], ["cancel", "Annuler"]],
  sent: [["receive", "Marquer comme reçue"], ["cancel", "Annuler"]],
  received: [["complete", "Terminer"]],
  completed: [],
  cancelled: [],
};

export function ReferralsSection({ patientId }: { patientId: string }) {
  const list = useList<Referral>(() => api.referrals(patientId));
  const [open, setOpen] = useState(false);
  const [actionError, setActionError] = useState("");
  const [busyId, setBusyId] = useState("");

  const form = useForm(
    (values) =>
      api.createReferral({
        id: crypto.randomUUID(),
        patient: patientId,
        consultation: null,
        decision: values.decision,
        reason: values.reason,
        notes: values.notes,
        destination_label: values.destination_label,
        to_structure: null,
      }),
    () => {
      setOpen(false);
      list.reload();
    },
  );

  async function transition(referral: Referral, action: "send" | "receive" | "complete" | "cancel") {
    if (action === "cancel" && !window.confirm("Confirmer l’annulation de cette référence ?")) return;
    setBusyId(referral.id);
    setActionError("");
    try {
      await api.referralAction(referral, action);
      list.reload();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "La mise à jour a échoué.");
    } finally {
      setBusyId("");
    }
  }

  return (
    <Section
      title="09. Références et orientations"
      open={open}
      onToggle={() => setOpen((value) => !value)}
      error={list.error}
      onRetry={list.reload}
      empty={list.items ? list.items.length === 0 : undefined}
      form={
        <form className="form-card" onSubmit={form.submit}>
          <div className="form-grid">
            <label className="form-label">
              <span>Décision <span className="required-mark">*</span></span>
              <select className="field" name="decision" required>
                {Object.entries(referralDecisions).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <Field label="Destination" name="destination_label" />
          </div>
          <label className="form-label">
            <span>Motif <span className="required-mark">*</span></span>
            <textarea className="field" name="reason" rows={3} required />
          </label>
          <label className="form-label">
            <span>Notes complémentaires</span>
            <textarea className="field" name="notes" rows={2} />
          </label>
          {form.error && <FormError>{form.error}</FormError>}
          <div className="form-actions">
            <button className="btn btn-primary" disabled={form.busy}>
              {form.busy ? "Enregistrement…" : "Enregistrer la référence"}
            </button>
          </div>
        </form>
      }
    >
      {actionError && <FormError>{actionError}</FormError>}
      {list.items?.map((referral) => (
        <article className="medical-list-item" key={referral.id}>
          <div className="medical-item-heading">
            <strong>{referralDecisions[referral.decision] ?? referral.decision}</strong>
            <span className={`medical-status is-${referral.state}`}>{referralStates[referral.state]}</span>
          </div>
          <p className="medical-item-summary">{referral.reason}</p>
          {referral.notes && <p>{referral.notes}</p>}
          <p className="medical-item-meta">
            {referral.destination_label && `Destination : ${referral.destination_label} · `}
            Envoi : {formatDate(referral.sent_at)} · Réception : {formatDate(referral.received_at)} · Clôture : {formatDate(referral.completed_at)}
          </p>
          {referralActions[referral.state].length > 0 && (
            <div className="medical-item-actions">
              {referralActions[referral.state].map(([action, label]) => (
                <button
                  type="button"
                  key={action}
                  className={action === "cancel" ? "btn btn-danger" : "btn btn-secondary"}
                  disabled={busyId === referral.id}
                  onClick={() => transition(referral, action)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </article>
      ))}
    </Section>
  );
}

const alertSeverity: Record<MedicalAlert["severity"], string> = {
  info: "Information",
  warning: "Attention",
  critical: "Critique",
};

const alertStates: Record<MedicalAlert["state"], string> = {
  open: "À traiter",
  acknowledged: "Prise en compte",
  resolved: "Résolue",
};

export function AlertsSection({ patientId }: { patientId: string }) {
  const list = useList<MedicalAlert>(() => api.alerts(patientId));
  const [open, setOpen] = useState(false);
  const [actionError, setActionError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [resolvingId, setResolvingId] = useState("");
  const [resolutionNote, setResolutionNote] = useState("");

  const form = useForm(
    (values) =>
      api.createAlert({
        id: crypto.randomUUID(),
        patient: patientId,
        consultation: null,
        severity: values.severity,
        title: values.title,
        description: values.description,
      }),
    () => {
      setOpen(false);
      list.reload();
    },
  );

  async function acknowledge(alert: MedicalAlert) {
    setBusyId(alert.id);
    setActionError("");
    try {
      await api.acknowledgeAlert(alert);
      list.reload();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "La mise à jour a échoué.");
    } finally {
      setBusyId("");
    }
  }

  async function resolve(alert: MedicalAlert) {
    if (!resolutionNote.trim()) {
      setActionError("Ajoutez une note avant de clôturer cette alerte.");
      return;
    }
    setBusyId(alert.id);
    setActionError("");
    try {
      await api.resolveAlert(alert, resolutionNote.trim());
      setResolvingId("");
      setResolutionNote("");
      list.reload();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "La résolution a échoué.");
    } finally {
      setBusyId("");
    }
  }

  return (
    <Section
      title="10. Alertes et suivi"
      open={open}
      onToggle={() => setOpen((value) => !value)}
      error={list.error}
      onRetry={list.reload}
      empty={list.items ? list.items.length === 0 : undefined}
      form={
        <form className="form-card" onSubmit={form.submit}>
          <div className="form-grid">
            <label className="form-label">
              <span>Niveau <span className="required-mark">*</span></span>
              <select className="field" name="severity" required>
                {Object.entries(alertSeverity).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <Field label="Titre" name="title" required />
          </div>
          <label className="form-label">
            <span>Description</span>
            <textarea className="field" name="description" rows={3} />
          </label>
          {form.error && <FormError>{form.error}</FormError>}
          <div className="form-actions">
            <button className="btn btn-primary" disabled={form.busy}>
              {form.busy ? "Enregistrement…" : "Créer l’alerte"}
            </button>
          </div>
        </form>
      }
    >
      {actionError && <FormError>{actionError}</FormError>}
      {list.items?.map((alert) => (
        <article className={`medical-list-item medical-alert-item is-${alert.severity}`} key={alert.id}>
          <div className="medical-item-heading">
            <strong>{alert.title}</strong>
            <span className={`medical-status is-${alert.severity}`}>{alertSeverity[alert.severity]}</span>
          </div>
          <p className="medical-item-meta">{alertStates[alert.state]}</p>
          {alert.description && <p className="medical-item-summary">{alert.description}</p>}
          {alert.resolution_note && <p className="medical-item-resolution">Clôture : {alert.resolution_note}</p>}
          {alert.state !== "resolved" && (
            <div className="medical-item-actions">
              {alert.state === "open" && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busyId === alert.id}
                  onClick={() => acknowledge(alert)}
                >
                  Prendre en compte
                </button>
              )}
              {resolvingId === alert.id ? (
                <div className="medical-inline-confirm">
                  <label className="form-label">
                    <span>Note de résolution <span className="required-mark">*</span></span>
                    <textarea
                      className="field"
                      rows={2}
                      value={resolutionNote}
                      onChange={(event) => setResolutionNote(event.target.value)}
                    />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busyId === alert.id || !resolutionNote.trim()}
                      onClick={() => resolve(alert)}
                    >
                      {busyId === alert.id ? "Enregistrement…" : "Confirmer la clôture"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={busyId === alert.id}
                      onClick={() => { setResolvingId(""); setResolutionNote(""); }}
                    >
                      Annuler
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busyId === alert.id}
                  onClick={() => { setResolvingId(alert.id); setResolutionNote(""); }}
                >
                  Clôturer l’alerte
                </button>
              )}
            </div>
          )}
        </article>
      ))}
    </Section>
  );
}
