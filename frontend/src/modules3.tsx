import { useEffect, useMemo, useState, type FormEvent } from "react";
import { raw, type Page, type User } from "./api";
import { Appointments } from "./modules";
const vals = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<
    string,
    string
  >;
};
const dt = (d: string) =>
  new Date(d).toLocaleString("fr-FR", {
    dateStyle: "short",
    timeStyle: "short",
  });
// 1. Inscription patiente : POST /auth/register/ (email, password, first_name, last_name, phone facultatif)
export function Register({ back }: { back: () => void }) {
  const [err, setErr] = useState(""),
    [ok, setOk] = useState(false),
    [busy, setBusy] = useState(false);
  if (ok)
    return (
      <main className="register-layout">
        <section className="login-brand register-brand">
          <div className="login-brand-top">
            <div className="brand-mark">G</div>
            <span>
              GYFFAWO <i>•</i> ESPACE PATIENTE
            </span>
          </div>
          <div className="login-editorial">
            <p className="eyebrow">VOTRE SUIVI, À PORTÉE DE MAIN</p>
            <h1>
              Votre santé,
              <br />
              <em>en toute confiance.</em>
            </h1>
            <p className="login-lead">
              Un espace personnel pour retrouver les informations et échanges
              qui vous sont partagés par votre structure de santé.
            </p>
          </div>
          <div className="login-brand-footer">
            <span className="login-footer-dot" /> Un espace personnel et
            sécurisé <span>© GYFFAWO</span>
          </div>
          <div className="login-decoration login-decoration-one" />
          <div className="login-decoration login-decoration-two" />
        </section>
        <section className="login-panel register-panel">
          <div className="register-success">
            <span className="register-success-icon">✓</span>
            <p className="eyebrow">INSCRIPTION TERMINÉE</p>
            <h1>Votre compte est créé.</h1>
            <p>
              Vous pouvez maintenant vous connecter. Pour accéder à votre
              dossier, demandez à votre structure de santé un code de liaison.
            </p>
            <button className="btn btn-primary login-submit" onClick={back}>
              Retour à la connexion <span>→</span>
            </button>
          </div>
        </section>
      </main>
    );
  return (
    <main className="register-layout">
      <section className="login-brand register-brand">
        <div className="login-brand-top">
          <div className="brand-mark">G</div>
          <span>
            GYFFAWO <i>•</i> ESPACE PATIENTE
          </span>
        </div>
        <div className="login-editorial">
          <p className="eyebrow">GYFFAWO · ESPACE PATIENTE</p>
          <h1>
            Votre espace,
            <br />
            <em>en toute simplicité.</em>
          </h1>
          <p className="login-lead">
            Créez votre compte pour accéder à votre suivi de santé.
          </p>
        </div>
        <div className="login-brand-footer">
          <span className="login-footer-dot" /> Un espace personnel et sécurisé{" "}
          <span>© GYFFAWO</span>
        </div>
        <div className="login-decoration login-decoration-one" />
        <div className="login-decoration login-decoration-two" />
      </section>
      <section className="login-panel register-panel">
        <div className="register-card">
          <button className="register-back" type="button" onClick={back}>
            ← Connexion
          </button>
          <div className="login-heading">
            <p className="eyebrow">ESPACE PATIENTE</p>
            <h2>Créer mon compte</h2>
          </div>
          <form
            className="register-form"
            onSubmit={(e) => {
              const v = vals(e);
              setBusy(true);
              setErr("");
              raw
                .post("/auth/register/", {
                  email: v.email,
                  password: v.password,
                  first_name: v.first_name,
                  last_name: v.last_name,
                  ...(v.phone ? { phone: v.phone } : {}),
                })
                .then(
                  () => setOk(true),
                  (x: Error) => setErr(x.message),
                )
                .finally(() => setBusy(false));
            }}
          >
            <div className="register-name-row">
              <label className="form-label">
                <span>
                  Prénom <i>*</i>
                </span>
                <input
                  className="field"
                  name="first_name"
                  required
                  maxLength={100}
                  autoComplete="given-name"
                  placeholder="Votre prénom"
                />
              </label>
              <label className="form-label">
                <span>
                  Nom <i>*</i>
                </span>
                <input
                  className="field"
                  name="last_name"
                  required
                  maxLength={100}
                  autoComplete="family-name"
                  placeholder="Votre nom"
                />
              </label>
            </div>
            <label className="form-label">
              <span>
                Adresse e-mail <i>*</i>
              </span>
              <input
                className="field"
                type="email"
                name="email"
                required
                autoComplete="email"
                placeholder="exemple@email.com"
              />
            </label>
            <label className="form-label">
              <span>
                Téléphone <small>Facultatif</small>
              </span>
              <input
                className="field"
                type="tel"
                name="phone"
                maxLength={30}
                autoComplete="tel"
                placeholder="Votre numéro de téléphone"
              />
            </label>
            <label className="form-label">
              <span>
                Mot de passe <i>*</i>
              </span>
              <input
                className="field"
                type="password"
                name="password"
                required
                autoComplete="new-password"
                placeholder="Choisissez un mot de passe"
              />
            </label>
            {err && (
              <p role="alert" className="form-error">
                {err}
              </p>
            )}
            <button className="btn btn-primary login-submit" disabled={busy}>
              {busy ? "Création du compte…" : "Créer mon compte"} <span>→</span>
            </button>
          </form>
          <p className="register-legal">
            Un code de liaison fourni par votre structure sera nécessaire pour
            accéder à votre dossier.
          </p>
        </div>
      </section>
    </main>
  );
}

// 2. Code de liaison : POST /patients/{id}/link-code/ — le code n'est conservé qu'en mémoire, masqué par défaut
export function LinkCode({ patientId }: { patientId: string }) {
  const [c, setC] = useState<{
    code: string;
    expires_at: string;
  } | null>(null);
  const [show, setShow] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!c) return;
    const t = setTimeout(() => {
      setC(null);
      setShow(false);
      setMsg("");
    }, 120000);
    return () => clearTimeout(t);
  }, [c]);

  const gen = () => {
    if (
      !confirm(
        "Générer un code à usage unique pour relier le compte de la patiente ? Un nouveau code peut remplacer le précédent.",
      )
    )
      return;

    setBusy(true);
    setErr("");
    setMsg("");

    raw
      .post<{ code: string; expires_at: string }>(
        `/patients/${patientId}/link-code/`,
      )
      .then(
        (r) => {
          setC(r);
          setShow(false);
        },
        (e: Error) => setErr(e.message),
      )
      .finally(() => setBusy(false));
  };

  const copyCode = () => {
    if (!c) return;

    navigator.clipboard
      .writeText(c.code)
      .then(
        () => setMsg("Code copié dans le presse-papiers."),
        () => setMsg("Copie impossible. Affichez le code pour le recopier."),
      );
  };

  return (
    <section className="patient-portal-access">
      <div className="patient-portal-heading">
        <div className="patient-portal-symbol" aria-hidden="true">
          <span>↗</span>
        </div>
        <div>
          <span className="patient-ui-eyebrow">PORTAIL PATIENTE</span>
          <h2>Accès de la patiente au portail</h2>
          <p>
            Donnez à la patiente un accès personnel à son espace de suivi
            GYFFAWO.
          </p>
        </div>
      </div>

      <div className="patient-portal-action">
        <div className="patient-portal-explanation">
          <strong>Un accès personnel et sécurisé</strong>
          <p>
            Générez un code à usage unique et remettez-le directement à la
            patiente pour relier son compte.
          </p>
        </div>

        <button
          type="button"
          className="patient-portal-generate"
          onClick={gen}
          disabled={busy}
        >
          <span aria-hidden="true">⌘</span>
          {busy ? "Génération en cours…" : "Générer un code de liaison"}
        </button>
      </div>

      {err && (
        <p role="alert" className="form-error">
          {err}
        </p>
      )}

      {c && (
        <div className="patient-link-code">
          <div className="patient-link-code-heading">
            <strong>Code de liaison généré</strong>
            <span>À remettre à la patiente</span>
          </div>

          <p className="patient-link-code-value" aria-live="polite">
            {show ? c.code : "•".repeat(c.code.length)}
          </p>

          <p className="patient-link-code-expiry">
            Valable jusqu'au {dt(c.expires_at)} · Le code disparaît de cet
            écran après 2 minutes.
          </p>

          <div className="patient-link-code-actions">
            <button
              type="button"
              className="btn"
              onClick={() => setShow(!show)}
            >
              {show ? "Masquer le code" : "Afficher le code"}
            </button>

            <button
              type="button"
              className="btn btn-primary"
              onClick={copyCode}
            >
              Copier le code
            </button>

            <button
              type="button"
              className="btn"
              onClick={() => {
                setC(null);
                setShow(false);
                setMsg("");
              }}
            >
              Effacer
            </button>
          </div>

          {msg && <p role="status" className="patient-link-code-message">{msg}</p>}
        </div>
      )}
    </section>
  );
}
// 3. Chronologie patiente : GET /portal/timeline/

interface Ev {
  type: string;
  id: string;
  occurred_at: string;
  title: string;
}

const evl: Record<string, { label: string; icon: string; color: string }> = {
  consultation: { label: "Consultation", icon: "✚", color: "consultation" },
  instruction: { label: "Recommandation", icon: "✓", color: "instruction" },
  prescription: { label: "Prescription", icon: "Rx", color: "prescription" },
  document: { label: "Document", icon: "▤", color: "document" },
  appointment: { label: "Rendez-vous", icon: "◷", color: "appointment" },
  self_report: { label: "Mon message", icon: "✉", color: "message" },
};

function formatTimelineDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return { date: value, time: "" };
  }

  return {
    date: new Intl.DateTimeFormat("fr-FR", {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(date),
    time: new Intl.DateTimeFormat("fr-FR", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(date),
  };
}

export function Timeline() {
  const [ev, setEv] = useState<Ev[]>();
  const [err, setErr] = useState("");

  useEffect(() => {
    raw.get<Ev[] | { results?: Ev[]; events?: Ev[] }>("/portal/timeline/").then(
      (r) => {
        const items = Array.isArray(r) ? r : (r.results ?? r.events ?? []);
        setEv(
          [...items].sort(
            (a, b) =>
              new Date(b.occurred_at).getTime() -
              new Date(a.occurred_at).getTime(),
          ),
        );
      },
      (e: Error) => setErr(e.message),
    );
  }, []);

  return (
    <section className="portal-timeline">
      <div className="portal-timeline-heading">
        <div>
          <span className="portal-eyebrow">HISTORIQUE DU DOSSIER</span>
          <h2>Ma chronologie</h2>
          <p>Les événements et informations partagés par votre équipe de santé.</p>
        </div>
        {ev && ev.length > 0 && (
          <span className="portal-timeline-count">
            {ev.length} événement{ev.length > 1 ? "s" : ""}
          </span>
        )}
      </div>

      {err ? (
        <div role="alert" className="portal-timeline-error">
          <strong>Impossible de charger votre chronologie.</strong>
          <p>{err}</p>
        </div>
      ) : !ev ? (
        <div role="status" className="portal-timeline-empty">
          <span className="portal-timeline-loader" />
          <span>Chargement de votre historique…</span>
        </div>
      ) : !ev.length ? (
        <div className="portal-timeline-empty">
          <span className="portal-timeline-empty-icon">◷</span>
          <strong>Votre parcours commence ici</strong>
          <p>
            Les consultations, rendez-vous et documents partagés
            apparaîtront dans cet espace.
          </p>
        </div>
      ) : (
        <ol className="portal-timeline-list">
          {ev.map((e) => {
            const config = evl[e.type] ?? {
              label: e.type,
              icon: "•",
              color: "default",
            };
            const formatted = formatTimelineDate(e.occurred_at);

            return (
              <li key={e.type + e.id} className="portal-timeline-item">
                <span
                  className={`portal-timeline-icon ${config.color}`}
                  aria-hidden="true"
                >
                  {config.icon}
                </span>

                <div className="portal-timeline-content">
                  <div className="portal-timeline-meta">
                    <strong>{config.label}</strong>
                    <time dateTime={e.occurred_at}>
                      {formatted.date}
                      {formatted.time && ` · ${formatted.time}`}
                    </time>
                  </div>
                  <p>{e.title}</p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

// 5. Pièces jointes de téléexpertise : POST /teleexpertise/requests/{id}/attachments/ {document}
interface Doc {
  id: string;
  title: string;
}
export function Attachments({
  reqId,
  patientId,
  ids,
  editable,
  onDone,
}: {
  reqId: string;
  patientId: string;
  ids: string[];
  editable: boolean;
  onDone: () => void;
}) {
  const [docs, setDocs] = useState<Doc[]>([]),
    [err, setErr] = useState(""),
    [loading, setLoading] = useState(true),
    [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    setLoading(true);
    raw
      .get<Page<Doc>>(`/documents/?patient=${patientId}`)
      .then(
        (r) => {
          if (live) setDocs(r.results);
        },
        (e: Error) => {
          if (live) setErr(e.message);
        },
      )
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [patientId]);
  const free = docs.filter((d) => !ids.includes(d.id));
  return (
    <div className="tele-attachments">
      <div className="tele-panel-title">
        <div>
          <span className="tele-eyebrow">DOCUMENTS DU DOSSIER</span>
          <h2>Pièces jointes</h2>
        </div>
        <span className="tele-count">{ids.length}</span>
      </div>
      {loading ? (
        <p className="tele-empty">Chargement des documents…</p>
      ) : ids.length ? (
        <ul className="tele-document-list">
          {ids.map((i) => {
            const d = docs.find((x) => x.id === i);
            return (
              <li key={i}>
                <span className="tele-document-icon">PDF</span>
                <span>
                  <b>{d?.title ?? "Document associé"}</b>
                  <small>
                    {d
                      ? "Document du dossier patiente"
                      : "Référence du document : " + i.slice(0, 8)}
                  </small>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="tele-empty">
          Aucune pièce jointe associée à cette demande.
        </p>
      )}
      {editable &&
        (free.length ? (
          <form
            className="tele-attach-form"
            onSubmit={(e) => {
              const f = e.currentTarget,
                v = vals(e);
              setErr("");
              setSaving(true);
              raw
                .post(`/teleexpertise/requests/${reqId}/attachments/`, {
                  document: v.doc,
                })
                .then(
                  () => {
                    f.reset();
                    onDone();
                  },
                  (x: Error) => setErr(x.message),
                )
                .finally(() => setSaving(false));
            }}
          >
            <label className="form-label">
              <span>Ajouter un document existant</span>
              <select className="field" name="doc">
                {free.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
            </label>
            <button className="btn btn-secondary" disabled={saving}>
              {saving ? "Ajout…" : "＋ Joindre"}
            </button>
          </form>
        ) : (
          <p className="tele-inline-note">
            Aucun autre document disponible. Ajoutez d’abord le document dans la
            section Documents du dossier patiente.
          </p>
        ))}
      {err && (
        <p role="alert" className="form-error">
          {err}
        </p>
      )}
    </div>
  );
}
// 6. Calendrier : lecture seule de GET /appointments/ (pages successives)
interface Ap {
  id: string;
  structure_name: string;
  requested_start: string;
  scheduled_start: string | null;
  status: string;
  reason: string;
}
const sl: Record<string, string> = {
  requested: "Demandé",
  confirmed: "Confirmé",
  declined: "Refusé",
  cancelled: "Annulé",
  completed: "Honoré",
  no_show: "Absence",
};
const key = (d: Date) =>
  `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
function Calendar() {
  const [all, setAll] = useState<Ap[]>(),
    [err, setErr] = useState(""),
    [m, setM] = useState(() => {
      const d = new Date();
      return new Date(d.getFullYear(), d.getMonth(), 1);
    }),
    [sel, setSel] = useState<string | null>(null),
    [cut, setCut] = useState(false);
  useEffect(() => {
    (async () => {
      const out: Ap[] = [];
      let p = 1;
      for (; p <= 20; p++) {
        const r = await raw.get<Page<Ap>>(`/appointments/?page=${p}`);
        out.push(...r.results);
        if (!r.next) {
          break;
        }
      }
      setCut(p > 20);
      setAll(out);
    })().catch((e: Error) => setErr(e.message));
  }, []);
  const by = useMemo(() => {
    const o: Record<string, Ap[]> = {};
    all?.forEach((a) => {
      const k = key(new Date(a.scheduled_start ?? a.requested_start));
      (o[k] ??= []).push(a);
    });
    return o;
  }, [all]);
  if (err)
    return (
      <p role="alert" className="form-error">
        {err}
      </p>
    );
  if (!all) return <p role="status">Chargement…</p>;
  const first = (m.getDay() + 6) % 7,
    days = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate(),
    cells = [
      ...Array(first).fill(0),
      ...Array.from({ length: days }, (_, i) => i + 1),
    ],
    today = key(new Date());
  return (
    <div className="calendar-panel space-y-3">
      <div className="calendar-toolbar">
        <button
          className="btn btn-secondary"
          onClick={() => setM(new Date(m.getFullYear(), m.getMonth() - 1, 1))}
        >
          ← Précédent
        </button>
        <div>
          <b>
            {m.toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}
          </b>
          <small>{all.length} rendez-vous chargés</small>
        </div>
        <button
          className="btn btn-secondary"
          onClick={() => setM(new Date(m.getFullYear(), m.getMonth() + 1, 1))}
        >
          Suivant →
        </button>
      </div>
      {cut && (
        <p className="text-xs text-muted">
          Affichage limité aux 20 premières pages de résultats.
        </p>
      )}
      <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold">
        {["L", "M", "M", "J", "V", "S", "D"].map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((d, i) => {
          if (!d) return <span key={i} />;
          const k = key(new Date(m.getFullYear(), m.getMonth(), d)),
            n = by[k]?.length ?? 0;
          return (
            <button
              key={i}
              className={`calendar-day ${sel === k ? "is-selected" : ""} ${today === k ? "is-today" : ""} ${n ? "has-events" : ""}`}
              onClick={() => setSel(k)}
              aria-label={`${d}, ${n} rendez-vous`}
              aria-pressed={sel === k}
            >
              {d}
              {n > 0 && <span>{n} RDV</span>}
            </button>
          );
        })}
      </div>
      {sel && (
        <div className="calendar-selection">
          <div className="calendar-selection-heading">
            <strong>
              {new Date(sel + "T12:00:00").toLocaleDateString("fr-FR", {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
            </strong>
            <span>{(by[sel] ?? []).length} rendez-vous</span>
          </div>
          {(by[sel] ?? []).length ? (
            by[sel].map((a) => (
              <div key={a.id} className="calendar-event">
                <div>
                  <b>{dt(a.scheduled_start ?? a.requested_start)}</b>
                  <p>
                    {a.structure_name}
                    {a.reason ? ` · ${a.reason}` : ""}
                  </p>
                </div>
                <span className={`appointment-status appointment-${a.status}`}>
                  {sl[a.status] ?? a.status}
                </span>
              </div>
            ))
          ) : (
            <p className="calendar-no-event">
              Aucun rendez-vous prévu pour cette date.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
export function AppointmentsView({ user }: { user: User }) {
  const [v, setV] = useState<"l" | "c">("l");
  return (
    <div className="appointments-workspace space-y-4">
      <div className="appointments-heading">
        <div>
          <span className="tele-eyebrow">PLANIFICATION ET SUIVI</span>
          <h1>Rendez-vous</h1>
          <p>
            Consultez les demandes, suivez leur statut ou visualisez les dates
            dans le calendrier.
          </p>
        </div>
        <div
          className="appointments-view-switch"
          role="group"
          aria-label="Mode d’affichage"
        >
          <button
            className={v === "l" ? "active" : ""}
            aria-pressed={v === "l"}
            onClick={() => setV("l")}
          >
            ☷ Liste
          </button>
          <button
            className={v === "c" ? "active" : ""}
            aria-pressed={v === "c"}
            onClick={() => setV("c")}
          >
            ▦ Calendrier
          </button>
        </div>
      </div>
      {v === "l" ? <Appointments user={user} /> : <Calendar />}
    </div>
  );
}
