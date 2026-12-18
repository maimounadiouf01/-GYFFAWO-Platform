import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { raw, type Page, type User } from "./api";
const fmt = (d: string | null) =>
  d
    ? new Date(d).toLocaleString("fr-FR", {
        dateStyle: "short",
        timeStyle: "short",
      })
    : "—";
type Col<T> = { h: string; v: (x: T) => ReactNode };

export function ListPage<T extends { id: string }>({
  title,
  path,
  cols,
  actions,
  top,
  note,
}: {
  title: string;
  path: string;
  cols: Col<T>[];
  actions?: (x: T, reload: () => void, fail: (m: string) => void) => ReactNode;
  top?: (reload: () => void) => ReactNode;
  note?: string;
}) {
  const [page, setPage] = useState(1);
  const [n, setN] = useState(0);
  const [d, setD] = useState<Page<T>>();
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [search, setSearch] = useState("");

  const reload = () => setN(v => v + 1);

  useEffect(() => {
    let live = true;
    setErr("");
    raw.get<Page<T>>(`${path}${path.includes("?") ? "&" : "?"}page=${page}`)
      .then(r => live && setD(r), (e: Error) => live && setErr(e.message));

    return () => {
      live = false;
    };
  }, [page, n, path]);

  const filtered = (d?.results ?? []).filter(item =>
    JSON.stringify(item)
      .toLocaleLowerCase("fr-FR")
      .includes(search.trim().toLocaleLowerCase("fr-FR"))
  );

  return (
    <div className="page-stack list-page">
      <div className="page-heading">
        <div>
          <h1 className="page-title">{title}</h1>
          {note && <p className="page-description">{note}</p>}
        </div>
        {top && <div className="page-heading-action">{top(reload)}</div>}
      </div>

      {msg && <p role="alert" className="form-error">{msg}</p>}

      {err ? (
        <div role="alert" className="state-card state-error">
          <span>{err}</span>
          <button className="btn btn-secondary" onClick={reload}>
            Réessayer
          </button>
        </div>
      ) : !d ? (
        <p role="status" className="state-card">
          <span className="loading-dot" /> Chargement…
        </p>
      ) : (
        <>
          <div className="list-search">
            <span className="list-search-icon">⌕</span>
            <input
              className="field"
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={`Rechercher dans ${title.toLocaleLowerCase("fr-FR")}…`}
              aria-label={`Rechercher dans ${title}`}
            />
            {search && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setSearch("")}
              >
                Effacer
              </button>
            )}
          </div>

          {!d.results.length ? (
            <div className="content-card empty-state">
              <span className="empty-icon">⌕</span>
              <strong>Aucun élément à afficher</strong>
              <p className="text-muted text-sm">
                Cette liste ne contient aucun élément.
              </p>
            </div>
          ) : !filtered.length ? (
            <div className="content-card empty-state">
              <span className="empty-icon">⌕</span>
              <strong>Aucun résultat sur cette page</strong>
              <p className="text-muted text-sm">
                Essayez un autre terme ou effacez votre recherche.
              </p>
            </div>
          ) : (
            <div className="content-card list-table-card">
              <div className="patient-table-wrap list-table-wrap">
                <table className="patient-table data-table">
                  <thead>
                    <tr>
                      {cols.map(c => <th key={c.h}>{c.h}</th>)}
                      {actions && <th>Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map(x => (
                      <tr key={x.id}>
                        {cols.map(c => <td key={c.h}>{c.v(x)}</td>)}
                        {actions && (
                          <td>
                            <div className="list-table-actions">
                              {actions(
                                x,
                                () => {
                                  setMsg("");
                                  reload();
                                },
                                setMsg
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <nav className="pagination" aria-label="Pagination">
                <span className="pagination-info">
                  <strong>{d.count}</strong> élément(s) au total · page {page}
                  {search && ` · ${filtered.length} résultat(s) sur cette page`}
                </span>
                <div className="flex gap-2">
                  <button
                    className="btn btn-secondary"
                    disabled={!d.previous}
                    onClick={() => setPage(v => Math.max(1, v - 1))}
                  >
                    Précédent
                  </button>
                  <button
                    className="btn btn-secondary"
                    disabled={!d.next}
                    onClick={() => setPage(v => v + 1)}
                  >
                    Suivant
                  </button>
                </div>
              </nav>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export const act = (
  label: string,
  run: () => Promise<unknown>,
  done: () => void,
  fail: (m: string) => void,
  ask?: string,
) => (
  <button
    key={label}
    className="btn"
    onClick={() => {
      if (ask && !confirm(ask)) return;
      run().then(done, (e: Error) => fail(`${label} : ${e.message}`));
    }}
  >
    {label}
  </button>
);
interface Appt {
  id: string;
  structure: string;
  structure_name: string;
  patient: string | null;
  requested_start: string;
  scheduled_start: string | null;
  reason: string;
  status: string;
  response_note: string;
  version: number;
}
const ast: Record<string, string> = {
  requested: "Demandé",
  confirmed: "Confirmé",
  declined: "Refusé",
  cancelled: "Annulé",
  completed: "Honoré",
  no_show: "Absence",
};
const flow: Record<string, [string, string][]> = {
  requested: [
    ["confirm", "Confirmer"],
    ["decline", "Refuser"],
    ["cancel", "Annuler"],
  ],
  confirmed: [
    ["complete", "Honoré"],
    ["no-show", "Absence"],
    ["cancel", "Annuler"],
  ],
};
interface Struct {
  id: string;
  name: string;
  kind: string;
  region: string;
  district: string;
  is_active: boolean;
}
interface Pt {
  id: string;
  first_name: string;
  last_name: string;
}
function NewAppt({ user, reload }: { user: User; reload: () => void }) {
  const patient = user.role === "patiente",
    [open, setOpen] = useState(false),
    [err, setErr] = useState(""),
    [opts, setOpts] = useState<{ id: string; name: string }[]>([]),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    (patient
      ? raw
          .get<Page<Struct>>("/structures/")
          .then((r) =>
            r.results
              .filter((s) => s.is_active)
              .map((s) => ({ id: s.id, name: s.name })),
          )
      : raw
          .get<Page<Pt>>("/patients/")
          .then((r) =>
            r.results.map((p) => ({
              id: p.id,
              name: `${p.last_name} ${p.first_name}`,
            })),
          )
    ).then(setOpts, (e: Error) => setErr(e.message));
  }, [open]);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<
      string,
      string
    >;
    setErr("");
    const parsed = new Date(v.when);
    if (!v.who || !v.when || Number.isNaN(parsed.getTime())) {
      setErr(
        "Renseignez une structure ou une patiente ainsi qu’une date valide.",
      );
      return;
    }
    setBusy(true);
    const when = parsed.toISOString();
    raw
      .post(
        "/appointments/",
        patient
          ? { structure: v.who, requested_start: when, reason: v.reason }
          : { patient: v.who, scheduled_start: when, reason: v.reason },
      )
      .then(
        () => {
          setOpen(false);
          reload();
        },
        (x: Error) => setErr(x.message),
      )
      .finally(() => setBusy(false));
  };
  return (
    <div>
      <button className="btn btn-primary" onClick={() => setOpen(!open)}>
        {open
          ? "Fermer"
          : patient
            ? "Demander un rendez-vous"
            : "Créer un rendez-vous"}
      </button>
      {open && (
        <form className="form-card mt-3" onSubmit={submit}>
          <div className="form-grid">
            <label className="form-label">
              <span>{patient ? "Structure" : "Patiente"} *</span>
              <select className="field" name="who" required>
                {opts.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-label">
              <span>Date et heure *</span>
              <input
                className="field"
                type="datetime-local"
                name="when"
                required
              />
            </label>
          </div>
          <label className="form-label">
            <span>Motif (sans détail médical)</span>
            <input className="field" name="reason" maxLength={300} />
          </label>
          {err && (
            <p role="alert" className="form-error">
              {err}
            </p>
          )}
          <button className="btn btn-primary">Enregistrer</button>
        </form>
      )}
    </div>
  );
}
export function Appointments({ user }: { user: User }) {
  const staff = user.role !== "patiente";
  return (
    <ListPage<Appt>
      title="Rendez-vous"
      path="/appointments/"
      top={(r) => <NewAppt user={user} reload={r} />}
      cols={[
        { h: "Structure", v: (x) => x.structure_name },
        { h: "Souhaité", v: (x) => fmt(x.requested_start) },
        { h: "Retenu", v: (x) => fmt(x.scheduled_start) },
        { h: "Motif", v: (x) => x.reason || "—" },
        {
          h: "Statut",
          v: (x) => (
            <span className={`appointment-status appointment-${x.status}`}>
              {ast[x.status] ?? x.status}
            </span>
          ),
        },
        { h: "Message", v: (x) => x.response_note || "—" },
      ]}
      actions={(x, r, f) =>
        (flow[x.status] ?? [])
          .filter(([a]) => staff || a === "cancel")
          .map(([a, l]) =>
            act(
              l,
              () => raw.post(`/appointments/${x.id}/${a}/`, {}),
              r,
              f,
              a === "cancel" ? "Annuler ce rendez-vous ?" : undefined,
            ),
          )
      }
    />
  );
}
interface Notif {
  id: string;
  kind: string;
  title: string;
  body: string;
  created_at: string;
  read_at: string | null;
}
export function Notifications() {
  const refreshTopbar = () =>
    window.dispatchEvent(new Event("gyffawo:notifications-updated"));
  return (
    <ListPage<Notif>
      title="Notifications"
      path="/notifications/"
      top={(r) => (
        <button
          className="btn btn-secondary"
          onClick={() =>
            raw.post("/notifications/read-all/").then(() => {
              r();
              refreshTopbar();
            })
          }
        >
          Tout marquer comme lu
        </button>
      )}
      cols={[
        { h: "Date", v: (x) => fmt(x.created_at) },
        {
          h: "Message",
          v: (x) => (
            <span className={x.read_at ? "" : "font-bold"}>
              {x.title}
              {x.body && ` — ${x.body}`}
            </span>
          ),
        },
        {
          h: "État",
          v: (x) => (
            <span
              className={
                x.read_at
                  ? "notification-state-read"
                  : "notification-state-unread"
              }
            >
              {x.read_at ? "Lue" : "Non lue"}
            </span>
          ),
        },
      ]}
      actions={(x, r, f) =>
        x.read_at
          ? null
          : act(
              "Marquer comme lue",
              () => raw.post(`/notifications/${x.id}/read/`),
              () => {
                r();
                refreshTopbar();
              },
              f,
            )
      }
    />
  );
}
export const Structures = () => (
  <ListPage<Struct>
    title="Structures de santé"
    note="Lecture seule : le backend permet d'autres opérations, non branchées dans cette version."
    path="/structures/"
    cols={[
      { h: "Nom", v: (x) => x.name },
      { h: "Type", v: (x) => x.kind },
      { h: "Région", v: (x) => x.region || "—" },
      { h: "District", v: (x) => x.district || "—" },
      { h: "État", v: (x) => (x.is_active ? "Active" : "Inactive") },
    ]}
  />
);
interface U {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  role: string;
  is_active: boolean;
}
export const Users = () => (
  <ListPage<U>
    title="Utilisateurs"
    note="Création et modification de comptes non branchées dans cette version."
    path="/users/"
    cols={[
      { h: "Nom", v: (x) => `${x.last_name} ${x.first_name}` },
      { h: "E-mail", v: (x) => x.email },
      { h: "Rôle", v: (x) => x.role },
      { h: "État", v: (x) => (x.is_active ? "Actif" : "Désactivé") },
    ]}
    actions={(x, r, f) =>
      x.is_active
        ? act(
            "Désactiver",
            () => raw.post(`/users/${x.id}/deactivate/`),
            r,
            f,
            `Désactiver ${x.email} ?`,
          )
        : act("Réactiver", () => raw.post(`/users/${x.id}/activate/`), r, f)
    }
  />
);
interface Log {
  id: string;
  occurred_at: string;
  actor_email: string;
  actor_role: string;
  action: string;
  resource_type: string;
  outcome: string;
}

export const Audit = () => (
  <ListPage<Log>
    title="Journal d'audit"
    note="Historique des opérations et événements enregistrés sur la plateforme."
    path="/audit/logs/"
    cols={[
      {
        h: "Date et heure",
        v: x => (
          <time dateTime={x.occurred_at} className="audit-date">
            {fmt(x.occurred_at)}
          </time>
        ),
      },
      {
        h: "Acteur",
        v: x => (
          <div className="audit-actor">
            <strong>{x.actor_email || "Acteur non identifié"}</strong>
            <span>{x.actor_role || "Rôle non renseigné"}</span>
          </div>
        ),
      },
      {
        h: "Action",
        v: x => (
          <span className="audit-action">
            {x.action || "Action non renseignée"}
          </span>
        ),
      },
      {
        h: "Ressource",
        v: x => (
          <span className="audit-resource">
            {x.resource_type || "—"}
          </span>
        ),
      },
      {
        h: "Résultat",
        v: x => (
          <span className="audit-outcome">
            {x.outcome || "Non renseigné"}
          </span>
        ),
      },
    ]}
  />
);

