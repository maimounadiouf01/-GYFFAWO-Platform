import { useEffect, useState, type FormEvent } from "react";
import { raw, type Page, type User } from "./api";
import { Attachments } from "./modules3";
const fmt = (d: string | null) =>
  d
    ? new Date(d).toLocaleString("fr-FR", {
        dateStyle: "short",
        timeStyle: "short",
      })
    : "—";
export interface Tele {
  id: string;
  patient: string;
  mode: string;
  priority: string;
  status: string;
  reason: string;
  question?: string;
  clinical_summary?: Record<string, unknown>;
  requester_id?: string;
  attachments?: string[];
  specialist?: string | null;
  final_decision?: string;
  submitted_at: string | null;
  requester_structure_name?: string;
  version?: number;
}
interface Msg {
  id: string;
  kind: string;
  body: string;
  author_role: string;
  created_at: string;
}
interface Op {
  id: string;
  opinion: string;
  recommendation: string;
  created_at: string;
}
const st: Record<string, string> = {
  draft: "Brouillon",
  submitted: "Soumise",
  accepted: "Prise en charge",
  info_requested: "Compléments demandés",
  answered: "Avis rendu",
  closed: "Clôturée",
  cancelled: "Annulée",
};
const pr: Record<string, string> = {
  routine: "Normale",
  urgent: "Urgente",
  emergency: "Très urgente",
};
const rec: Record<string, string> = {
  conduct: "Conduite à tenir",
  monitoring: "Surveillance particulière",
  referral: "Référence",
  teleassistance: "Téléassistance",
  other: "Autre",
};
const vals = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<
    string,
    string
  >;
};
const statusTone = (s: string) =>
  s === "answered" || s === "closed"
    ? "success"
    : s === "cancelled"
      ? "muted"
      : s === "info_requested"
        ? "warning"
        : s === "accepted"
          ? "active"
          : "neutral";
const clinicalLabels: Record<string, string> = {
  patient: "Patiente",
  age_years: "Âge",
  record_number: "Numéro de dossier",
  pregnancy: "Grossesse",
  gravidity: "Gestité",
  parity: "Parité",
  due_date: "Date prévue d'accouchement",
  last_menstrual_period: "Dernières règles",
  vital_signs: "Constantes",
  blood_pressure: "Tension artérielle",
  temperature: "Température",
  weight: "Poids",
  height: "Taille",
  pulse: "Pouls",
  oxygen_saturation: "Saturation en oxygène",
  antecedents: "Antécédents",
  medical_profile: "Profil médical",
  exams: "Examens médicaux",
  treatments: "Traitements",
  recent_consultations: "Consultations récentes",
  alerts: "Alertes",
  ai_findings: "Éléments signalés par l'assistance numérique",
  requester_notes: "Notes du professionnel demandeur",
  notes: "Notes cliniques",
};

const isEmptyClinicalValue = (value: unknown): boolean => {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") return value.trim() === "";
  if (Array.isArray(value))
    return value.length === 0 || value.every(isEmptyClinicalValue);
  if (typeof value === "object") {
    return Object.values(value as Record<string, unknown>).every(
      isEmptyClinicalValue,
    );
  }
  return false;
};

const clinicalLabel = (key: string) =>
  clinicalLabels[key] ??
  key.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

function ClinicalValue({ value }: { value: unknown }) {
  if (value === null || value === undefined) return null;

  if (typeof value === "boolean") {
    return <span>{value ? "Oui" : "Non"}</span>;
  }

  if (typeof value === "string" || typeof value === "number") {
    return <span>{String(value)}</span>;
  }

  if (Array.isArray(value)) {
    const items = value.filter((item) => !isEmptyClinicalValue(item));
    if (!items.length) return null;

    return (
      <ul className="clinical-value-list">
        {items.map((item, index) => (
          <li key={index}>
            <ClinicalValue value={item} />
          </li>
        ))}
      </ul>
    );
  }

  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).filter(
      ([key, item]) => key !== "format" && !isEmptyClinicalValue(item),
    );

    if (!entries.length) return null;

    return (
      <dl className="clinical-nested-grid">
        {entries.map(([key, item]) => (
          <div key={key}>
            <dt>{clinicalLabel(key)}</dt>
            <dd>
              <ClinicalValue value={item} />
            </dd>
          </div>
        ))}
      </dl>
    );
  }

  return <span>{String(value)}</span>;
}

function ClinicalSummary({ summary }: { summary?: Record<string, unknown> }) {
  const hiddenKeys = new Set(["format", "generated_at", "reason", "question"]);

  const entries = Object.entries(summary ?? {}).filter(
    ([key, value]) => !hiddenKeys.has(key) && !isEmptyClinicalValue(value),
  );

  if (!entries.length) {
    return (
      <p className="tele-empty">
        Aucun élément clinique renseigné dans le résumé.
      </p>
    );
  }

  return (
    <div className="clinical-summary-grid">
      {entries.map(([key, value]) => (
        <article
          key={key}
          className={`clinical-summary-card clinical-summary-${key}`}
        >
          <h3>{clinicalLabel(key)}</h3>
          <div className="clinical-summary-value">
            <ClinicalValue value={value} />
          </div>
        </article>
      ))}
    </div>
  );
}
function Detail({
  t: t0,
  user,
  back,
  reload,
}: {
  t: Tele;
  user: User;
  back: () => void;
  reload: () => void;
}) {
  const [t, setT] = useState(t0),
    [msgs, setMsgs] = useState<Msg[]>([]),
    [ops, setOps] = useState<Op[]>([]),
    [err, setErr] = useState(""),
    [n, setN] = useState(0),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(false);
  const spec = user.role === "gynecologue",
    full = t.version !== undefined,
    b = `/teleexpertise/requests/${t.id}`;
  useEffect(() => {
    if (n === 0) return;
    setLoading(true);
    raw
      .get<Tele>(`${b}/`)
      .then(setT, (e: Error) => setErr(e.message))
      .finally(() => setLoading(false));
  }, [n, b]);
  useEffect(() => {
    if (!full) return;
    let live = true;
    Promise.all([
      raw.get<Msg[]>(`${b}/messages/`),
      raw.get<Op[]>(`${b}/opinions/`),
    ]).then(
      ([m, o]) => {
        if (live) {
          setMsgs(m);
          setOps(o);
        }
      },
      (e: Error) => {
        if (live) setErr(e.message);
      },
    );
    return () => {
      live = false;
    };
  }, [b, n, full]);
  const run = (p: Promise<unknown>, close = false) => {
    setErr("");
    setBusy(true);
    p.then(
      () => {
        setN((v) => v + 1);
        reload();
        if (close) back();
      },
      (e: Error) => setErr(e.message),
    ).finally(() => setBusy(false));
  };
  const canMessage =
    !["closed", "cancelled"].includes(t.status) && t.status !== "draft";
  return (
    <div className="tele-page space-y-4">
      <button className="tele-back" onClick={back}>
        ← Retour à la liste
      </button>
      <header className="tele-detail-heading">
        <div>
          <div className="tele-eyebrow">DOSSIER DE TÉLÉEXPERTISE</div>
          <h1>{t.reason}</h1>
          <p>
            {t.mode === "teleassistance" ? "Téléassistance" : "Téléexpertise"}{" "}
            <span>·</span> {fmt(t.submitted_at)}
          </p>
        </div>
        <div className="tele-heading-badges">
          <span className={`tele-status tone-${statusTone(t.status)}`}>
            {st[t.status] ?? t.status}
          </span>
          <span className={`tele-priority priority-${t.priority}`}>
            {pr[t.priority] ?? t.priority}
          </span>
        </div>
      </header>
      {loading && (
        <p className="tele-inline-note" role="status">
          Actualisation du dossier…
        </p>
      )}
      {!full && (
        <div className="tele-locked-note">
          <b>Accès au dossier clinique restreint</b>
          <span>
            La demande est visible dans la file commune. Prenez-la en charge
            pour consulter le résumé et les pièces jointes.
          </span>
        </div>
      )}
      {t.question && (
        <section className="tele-panel">
          <div className="tele-panel-title">
            <h2>Question adressée au spécialiste</h2>
          </div>
          <p className="tele-question">{t.question}</p>
        </section>
      )}
      {full && (
        <section className="tele-panel">
          <div className="tele-panel-title">
            <div>
              <span className="tele-eyebrow">ÉLÉMENTS DU DOSSIER</span>
              <h2>Résumé clinique</h2>
            </div>
            {!spec && ["draft", "info_requested"].includes(t.status) && (
              <button
                className="btn btn-secondary"
                disabled={busy}
                onClick={() =>
                  confirm(
                    "Régénérer le résumé à partir du dossier ? Les modifications manuelles seront écrasées. Relisez-le avant l’envoi.",
                  ) && run(raw.post(`${b}/regenerate-summary/`))
                }
              >
                Régénérer depuis le dossier
              </button>
            )}
          </div>
          <ClinicalSummary summary={t.clinical_summary} />
        </section>
      )}
      {full && (
        <section className="tele-panel">
          <Attachments
            reqId={t.id}
            patientId={t.patient}
            ids={t.attachments ?? []}
            editable={
              !spec &&
              ["draft", "info_requested", "accepted"].includes(t.status)
            }
            onDone={() => {
              setN((v) => v + 1);
              reload();
            }}
          />
        </section>
      )}
      {t.final_decision && (
        <section className="tele-final-decision">
          <span className="tele-eyebrow">DÉCISION DE CLÔTURE</span>
          <p>{t.final_decision}</p>
        </section>
      )}
      {err && (
        <p role="alert" className="form-error">
          {err}
        </p>
      )}
      <section className="tele-panel">
        <div className="tele-panel-title">
          <div>
            <span className="tele-eyebrow">ACTIONS DISPONIBLES</span>
            <h2>Suivi de la demande</h2>
          </div>
        </div>
        <div className="tele-actions">
          {spec && t.status === "submitted" && (
            <button
              className="btn btn-primary"
              disabled={busy}
              onClick={() => run(raw.post(`${b}/accept/`))}
            >
              {busy ? "Traitement…" : "Prendre en charge"}
            </button>
          )}
          {!spec && t.status === "draft" && (
            <form
              className="tele-submit-form"
              onSubmit={(e) => {
                const v = vals(e);
                run(
                  raw.post(`${b}/submit/`, {
                    version: t.version,
                    summary_reviewed: v.ok === "on",
                  }),
                );
              }}
            >
              <label>
                <input type="checkbox" name="ok" required /> J’ai relu le résumé
                clinique et confirme son exactitude.
              </label>
              <button className="btn btn-primary" disabled={busy}>
                {busy ? "Envoi…" : "Soumettre la demande"}
              </button>
            </form>
          )}
          {!spec && ["draft", "submitted"].includes(t.status) && (
            <button
              className="btn btn-secondary"
              disabled={busy}
              onClick={() =>
                confirm("Annuler cette demande ?") &&
                run(raw.post(`${b}/cancel/`), true)
              }
            >
              Annuler la demande
            </button>
          )}
          {!spec &&
            ["answered", "accepted", "info_requested"].includes(t.status) && (
              <form
                className="tele-close-form"
                onSubmit={(e) => {
                  const v = vals(e);
                  run(raw.post(`${b}/close/`, { final_decision: v.fd }), true);
                }}
              >
                <label className="form-label">
                  <span>Décision finale *</span>
                  <input
                    className="field"
                    name="fd"
                    placeholder="Précisez la suite retenue"
                    required
                  />
                </label>
                <button className="btn btn-primary" disabled={busy}>
                  Clôturer la demande
                </button>
              </form>
            )}
          {!spec && t.status === "submitted" && (
            <p className="tele-inline-note">
              Votre demande est transmise. Vous pouvez suivre les échanges
              depuis cette page.
            </p>
          )}
          {spec && t.status !== "submitted" && (
            <p className="tele-inline-note">
              Aucune action de prise en charge n’est disponible à cette étape.
            </p>
          )}
        </div>
      </section>
      {full && (
        <div className="tele-communication-grid">
          <section className="tele-panel">
            <div className="tele-panel-title">
              <div>
                <span className="tele-eyebrow">MESSAGERIE SÉCURISÉE</span>
                <h2>Échanges</h2>
              </div>
              <span className="tele-count">{msgs.length}</span>
            </div>
            {!msgs.length ? (
              <p className="tele-empty">Aucun échange pour le moment.</p>
            ) : (
              <ol className="tele-timeline">
                {msgs.map((m) => (
                  <li key={m.id}>
                    <div className="tele-message-meta">
                      <b>{m.author_role}</b>
                      <time>{fmt(m.created_at)}</time>
                    </div>
                    <p>{m.body}</p>
                  </li>
                ))}
              </ol>
            )}
            {canMessage && (
              <form
                className="tele-message-form"
                onSubmit={(e) => {
                  const f = e.currentTarget,
                    v = vals(e);
                  run(
                    raw.post(`${b}/messages/`, { kind: v.kind, body: v.body }),
                  );
                  f.reset();
                }}
              >
                <label className="form-label">
                  <span>Type de message</span>
                  <select className="field" name="kind">
                    {spec ? (
                      <option value="info_request">
                        Demande de compléments
                      </option>
                    ) : (
                      <option value="info_response">Compléments fournis</option>
                    )}
                    <option value="message">Message</option>
                  </select>
                </label>
                <label className="form-label">
                  <span>Votre message *</span>
                  <textarea
                    className="field"
                    name="body"
                    rows={3}
                    placeholder="Rédigez votre message…"
                    required
                  />
                </label>
                <button className="btn btn-primary" disabled={busy}>
                  Envoyer le message
                </button>
              </form>
            )}
          </section>
          <section className="tele-panel">
            <div className="tele-panel-title">
              <div>
                <span className="tele-eyebrow">CONCLUSION MÉDICALE</span>
                <h2>Avis du spécialiste</h2>
              </div>
              <span className="tele-count">{ops.length}</span>
            </div>
            {!ops.length ? (
              <p className="tele-empty">
                L’avis du spécialiste apparaîtra ici après sa transmission.
              </p>
            ) : (
              <ol className="tele-opinions">
                {ops.map((o) => (
                  <li key={o.id}>
                    <div className="tele-message-meta">
                      <b>{rec[o.recommendation] ?? o.recommendation}</b>
                      <time>{fmt(o.created_at)}</time>
                    </div>
                    <p>{o.opinion}</p>
                  </li>
                ))}
              </ol>
            )}
            {spec && t.status === "accepted" && (
              <form
                className="tele-opinion-form"
                onSubmit={(e) => {
                  const v = vals(e);
                  run(
                    raw.post(`${b}/opinions/`, {
                      opinion: v.opinion,
                      recommendation: v.recommendation,
                    }),
                  );
                }}
              >
                <label className="form-label">
                  <span>Avis médical *</span>
                  <textarea
                    className="field"
                    name="opinion"
                    rows={5}
                    placeholder="Rédigez votre avis et les éléments utiles à la prise en charge…"
                    required
                  />
                </label>
                <label className="form-label">
                  <span>Type de recommandation *</span>
                  <select className="field" name="recommendation">
                    {Object.entries(rec).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="tele-inline-note">
                  L’avis transmis sera ajouté au dossier de téléexpertise.
                </p>
                <button className="btn btn-primary" disabled={busy}>
                  {busy ? "Transmission…" : "Transmettre l’avis"}
                </button>
              </form>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
export function GynecologistHome({ user }: { user: User }) {
  const [data, setData] = useState<Page<Tele> | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    setLoading(true);
    raw
      .get<Page<Tele>>("/teleexpertise/requests/?scope=pool")
      .then((result) => {
        if (active) setData(result);
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const requests = data?.results ?? [];
  const counts = requests.reduce(
    (acc, item) => {
      acc[item.status] = (acc[item.status] ?? 0) + 1;
      return acc;
    },
    {} as Record<string, number>,
  );

  const urgent = requests.filter(
    (item) => item.priority === "urgent" || item.priority === "emergency",
  ).length;

  const latest = [...requests]
    .sort(
      (a, b) =>
        new Date(b.submitted_at ?? 0).getTime() -
        new Date(a.submitted_at ?? 0).getTime(),
    )
    .slice(0, 5);

  return (
    <div className="page-stack gyn-home">
      <header className="gyn-welcome">
        <div>
          <span className="gyn-eyebrow">ESPACE DU GYNÉCOLOGUE</span>
          <h1>Bonjour Dr {user.first_name}</h1>
          <p>
            Retrouvez les demandes d'avis spécialisé et suivez leur prise
            en charge depuis votre espace.
          </p>
        </div>
        <div className="gyn-welcome-symbol" aria-hidden="true">
          G
        </div>
      </header>

      <section className="gyn-section">
        <div className="gyn-section-heading">
          <div>
            <span className="gyn-eyebrow">VOTRE ACTIVITÉ</span>
            <h2>Vue d'ensemble</h2>
          </div>
          <a href="#/teleexpertise" className="gyn-text-link">
            Ouvrir la téléexpertise →
          </a>
        </div>

        {error && (
          <div className="state-card state-error" role="alert">
            {error}
            <button
              className="underline"
              onClick={() => window.location.reload()}
            >
              Réessayer
            </button>
          </div>
        )}

        <div className="gyn-stats-grid">
          <article className="gyn-stat-card">
            <span className="gyn-stat-icon">▤</span>
            <span className="gyn-stat-label">Demandes reçues</span>
            <strong>{loading ? "—" : (data?.count ?? 0)}</strong>
            <small>Dans la file commune</small>
          </article>

          <article className="gyn-stat-card gyn-stat-pending">
            <span className="gyn-stat-icon">◷</span>
            <span className="gyn-stat-label">À traiter</span>
            <strong>{loading ? "—" : (counts.submitted ?? 0)}</strong>
            <small>En attente de prise en charge</small>
          </article>

          <article className="gyn-stat-card gyn-stat-progress">
            <span className="gyn-stat-icon">↗</span>
            <span className="gyn-stat-label">En cours</span>
            <strong>{loading ? "—" : (counts.accepted ?? 0)}</strong>
            <small>Demandes prises en charge</small>
          </article>

          <article className="gyn-stat-card gyn-stat-done">
            <span className="gyn-stat-icon">✓</span>
            <span className="gyn-stat-label">Avis rendus</span>
            <strong>{loading ? "—" : (counts.answered ?? 0)}</strong>
            <small>Demandes avec avis transmis</small>
          </article>
        </div>
      </section>

      <section className="gyn-priority-panel">
        <div>
          <span className="gyn-eyebrow">VIGILANCE</span>
          <h2>Demandes prioritaires</h2>
          <p>
            Demandes signalées comme urgentes ou très urgentes dans la file.
          </p>
        </div>
        <div className="gyn-priority-number">
          <strong>{loading ? "—" : urgent}</strong>
          <span>à examiner</span>
        </div>
        <a href="#/teleexpertise" className="gyn-priority-link">
          Consulter les demandes →
        </a>
      </section>

      <section className="gyn-section">
        <div className="gyn-section-heading">
          <div>
            <span className="gyn-eyebrow">ACTIVITÉ RÉCENTE</span>
            <h2>Dernières demandes reçues</h2>
          </div>
          <a href="#/teleexpertise" className="gyn-text-link">
            Voir toutes les demandes →
          </a>
        </div>

        {loading ? (
          <p className="state-card">Chargement des demandes…</p>
        ) : error ? (
          <p className="state-card">Les demandes ne sont pas disponibles.</p>
        ) : latest.length === 0 ? (
          <div className="gyn-empty">
            <span>▤</span>
            <strong>Aucune demande pour le moment</strong>
            <p>
              Les nouvelles demandes adressées à la file commune apparaîtront
              ici.
            </p>
          </div>
        ) : (
          <div className="gyn-recent-list">
            {latest.map((item) => (
              <a
                href="#/teleexpertise"
                className="gyn-recent-item"
                key={item.id}
              >
                <div className="gyn-recent-main">
                  <strong>{item.reason}</strong>
                  <span>
                    {item.requester_structure_name || "Structure non renseignée"}
                  </span>
                  <small>
                    {item.mode === "teleassistance"
                      ? "Téléassistance"
                      : "Téléexpertise"}
                    {" · "}
                    {item.submitted_at
                      ? new Date(item.submitted_at).toLocaleDateString("fr-FR")
                      : "Date non renseignée"}
                  </small>
                </div>
                <div className="gyn-recent-meta">
                  <span className={`tele-status tone-${statusTone(item.status)}`}>
                    {st[item.status] ?? item.status}
                  </span>
                  <span className={`tele-priority priority-${item.priority}`}>
                    {pr[item.priority] ?? item.priority}
                  </span>
                </div>
              </a>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
export function Teleexpertise({ user }: { user: User }) {
  const spec = user.role === "gynecologue",
    [scope, setScope] = useState(spec ? "pool" : ""),
    [n, setN] = useState(0),
    [d, setD] = useState<Page<Tele>>(),
    [err, setErr] = useState(""),
    [sel, setSel] = useState<Tele | null>(null),
    [open, setOpen] = useState(false),
    [pts, setPts] = useState<
      { id: string; first_name: string; last_name: string }[]
    >([]),
    [ferr, setFerr] = useState(""),
    [saving, setSaving] = useState(false);
  useEffect(() => {
    setD(undefined);
    setErr("");
    raw
      .get<Page<Tele>>(`/teleexpertise/requests/?scope=${scope}`)
      .then(setD, (e: Error) => setErr(e.message));
  }, [scope, n]);
  useEffect(() => {
    if (open)
      raw.get<Page<(typeof pts)[number]>>("/patients/").then(
        (r) => setPts(r.results),
        (e: Error) => setFerr(e.message),
      );
  }, [open]);
  const create = (e: FormEvent<HTMLFormElement>) => {
    const v = vals(e);
    setSaving(true);
    setFerr("");
    raw
      .post("/teleexpertise/requests/", {
        id: crypto.randomUUID(),
        patient: v.patient,
        mode: v.mode,
        priority: v.priority,
        reason: v.reason,
        question: v.question,
        clinical_summary: { notes: v.summary },
      })
      .then(
        () => {
          setOpen(false);
          setN((x) => x + 1);
        },
        (x: Error) => setFerr(x.message),
      )
      .finally(() => setSaving(false));
  };
  if (sel)
    return (
      <Detail
        t={sel}
        user={user}
        back={() => setSel(null)}
        reload={() => setN((x) => x + 1)}
      />
    );
  const counts =
    d?.results.reduce(
      (a, t) => {
        a[t.status] = (a[t.status] ?? 0) + 1;
        return a;
      },
      {} as Record<string, number>,
    ) ?? {};
  return (
    <div className="tele-page space-y-5">
      <header className="tele-list-heading">
        <div>
          <span className="tele-eyebrow">ESPACE DE COORDINATION MÉDICALE</span>
          <h1>Téléexpertise</h1>
          <p>
            {spec
              ? "Consultez les demandes et partagez votre avis spécialisé."
              : "Sollicitez un avis spécialisé et suivez la réponse du gynécologue."}
          </p>
        </div>
        {!spec && (
          <button
            className="btn btn-primary"
            onClick={() => {
              setOpen((v) => !v);
              setFerr("");
            }}
          >
            {open ? "Fermer" : "＋ Nouvelle demande"}
          </button>
        )}
      </header>
      {spec && (
        <div
          className="tele-scope-tabs"
          role="tablist"
          aria-label="Filtrer les demandes"
        >
          <button
            role="tab"
            aria-selected={scope === "pool"}
            className={scope === "pool" ? "active" : ""}
            onClick={() => setScope("pool")}
          >
            File commune
          </button>
          <button
            role="tab"
            aria-selected={scope === "mine"}
            className={scope === "mine" ? "active" : ""}
            onClick={() => setScope("mine")}
          >
            Mes demandes
          </button>
        </div>
      )}
      {open && (
        <form className="tele-create-panel" onSubmit={create}>
          <div className="tele-panel-title">
            <div>
              <span className="tele-eyebrow">NOUVEAU DOSSIER</span>
              <h2>Demander un avis spécialisé</h2>
            </div>
          </div>
          <div className="form-grid">
            <label className="form-label">
              <span>Patiente *</span>
              <select className="field" name="patient" required defaultValue="">
                {pts.length === 0 ? (
                  <option value="" disabled>
                    {ferr
                      ? "Chargement impossible"
                      : "Chargement des patientes…"}
                  </option>
                ) : (
                  <option value="" disabled>
                    Choisir une patiente
                  </option>
                )}
                {pts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.last_name} {p.first_name}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-label">
              <span>Mode de demande *</span>
              <select className="field" name="mode">
                <option value="teleexpertise">
                  Téléexpertise — avis différé
                </option>
                <option value="teleassistance">Téléassistance</option>
              </select>
            </label>
            <label className="form-label">
              <span>Priorité *</span>
              <select className="field" name="priority">
                {Object.entries(pr).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-label">
              <span>Motif *</span>
              <input
                className="field"
                name="reason"
                placeholder="Ex. : demande d’avis sur la prise en charge"
                required
                maxLength={250}
              />
            </label>
          </div>
          <label className="form-label">
            <span>Question au spécialiste</span>
            <textarea
              className="field"
              name="question"
              rows={3}
              placeholder="Décrivez la question clinique à éclaircir…"
            />
          </label>
          <label className="form-label">
            <span>Résumé clinique initial</span>
            <textarea
              className="field"
              name="summary"
              rows={4}
              placeholder="Ajoutez les éléments utiles à la compréhension de la demande…"
            />
            <small className="field-help">
              Le résumé devra être relu avant la soumission de la demande.
            </small>
          </label>
          {ferr && (
            <p role="alert" className="form-error">
              {ferr}
            </p>
          )}
          <div className="tele-form-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setOpen(false)}
            >
              Annuler
            </button>
            <button className="btn btn-primary" disabled={saving}>
              {saving ? "Enregistrement…" : "Enregistrer le brouillon"}
            </button>
          </div>
        </form>
      )}
      {d && (
        <div className="tele-summary-strip">
          <div>
            <b>{d.count}</b>
            <span>demande(s)</span>
          </div>
          <div>
            <b>{counts.submitted ?? 0}</b>
            <span>à traiter</span>
          </div>
          <div>
            <b>{counts.accepted ?? 0}</b>
            <span>en cours</span>
          </div>
          <div>
            <b>{counts.answered ?? 0}</b>
            <span>avis rendus</span>
          </div>
        </div>
      )}
      {err ? (
        <div role="alert" className="state-card state-error">
          {err}
          <button className="underline" onClick={() => setN((x) => x + 1)}>
            Réessayer
          </button>
        </div>
      ) : !d ? (
        <p role="status" className="state-card">
          Chargement des demandes…
        </p>
      ) : !d.results.length ? (
        <div className="tele-empty-panel">
          <div className="tele-empty-mark">✉</div>
          <h2>Aucune demande pour le moment</h2>
          <p>
            {spec
              ? "Les demandes qui vous seront adressées apparaîtront dans cette file."
              : "Créez une demande pour solliciter un avis spécialisé."}
          </p>
          {!spec && (
            <button className="btn btn-primary" onClick={() => setOpen(true)}>
              Créer une demande
            </button>
          )}
        </div>
      ) : (
        <div className="tele-request-list">
          {d.results.map((t) => (
            <button
              key={t.id}
              className="tele-request-card"
              onClick={() => setSel(t)}
            >
              <span className="tele-request-main">
                <span className="tele-request-kicker">
                  {t.mode === "teleassistance"
                    ? "TÉLÉASSISTANCE"
                    : "TÉLÉEXPERTISE"}{" "}
                  · {fmt(t.submitted_at)}
                </span>
                <b>{t.reason}</b>
                <span className="tele-request-sub">
                  {t.requester_structure_name ?? "Structure demandeuse"}
                  {t.specialist ? ` · ${t.specialist}` : ""}
                </span>
              </span>
              <span className="tele-request-meta">
                <span className={`tele-status tone-${statusTone(t.status)}`}>
                  {st[t.status] ?? t.status}
                </span>
                <span className={`tele-priority priority-${t.priority}`}>
                  {pr[t.priority] ?? t.priority}
                </span>
                <span className="tele-open-link">Ouvrir →</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Profile({
  user,
  onUser,
  onLogout,
}: {
  user: User;
  onUser: (u: User) => void;
  onLogout: () => void;
}) {
  const [m, setM] = useState(""),
    [e1, setE1] = useState(""),
    [m2, setM2] = useState(""),
    [e2, setE2] = useState("");
  const [saving, setSaving] = useState(false),
    [changing, setChanging] = useState(false);
  const roleLabels: Record<User["role"], string> = {
    patiente: "Patiente",
    sage_femme: "Sage-femme",
    infirmier: "Infirmier·ère",
    gynecologue: "Gynécologue",
    admin: "Administrateur",
    super_admin: "Super-administrateur",
  };
  const initials =
    `${user.first_name?.[0] ?? ""}${user.last_name?.[0] ?? ""}`.toUpperCase();
  return (
    <div className="page-stack profile-page">
      <div className="page-heading">
        <div>
          <h1 className="page-title">Mon profil</h1>
          <p className="page-description">
            Gérez vos coordonnées et la sécurité de votre compte.
          </p>
        </div>
      </div>
      <section className="profile-account-card">
        <div className="profile-account-avatar">{initials || "GY"}</div>
        <div className="profile-account-main">
          <span className="profile-account-label">COMPTE GYFFAWO</span>
          <h2>
            {user.first_name} {user.last_name}
          </h2>
          <p>{user.email}</p>
        </div>
        <span className="profile-role-chip">{roleLabels[user.role]}</span>
      </section>
      <section className="content-card profile-form-card">
        <div className="profile-form-heading">
          <div>
            <h2>Informations personnelles</h2>
            <p>
              Ces informations permettent de vous identifier et de vous
              contacter.
            </p>
          </div>
        </div>
        <form
          className="form-card"
          onSubmit={(e) => {
            e.preventDefault();
            const v = vals(e);
            setM("");
            setE1("");
            setSaving(true);
            raw
              .patch<User>("/auth/me/", {
                first_name: v.first_name,
                last_name: v.last_name,
                phone: v.phone,
              })
              .then(
                (u) => {
                  onUser(u);
                  setM("Vos informations ont été enregistrées.");
                },
                (x: Error) => setE1(x.message),
              )
              .finally(() => setSaving(false));
          }}
        >
          <div className="form-grid">
            <label className="form-label">
              <span>Prénom *</span>
              <input
                className="field"
                name="first_name"
                defaultValue={user.first_name}
                autoComplete="given-name"
                required
              />
            </label>
            <label className="form-label">
              <span>Nom *</span>
              <input
                className="field"
                name="last_name"
                defaultValue={user.last_name}
                autoComplete="family-name"
                required
              />
            </label>
            <label className="form-label">
              <span>Téléphone</span>
              <input
                className="field"
                name="phone"
                defaultValue={user.phone}
                autoComplete="tel"
              />
            </label>
            <label className="form-label">
              <span>Adresse e-mail</span>
              <input
                className="field"
                value={user.email}
                readOnly
                aria-readonly="true"
              />
              <small className="field-help">
                L'adresse e-mail du compte ne peut pas être modifiée ici.
              </small>
            </label>
            {user.structure_name && (
              <label className="form-label">
                <span>Structure de rattachement</span>
                <input
                  className="field"
                  value={user.structure_name}
                  readOnly
                  aria-readonly="true"
                />
              </label>
            )}
          </div>
          {e1 && (
            <p role="alert" className="form-error">
              {e1}
            </p>
          )}
          {m && (
            <p role="status" className="form-success">
              {m}
            </p>
          )}
          <div className="form-actions">
            <button className="btn btn-primary" disabled={saving}>
              {saving ? "Enregistrement…" : "Enregistrer les modifications"}
            </button>
          </div>
        </form>
      </section>
      <section className="content-card profile-form-card">
        <div className="profile-form-heading">
          <div>
            <h2>Sécurité du compte</h2>
            <p>Choisissez un mot de passe robuste et personnel.</p>
          </div>
        </div>
        <form
          className="form-card"
          onSubmit={(e) => {
            e.preventDefault();
            const f = e.currentTarget,
              v = vals(e);
            setM2("");
            setE2("");
            setChanging(true);
            raw
              .post("/auth/password/change/", {
                current_password: v.cur,
                new_password: v.next,
              })
              .then(
                () => {
                  f.reset();
                  setM2("Mot de passe modifié. Vous allez être déconnecté.");
                  window.setTimeout(onLogout, 1200);
                },
                (x: Error) => setE2(x.message),
              )
              .finally(() => setChanging(false));
          }}
        >
          <div className="form-grid">
            <label className="form-label">
              <span>Mot de passe actuel *</span>
              <input
                className="field"
                type="password"
                name="cur"
                autoComplete="current-password"
                required
              />
            </label>
            <label className="form-label">
              <span>Nouveau mot de passe *</span>
              <input
                className="field"
                type="password"
                name="next"
                autoComplete="new-password"
                minLength={10}
                required
              />
              <small className="field-help">
                Utilisez au moins 10 caractères.
              </small>
            </label>
          </div>
          {e2 && (
            <p role="alert" className="form-error">
              {e2}
            </p>
          )}
          {m2 && (
            <p role="status" className="form-success">
              {m2}
            </p>
          )}
          <div className="form-actions">
            <button className="btn btn-secondary" disabled={changing}>
              {changing ? "Mise à jour…" : "Modifier le mot de passe"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
