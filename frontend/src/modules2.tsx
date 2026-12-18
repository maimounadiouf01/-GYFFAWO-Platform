import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { raw, files, ApiError, type Page, type User } from "./api";
import { ListPage, act } from "./modules";
import { Timeline } from "./modules3";
const fmt = (d: string | null) =>
  d
    ? new Date(d).toLocaleString("fr-FR", {
        dateStyle: "short",
        timeStyle: "short",
      })
    : "—";
const vals = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<
    string,
    string
  >;
};
const In = ({
  l,
  n,
  t = "text",
  r,
  d,
  ph,
}: {
  l: string;
  n: string;
  t?: string;
  r?: boolean;
  d?: string;
  ph?: string;
}) => (
  <label className="form-label">
    <span>
      {l}
      {r && " *"}
    </span>
    <input
      className="field"
      name={n}
      type={t}
      required={r}
      defaultValue={d}
      placeholder={ph}
    />
  </label>
);
const Sel = ({
  l,
  n,
  o,
  d,
}: {
  l: string;
  n: string;
  o: [string, string][];
  d?: string;
}) => (
  <label className="form-label">
    <span>{l} *</span>
    <select className="field" name={n} defaultValue={d} required>
      {o.map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </select>
  </label>
);
const Err = ({ e }: { e: string }) =>
  e ? (
    <p role="alert" className="form-error">
      {e}
    </p>
  ) : null;
// ---- Documents d'un dossier (section 11)
interface Doc {
  id: string;
  category: string;
  title: string;
  origin: string;
  content_type: string;
  size_bytes: number;
  shared_with_patient: boolean;
  created_at: string;
}
const cat: [string, string][] = [
  ["exam_result", "Résultat d'examen"],
  ["imaging", "Image / échographie"],
  ["report", "Compte rendu"],
  ["other", "Autre"],
];
export function DocumentsSection({ patientId }: { patientId: string }) {
  const [d, setD] = useState<Page<Doc>>(),
    [err, setErr] = useState(""),
    [n, setN] = useState(0),
    [open, setOpen] = useState(false),
    [fe, setFe] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    raw
      .get<Page<Doc>>(`/documents/?patient=${patientId}`)
      .then(setD, (e: Error) => setErr(e.message));
  }, [n, patientId]);
  const up = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    f.set("patient", patientId);
    f.set("id", crypto.randomUUID());
    f.set(
      "shared_with_patient",
      f.get("shared_with_patient") ? "true" : "false",
    );
    setBusy(true);
    setFe("");
    files
      .upload("/documents/", f)
      .then(
        () => {
          setOpen(false);
          setN(n + 1);
        },
        (x: Error) => setFe(x.message),
      )
      .finally(() => setBusy(false));
  };
  return (
    <section className="patient-documents">
      <div className="patient-documents-heading">
        <div>
          <span className="patient-ui-eyebrow">DOSSIER MÉDICAL</span>
          <h2>11. Documents</h2>
          <p>Comptes rendus, résultats et pièces du dossier patiente.</p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => setOpen(!open)}
        >
          {open ? "Fermer" : "+ Téléverser"}
        </button>
      </div>

      {open && (
        <form className="form-card patient-document-form" onSubmit={up}>
          <div className="form-grid">
            <Sel l="Catégorie" n="category" o={cat} />
            <In l="Titre" n="title" r />
          </div>

          <label className="form-label">
            <span>Fichier *</span>
            <input
              className="field"
              type="file"
              name="file"
              required
              accept="application/pdf,image/jpeg,image/png,audio/*"
            />
            <span className="text-xs text-muted">
              PDF, JPEG, PNG ou audio uniquement.
            </span>
          </label>

          <label className="patient-document-share">
            <input type="checkbox" name="shared_with_patient" />
            <span>
              <strong>Partager avec la patiente</strong>
              <small>Le document sera accessible depuis son portail.</small>
            </span>
          </label>

          <Err e={fe} />

          <button className="btn btn-primary" disabled={busy}>
            {busy ? "Envoi en cours…" : "Enregistrer le document"}
          </button>
        </form>
      )}

      <Err e={err} />

      {!d && !err ? (
        <p role="status" className="state-card">
          Chargement des documents…
        </p>
      ) : d && !d.results.length ? (
        <div className="patient-documents-empty">
          <span className="patient-document-empty-icon">▤</span>
          <strong>Aucun document enregistré</strong>
          <p>
            Les comptes rendus et autres pièces ajoutés au dossier apparaîtront
            ici.
          </p>
        </div>
      ) : (
        <div className="patient-document-list">
          {d?.results.map((x) => (
            <article className="patient-document-item" key={x.id}>
              <div className="patient-document-icon" aria-hidden="true">
                <span>PDF</span>
              </div>

              <div className="patient-document-info">
                <strong>{x.title}</strong>
                <span>
                  {cat.find(([value]) => value === x.category)?.[1] ??
                    "Document"}
                  {" · "}
                  {fmt(x.created_at)}
                  {" · "}
                  {Math.max(1, Math.round(x.size_bytes / 1024))} Ko
                </span>
                <span
                  className={`patient-document-status ${
                    x.shared_with_patient ? "is-shared" : "is-private"
                  }`}
                >
                  <span className="patient-document-status-dot" />
                  {x.shared_with_patient
                    ? "Partagé avec la patiente"
                    : "Visible par l'équipe soignante"}
                </span>
              </div>

              <button
                type="button"
                className="patient-document-download"
                onClick={() =>
                  files
                    .open(`/documents/${x.id}/download/`, x.title)
                    .catch((e: Error) => setErr(e.message))
                }
                aria-label={`Télécharger ${x.title}`}
              >
                <span>Télécharger</span>
                <span aria-hidden="true">↓</span>
              </button>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
// ---- Espace patiente
interface Rec {
  profile: {
    phone: string;
    locality: string;
    emergency_contact_name: string;
    emergency_contact_phone: string;
    first_name: string;
    last_name: string;
    record_number: string;
    structure_name: string;
    version: number;
  };
  pregnancies: {
    id: string;
    state: string;
    estimated_due_date: string | null;
  }[];
  consultations: {
    id: string;
    kind: string;
    occurred_at: string;
    structure_name: string;
    patient_summary: string;
  }[];
  instructions: { id: string; title: string; content: string }[];
  prescriptions: {
    id: string;
    medication: string;
    dosage: string;
    frequency: string;
    duration: string;
    stopped_at: string | null;
  }[];
  documents: { id: string; title: string; size_bytes: number }[];
}
interface SR {
  id: string;
  category: string;
  content: string;
  created_at: string;
  reviewed_at: string | null;
}
const srcat: [string, string][] = [
  ["symptom", "Symptôme / gêne"],
  ["measurement", "Mesure"],
  ["question", "Question"],
  ["information", "Information personnelle"],
];
export function Portal() {
  const [r, setR] = useState<Rec>(),
    [err, setErr] = useState(""),
    [unlinked, setU] = useState(false),
    [n, setN] = useState(0),
    [sr, setSr] = useState<SR[]>([]),
    [m, setM] = useState(""),
    [pe, setPe] = useState("");
  useEffect(() => {
    setErr("");
    raw
      .get<Rec>("/portal/record/")
      .then(setR, (e: Error) =>
        (e as ApiError).status === 409 ? setU(true) : setErr(e.message),
      );
    raw.get<Page<SR> | SR[]>("/portal/self-reports/").then(
      (x) => setSr(Array.isArray(x) ? x : x.results),
      () => {},
    );
  }, [n]);
  if (unlinked)
    return (
      <form
        className="form-card"
        onSubmit={(e) => {
          const v = vals(e);
          setErr("");
          raw.post("/portal/link/", { code: v.code }).then(
            () => {
              setU(false);
              setN(n + 1);
            },
            (x: Error) => setErr(x.message),
          );
        }}
      >
        <h1 className="text-2xl font-bold">Relier mon dossier</h1>
        <p>Saisissez le code remis par votre structure de santé.</p>
        <In l="Code" n="code" r />
        <Err e={err} />
        <button className="btn btn-primary">Relier</button>
      </form>
    );
  if (err)
    return (
      <div role="alert" className="state-card">
        {err}{" "}
        <button className="underline" onClick={() => setN(n + 1)}>
          Réessayer
        </button>
      </div>
    );
  if (!r)
    return (
      <p role="status" className="state-card">
        Chargement…
      </p>
    );
  const p = r.profile;

  return (
    <div className="portal-dashboard">
      <header className="portal-header">
        <div>
          <span className="portal-eyebrow">MON ESPACE SANTÉ</span>
          <h1 className="text-2xl font-bold">Bonjour {p.first_name}</h1>
          <p>
            Dossier {p.record_number} <span aria-hidden="true">·</span>{" "}
            {p.structure_name}
          </p>
        </div>
        <span className="portal-secure-label">Dossier personnel</span>
      </header>

      <nav className="portal-nav" aria-label="Accès rapide au portail">
        <button onClick={() => document.getElementById("portal-care")?.scrollIntoView({ behavior: "smooth" })}>
          Mon suivi
        </button>
        <button onClick={() => document.getElementById("portal-documents")?.scrollIntoView({ behavior: "smooth" })}>
          Documents
        </button>
        <button onClick={() => document.getElementById("portal-messages")?.scrollIntoView({ behavior: "smooth" })}>
          Mes messages
        </button>
        <button onClick={() => document.getElementById("portal-coordinates")?.scrollIntoView({ behavior: "smooth" })}>
          Mes coordonnées
        </button>
      </nav>

      <section className="portal-overview" aria-label="Résumé de mon suivi">
        <div className="portal-overview-card portal-pregnancy-card">
          <span className="portal-card-icon" aria-hidden="true">♡</span>
          <div>
            <span className="portal-card-label">SUIVI DE GROSSESSE</span>
            {r.pregnancies.length ? (
              r.pregnancies.map((g) => (
                <div key={g.id}>
                  <strong>Grossesse en cours</strong>
                  <p>
                    Terme prévu :{" "}
                    {g.estimated_due_date
                      ? new Date(g.estimated_due_date).toLocaleDateString("fr-FR")
                      : "Non renseigné"}
                  </p>
                </div>
              ))
            ) : (
              <strong>Aucune grossesse en cours renseignée</strong>
            )}
          </div>
        </div>

        <div className="portal-overview-card">
          <span className="portal-card-icon" aria-hidden="true">⌕</span>
          <div>
            <span className="portal-card-label">MON ÉQUIPE SOIGNANTE</span>
            <strong>{p.structure_name}</strong>
            <p>Votre structure de suivi</p>
          </div>
        </div>
      </section>

      <section id="portal-care" className="portal-section">
        <div className="portal-section-heading">
          <div>
            <span className="portal-section-kicker">VOTRE PARCOURS</span>
            <h2>Mon suivi de santé</h2>
            <p>Retrouvez les événements et les informations partagés par votre équipe.</p>
          </div>
        </div>

        <div className="portal-timeline-panel portal-panel">
          <Timeline />
        </div>

        <div className="portal-care-grid">
          <div className="portal-panel">
            <List
              t="Consultations partagées"
              e={r.consultations.map((c) => ({
                k: c.id,
                a: `${fmt(c.occurred_at)} · ${c.structure_name}`,
                b: c.patient_summary,
              }))}
            />
          </div>

          <div className="portal-panel">
            <List
              t="Recommandations"
              e={r.instructions.map((c) => ({
                k: c.id,
                a: c.title,
                b: c.content,
              }))}
            />
          </div>

          <div className="portal-panel portal-prescriptions">
            <List
              t="Prescriptions"
              e={r.prescriptions.map((c) => ({
                k: c.id,
                a: `${c.medication}${c.stopped_at ? " (arrêtée)" : ""}`,
                b: [c.dosage, c.frequency, c.duration].filter(Boolean).join(" · "),
              }))}
            />
          </div>
        </div>
      </section>

      <section id="portal-documents" className="portal-section portal-panel">
        <div className="portal-section-heading">
          <div>
            <span className="portal-section-kicker">VOS FICHIERS</span>
            <h2>Mes documents</h2>
            <p>Les documents que votre équipe soignante a partagés avec vous.</p>
          </div>
          <span className="portal-count">{r.documents.length}</span>
        </div>

        {!r.documents.length ? (
          <div className="portal-empty">
            <span className="portal-empty-icon" aria-hidden="true">▤</span>
            <strong>Aucun document pour le moment</strong>
            <p>Les documents partagés par votre équipe apparaîtront ici.</p>
          </div>
        ) : (
          <div className="portal-document-list">
            {r.documents.map((d) => (
              <article key={d.id} className="portal-document-row">
                <span className="portal-document-icon" aria-hidden="true">PDF</span>
                <div className="portal-document-info">
                  <strong>{d.title}</strong>
                  <span>Document partagé · {Math.max(1, Math.round(d.size_bytes / 1024))} Ko</span>
                </div>
                <button
                  type="button"
                  className="portal-download-button"
                  onClick={() =>
                    files
                      .open(`/portal/documents/${d.id}/download/`, d.title)
                      .catch((x: Error) => setErr(x.message))
                  }
                >
                  Télécharger <span aria-hidden="true">↓</span>
                </button>
              </article>
            ))}
          </div>
        )}
      </section>

      <section id="portal-messages" className="portal-section portal-panel portal-messaging">
        <div className="portal-section-heading">
          <div>
            <span className="portal-section-kicker">RESTER EN CONTACT</span>
            <h2>Écrire à mon équipe soignante</h2>
            <p>Transmettez une question ou une information à votre équipe.</p>
          </div>
          <span className="portal-message-icon" aria-hidden="true">✉</span>
        </div>

        <div className="portal-message-notice">
          <strong>Information importante</strong>
          <p>
            La messagerie ne remplace pas une consultation médicale.
            En cas d'urgence, rendez-vous directement dans une structure de santé.
          </p>
        </div>

        <form
          className="portal-message-form"
          onSubmit={(e) => {
            e.preventDefault();
            const f = e.currentTarget;
            const v = vals(e);
            setPe("");
            raw
              .post("/portal/self-reports/", {
                id: crypto.randomUUID(),
                category: v.category,
                content: v.content,
              })
              .then(
                () => {
                  f.reset();
                  setN(n + 1);
                },
                (x: Error) => setPe(x.message),
              );
          }}
        >
          <Sel l="Nature de votre message" n="category" o={srcat} />
          <label className="form-label">
            <span>Votre message *</span>
            <textarea
              className="field portal-message-textarea"
              name="content"
              required
              placeholder="Écrivez votre question ou votre message ici…"
            />
          </label>
          <Err e={pe} />
          <div className="portal-message-actions">
            <span>Votre message sera transmis à votre équipe soignante.</span>
            <button type="submit" className="btn btn-primary portal-send-button">
              Envoyer le message <span aria-hidden="true">→</span>
            </button>
          </div>
        </form>

        {sr.length > 0 && (
          <div className="portal-sent-messages">
            <h3>Mes messages précédents</h3>
            {sr.map((s) => (
              <article key={s.id} className="portal-sent-message">
                <div>
                  <strong>{srcat.find((c) => c[0] === s.category)?.[1]}</strong>
                  <span>{fmt(s.created_at)}</span>
                  <span className={s.reviewed_at ? "portal-read-status" : "portal-pending-status"}>
                    {s.reviewed_at ? "Lu par l'équipe" : "En attente"}
                  </span>
                </div>
                <p>{s.content}</p>
              </article>
            ))}
          </div>
        )}
      </section>

      <section id="portal-coordinates" className="portal-section portal-panel portal-coordinates">
        <div className="portal-section-heading">
          <div>
            <span className="portal-section-kicker">INFORMATIONS PERSONNELLES</span>
            <h2>Mes coordonnées</h2>
            <p>Vérifiez et actualisez vos informations de contact.</p>
          </div>
        </div>

        <form
          className="portal-coordinates-form"
          onSubmit={(e) => {
            e.preventDefault();
            const v = vals(e);
            setM("");
            setPe("");
            raw
              .patch<Rec["profile"]>("/portal/profile/", {
                phone: v.phone,
                locality: v.locality,
                emergency_contact_name: v.en,
                emergency_contact_phone: v.ep,
                version: p.version,
              })
              .then(
                () => {
                  setM("Vos coordonnées ont bien été enregistrées.");
                  setN(n + 1);
                },
                (x: Error) => setPe(x.message),
              );
          }}
        >
          <div className="form-grid">
            <In l="Téléphone" n="phone" d={p.phone} />
            <In l="Localité" n="locality" d={p.locality} />
            <In l="Personne à prévenir" n="en" d={p.emergency_contact_name} />
            <In
              l="Téléphone de cette personne"
              n="ep"
              d={p.emergency_contact_phone}
            />
          </div>
          <Err e={pe} />
          {m && <p role="status" className="portal-save-success">{m}</p>}
          <div className="portal-coordinate-actions">
            <button type="submit" className="btn btn-primary">
              Enregistrer mes coordonnées
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

const List = ({
  t,
  e,
}: {
  t: string;
  e: { k: string; a: string; b: ReactNode }[];
}) => (
  <section className="space-y-2">
    <h2 className="text-xl font-bold">{t}</h2>
    {!e.length ? (
      <div className="state-card">Rien à afficher pour le moment.</div>
    ) : (
      e.map((x) => (
        <div key={x.k} className="medical-list-item">
          <b>{x.a}</b>
          <p>{x.b}</p>
        </div>
      ))
    )}
  </section>
);
// ---- Administration
interface U {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  phone: string;
  role: string;
  structure_id: string | null;
  is_active: boolean;
  is_locked?: boolean;
}
interface S {
  id: string;
  name: string;
  kind: string;
  region: string;
  district: string;
  is_active: boolean;
}
const roles: [string, string][] = [
  ["patiente", "Patiente"],
  ["sage_femme", "Sage-femme"],
  ["infirmier", "Infirmier·ère"],
  ["gynecologue", "Gynécologue"],
  ["admin", "Administrateur"],
  ["super_admin", "Super-administrateur"],
];
export function UsersAdmin({ user }: { user: User }) {
  const [ed, setEd] = useState<U | "new" | null>(null),
    [e, setE] = useState(""),
    [st, setSt] = useState<S[]>([]),
    [k, setK] = useState(0);
  useEffect(() => {
    raw.get<Page<S>>("/structures/").then(
      (r) => setSt(r.results),
      () => {},
    );
  }, []);
  const save = (ev: FormEvent<HTMLFormElement>) => {
    const v = vals(ev);
    setE("");
    const b: Record<string, unknown> = {
      email: v.email,
      first_name: v.first_name,
      last_name: v.last_name,
      phone: v.phone,
      role: v.role,
      structure_id: v.structure_id || null,
    };
    if (ed === "new") b.password = v.password;
    (ed === "new"
      ? raw.post("/users/", b)
      : raw.patch(`/users/${(ed as U).id}/`, b)
    ).then(
      () => {
        setEd(null);
        setK(k + 1);
      },
      (x: Error) => setE(x.message),
    );
  };
  const u = ed && ed !== "new" ? ed : undefined;
  return (
    <div key={k} className="admin-workspace space-y-4">
      {ed && (
        <form className="form-card admin-editor" onSubmit={save}>
          <div className="admin-editor-heading">
            <div>
              <span className="portal-eyebrow">GESTION DES ACCÈS</span>
              <h2 className="font-bold">
                {u ? "Modifier le compte" : "Nouveau compte"}
              </h2>
            </div>
            <button type="button" className="btn" onClick={() => setEd(null)}>
              Fermer
            </button>
          </div>
          <div className="form-grid">
            <In l="E-mail" n="email" t="email" r d={u?.email} />
            <In l="Prénom" n="first_name" r d={u?.first_name} />
            <In l="Nom" n="last_name" r d={u?.last_name} />
            <In l="Téléphone" n="phone" d={u?.phone} />
            <Sel l="Rôle" n="role" o={roles} d={u?.role} />
            <label className="form-label">
              <span>Structure</span>
              <select
                className="field"
                name="structure_id"
                defaultValue={
                  u?.structure_id ??
                  (user.role === "admin" ? (user.structure_id ?? "") : "")
                }
                required={user.role === "admin"}
              >
                {user.role === "super_admin" && (
                  <option value="">Aucune</option>
                )}
                {st
                  .filter(
                    (s) =>
                      user.role === "super_admin" || s.id === user.structure_id,
                  )
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </label>
            {!u && <In l="Mot de passe initial" n="password" t="password" r />}
          </div>
          <Err e={e} />
          <div className="flex gap-2">
            <button className="btn btn-primary">Enregistrer</button>
            <button type="button" className="btn" onClick={() => setEd(null)}>
              Annuler
            </button>
          </div>
        </form>
      )}
      <ListPage<U>
        title="Utilisateurs"
        path="/users/"
        top={() => (
          <button
            className="btn btn-primary"
            onClick={() => {
              setE("");
              setEd("new");
            }}
          >
            Nouveau compte
          </button>
        )}
        cols={[
          { h: "Nom", v: (x) => `${x.last_name} ${x.first_name}` },
          { h: "E-mail", v: (x) => x.email },
          {
            h: "Rôle",
            v: (x) => roles.find((r) => r[0] === x.role)?.[1] ?? x.role,
          },
          {
            h: "État",
            v: (x) =>
              x.is_active
                ? x.is_locked
                  ? "Verrouillé"
                  : "Actif"
                : "Désactivé",
          },
        ]}
        actions={(x, r, f) => [
          <button
            key="m"
            className="btn"
            onClick={() => {
              setE("");
              setEd(x);
            }}
          >
            Modifier
          </button>,
          x.is_active
            ? act(
                "Désactiver",
                () => raw.post(`/users/${x.id}/deactivate/`),
                r,
                f,
                `Désactiver ${x.email} ?`,
              )
            : act(
                "Réactiver",
                () => raw.post(`/users/${x.id}/activate/`),
                r,
                f,
              ),
        ]}
      />
    </div>
  );
}
const kinds: [string, string][] = [
  ["poste_sante", "Poste de santé"],
  ["centre_sante", "Centre de santé"],
  ["hopital", "Hôpital / référence"],
];
export function StructuresAdmin({ user }: { user: User }) {
  const sup = user.role === "super_admin",
    [ed, setEd] = useState<S | "new" | null>(null),
    [e, setE] = useState(""),
    [k, setK] = useState(0);
  const save = (ev: FormEvent<HTMLFormElement>) => {
    const v = vals(ev);
    setE("");
    const b = {
      name: v.name,
      kind: v.kind,
      region: v.region,
      district: v.district,
    };
    (ed === "new"
      ? raw.post("/structures/", b)
      : raw.patch(`/structures/${(ed as S).id}/`, b)
    ).then(
      () => {
        setEd(null);
        setK(k + 1);
      },
      (x: Error) => setE(x.message),
    );
  };
  const s = ed && ed !== "new" ? ed : undefined;
  return (
    <div key={k} className="admin-workspace space-y-4">
      {ed && (
        <form className="form-card admin-editor" onSubmit={save}>
          <div className="admin-editor-heading">
            <div>
              <span className="portal-eyebrow">RÉSEAU DE SOINS</span>
              <h2 className="font-bold">
                {s ? "Modifier la structure" : "Nouvelle structure"}
              </h2>
            </div>
            <button type="button" className="btn" onClick={() => setEd(null)}>
              Fermer
            </button>
          </div>
          <div className="form-grid">
            <In l="Nom" n="name" r d={s?.name} />
            <Sel l="Type" n="kind" o={kinds} d={s?.kind} />
            <In l="Région" n="region" d={s?.region} />
            <In l="District sanitaire" n="district" d={s?.district} />
          </div>
          <Err e={e} />
          <div className="flex gap-2">
            <button className="btn btn-primary">Enregistrer</button>
            <button type="button" className="btn" onClick={() => setEd(null)}>
              Annuler
            </button>
          </div>
        </form>
      )}
      <ListPage<S>
        title="Structures de santé"
        path="/structures/"
        top={() =>
          sup ? (
            <button
              className="btn btn-primary"
              onClick={() => {
                setE("");
                setEd("new");
              }}
            >
              Nouvelle structure
            </button>
          ) : null
        }
        cols={[
          { h: "Nom", v: (x) => x.name },
          {
            h: "Type",
            v: (x) => kinds.find((c) => c[0] === x.kind)?.[1] ?? x.kind,
          },
          { h: "Région", v: (x) => x.region || "—" },
          { h: "District", v: (x) => x.district || "—" },
          { h: "État", v: (x) => (x.is_active ? "Active" : "Inactive") },
        ]}
        actions={
          sup
            ? (x) => (
                <button
                  className="btn"
                  onClick={() => {
                    setE("");
                    setEd(x);
                  }}
                >
                  Modifier
                </button>
              )
            : undefined
        }
      />
    </div>
  );
}
// ---- Accès d'urgence (super-admin)
interface EA {
  id: string;
  patient_id: string;
  justification: string;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
  is_active: boolean;
}
export function Emergency() {
  const [e, setE] = useState(""),
    [k, setK] = useState(0),
    [o, setO] = useState(false),
    [pts, setPts] = useState<
      { id: string; first_name: string; last_name: string }[]
    >([]);
  useEffect(() => {
    if (o)
      raw.get<Page<(typeof pts)[number]>>("/patients/").then(
        (r) => setPts(r.results),
        (x: Error) => setE(x.message),
      );
  }, [o]);
  return (
    <div key={k} className="space-y-4">
      <p className="state-card">
        Accès exceptionnel, limité dans le temps, justifié et journalisé par le
        serveur.
      </p>
      {o && (
        <form
          className="form-card emergency-access-form"
          onSubmit={(ev) => {
            const v = vals(ev);
            setE("");
            raw
              .post("/patients/emergency-access/", {
                patient_id: v.p,
                justification: v.j,
                duration_minutes: Number(v.d),
              })
              .then(
                () => {
                  setO(false);
                  setK(k + 1);
                },
                (x: Error) => setE(x.message),
              );
          }}
        >
          <Sel
            l="Patiente"
            n="p"
            o={pts.map((p) => [p.id, `${p.last_name} ${p.first_name}`])}
          />
          <In l="Durée (minutes)" n="d" t="number" r d="60" />
          <label className="form-label">
            <span>Justification détaillée * (30 caractères minimum)</span>
            <textarea
              className="field"
              name="j"
              required
              minLength={30}
              rows={4}
            />
          </label>
          <Err e={e} />
          <div className="form-actions emergency-form-actions">
            <button className="btn btn-primary">
              Ouvrir l'accès d'urgence
            </button>
          </div>
        </form>
      )}
      <ListPage<EA>
        title="Accès d'urgence"
        path="/patients/emergency-access/"
        top={() => (
          <button className="btn btn-primary" onClick={() => setO(!o)}>
            {o ? "Fermer" : "Nouvel accès d'urgence"}
          </button>
        )}
        cols={[
          { h: "Patiente", v: (x) => x.patient_id.slice(0, 8) },
          { h: "Justification", v: (x) => x.justification },
          { h: "Expire", v: (x) => fmt(x.expires_at) },
          {
            h: "État",
            v: (x) =>
              x.revoked_at ? "Révoqué" : x.is_active ? "Actif" : "Expiré",
          },
        ]}
        actions={(x, r, f) =>
          x.is_active
            ? act(
                "Révoquer",
                () => raw.post(`/patients/emergency-access/${x.id}/revoke/`),
                r,
                f,
                "Révoquer cet accès ?",
              )
            : null
        }
      />
    </div>
  );
}
