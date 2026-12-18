import {
  StrictMode,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import {
  HashRouter,
  Link,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import {
  api,
  raw,
  setOnExpire,
  type User,
  type Role,
  type DashboardStats,
  type Consultation,
  type ExamResult,
  type Page,
} from "./api";
import {
  PrescriptionsSection,
  ReferralsSection,
  AlertsSection,
} from "./clinical";
import {
  Appointments,
  Notifications,
  Structures,
  Users,
  Audit,
} from "./modules";
import { Teleexpertise, Profile, GynecologistHome } from "./more";
import {
  DocumentsSection,
  Portal,
  UsersAdmin,
  StructuresAdmin,
  Emergency,
} from "./modules2";
import { Register, LinkCode, AppointmentsView } from "./modules3";
import { Navigate } from "react-router-dom";
import { offlineVault } from "./offline";
import "./index.css";

const roles: Record<Role, string> = {
  patiente: "Patiente",
  sage_femme: "Sage-femme",
  infirmier: "Infirmier·ère",
  gynecologue: "Gynécologue",
  admin: "Administrateur",
  super_admin: "Super-administrateur",
};

const isClinician = (user: User) =>
  user.role === "sage_femme" || user.role === "infirmier";

function useLoad<T>(load: () => Promise<T>, key: unknown) {
  const [state, setState] = useState<{ data?: T; error?: string }>({});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setState({});
    load().then(
      (data) => active && setState({ data }),
      (error: Error) => active && setState({ error: error.message }),
    );
    return () => {
      active = false;
    };
  }, [key, attempt]);

  return { ...state, retry: () => setAttempt((value) => value + 1) };
}

function useSubmit(action: (values: Record<string, string>) => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  return {
    busy,
    error,
    submit: async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      setBusy(true);
      setError("");
      try {
        const values = Object.fromEntries(
          new FormData(event.currentTarget),
        ) as Record<string, string>;
        await action(values);
      } catch (error) {
        setError((error as Error).message);
      } finally {
        setBusy(false);
      }
    },
  };
}

function Failure({ text, retry }: { text: string; retry?: () => void }) {
  return (
    <div role="alert" className="state-card state-error">
      <span className="state-icon">!</span>
      <div>
        <p className="font-semibold">Une erreur est survenue</p>
        <p className="mt-1 text-sm">{text}</p>
        {retry && (
          <button
            className="mt-3 text-sm font-semibold underline"
            onClick={retry}
          >
            Réessayer
          </button>
        )}
      </div>
    </div>
  );
}

function Loading() {
  return (
    <div role="status" className="state-card">
      <span className="loading-dot" />
      <span>Chargement des informations…</span>
    </div>
  );
}

function Input({
  label,
  ...props
}: {
  label: string;
  name: string;
  type?: string;
  step?: string | number;
  required?: boolean;
  maxLength?: number;
  placeholder?: string;
  autoComplete?: string;
  defaultValue?: string | number;
}) {
  return (
    <label className="form-label">
      <span>
        {label}
        {props.required && <span className="required-mark"> *</span>}
      </span>
      <input className="field" {...props} />
    </label>
  );
}

function Login({
  done,
  onSignup,
}: {
  done: (user: User) => void;
  onSignup: () => void;
}) {
  const form = useSubmit(async (values) => {
    done(await api.login(values.email, values.password));
  });

  return (
    <main className="login-layout">
      <section className="login-brand">
        <div className="login-brand-top">
          <div className="brand-mark">G</div>
          <span>
            GYFFAWO <i>•</i> SANTÉ CONNECTÉE
          </span>
        </div>
        <div className="login-editorial">
          <p className="eyebrow">GYFFAWO · SANTÉ MATERNELLE</p>
          <h1>
            Le soin,
            <br />
            <em>mieux coordonné.</em>
          </h1>
          <p className="login-lead">
            Le lien entre les patientes, les équipes de santé et les
            spécialistes.
          </p>
        </div>
        <div className="login-brand-footer">
          <span className="login-footer-dot" /> Plateforme de santé connectée{" "}
          <span>© GYFFAWO</span>
        </div>
        <div className="login-decoration login-decoration-one" />
        <div className="login-decoration login-decoration-two" />
      </section>

      <section className="login-panel">
        <div className="login-panel-inner">
          <div className="login-mobile-brand">
            <span className="brand-mark">G</span>
            <b>GYFFAWO</b>
          </div>
          <form onSubmit={form.submit} className="login-form">
            <div className="login-heading">
              <p className="eyebrow">VOTRE ESPACE DE TRAVAIL</p>
              <h2>Connexion</h2>
              <p className="text-muted">
                Accédez à votre espace professionnel.
              </p>
            </div>
            <div className="login-fields">
              <Input
                label="Adresse e-mail"
                name="email"
                type="email"
                required
                autoComplete="username"
                placeholder="exemple@structure.sn"
              />
              <Input
                label="Mot de passe"
                name="password"
                type="password"
                required
                autoComplete="current-password"
                placeholder="Votre mot de passe"
              />
            </div>
            {form.error && (
              <div className="login-error">
                <Failure text={form.error} />
              </div>
            )}
            <button
              className="btn btn-primary login-submit"
              disabled={form.busy}
            >
              {form.busy ? "Connexion en cours…" : "Accéder à mon espace"}
              <span aria-hidden="true">→</span>
            </button>
            <div className="login-security">
              <span>◈</span> Accès sécurisé · Réservé aux utilisateurs autorisés
            </div>
          </form>
          <div className="login-signup-card">
            <div>
              <span className="login-signup-kicker">ESPACE PATIENTE</span>
              <b>Vous êtes patiente ?</b>
            </div>
            <button type="button" onClick={onSignup}>
              Créer mon compte patiente <span aria-hidden="true">↗</span>
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}

function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1 className="page-title">{title}</h1>
        {description && <p className="page-description">{description}</p>}
      </div>
      {action && <div className="page-heading-action">{action}</div>}
    </div>
  );
}

function StatusCard({
  label,
  state,
}: {
  label: string;
  state: { data?: unknown; error?: string };
}) {
  const status = state.error
    ? "Indisponible"
    : state.data
      ? "Opérationnel"
      : "Vérification…";

  const statusClass = state.error
    ? "status-offline"
    : state.data
      ? "status-online"
      : "status-pending";

  return (
    <div className="status-item">
      <span className="status-item-label">{label}</span>
      <span className="status-item-value">
        <span className={`status-indicator ${statusClass}`} />
        {status}
      </span>
    </div>
  );
}

function Home({ user }: { user: User }) {
  const health = useLoad(() => api.health(), 0);
  const readiness = useLoad(() => api.ready(), 0);
  const stats = useLoad<DashboardStats | null>(
    () =>
      user.role === "gynecologue" || user.role === "super_admin"
        ? Promise.resolve(null)
        : api.dashboardStats(),
    user.role,
  );

  const data = stats.data ?? undefined;
if (user.role === "gynecologue") {
  return <GynecologistHome user={user} />;
}

  return (
    <div className="page-stack">
      {user.role !== "super_admin" && (
        <div className="welcome-panel">
          <div>
            <p className="eyebrow text-white/65">VOTRE ESPACE DE TRAVAIL</p>
            <h1 className="mt-3 text-2xl font-bold sm:text-3xl">
              Bonjour {user.first_name}
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/75">
              Bienvenue dans votre espace GYFFAWO. Retrouvez ici vos accès et
              les informations essentielles de la plateforme.
            </p>
          </div>
          <div className="welcome-symbol" aria-hidden="true">
            G
          </div>
        </div>
      )}

      {user.role === "super_admin" ? (
        <section className="superadmin-dashboard">
          <div className="section-heading">
            <div>
              <p className="eyebrow">PILOTAGE DE LA PLATEFORME</p>
              <h2 className="section-title">Administration générale</h2>
              <p className="page-description">
                Gérez les structures, les comptes et la sécurité de GYFFAWO.
              </p>
            </div>
            <span className="admin-role-chip">Super-administration</span>
          </div>

          <div className="superadmin-welcome">
            <div>
              <span className="superadmin-kicker">CENTRE DE CONTRÔLE</span>
              <h2>Bienvenue, {user.first_name}</h2>
              <p>
                Retrouvez les principaux outils de gouvernance et de supervision
                de la plateforme.
              </p>
            </div>
            <div className="superadmin-emblem" aria-hidden="true">
              G
            </div>
          </div>

          <div className="superadmin-shortcuts">
            <Link to="/structures" className="superadmin-shortcut">
              <span className="superadmin-shortcut-icon">▣</span>
              <span className="superadmin-shortcut-content">
                <strong>Structures de santé</strong>
                <small>Gérer le réseau des établissements</small>
              </span>
              <span className="superadmin-shortcut-arrow">→</span>
            </Link>

            <Link to="/utilisateurs" className="superadmin-shortcut">
              <span className="superadmin-shortcut-icon">◎</span>
              <span className="superadmin-shortcut-content">
                <strong>Utilisateurs</strong>
                <small>Comptes, rôles et accès</small>
              </span>
              <span className="superadmin-shortcut-arrow">→</span>
            </Link>

            <Link to="/urgence" className="superadmin-shortcut">
              <span className="superadmin-shortcut-icon">!</span>
              <span className="superadmin-shortcut-content">
                <strong>Accès d'urgence</strong>
                <small>Accès exceptionnels et révocations</small>
              </span>
              <span className="superadmin-shortcut-arrow">→</span>
            </Link>

            <Link to="/audit" className="superadmin-shortcut">
              <span className="superadmin-shortcut-icon">≡</span>
              <span className="superadmin-shortcut-content">
                <strong>Journal d'audit</strong>
                <small>Consulter les événements et opérations</small>
              </span>
              <span className="superadmin-shortcut-arrow">→</span>
            </Link>
          </div>

          <div className="superadmin-security-note">
            <span aria-hidden="true">◈</span>
            <div>
              <strong>Gouvernance et sécurité</strong>
              <p>
                Les opérations sensibles sont soumises aux autorisations du
                serveur et à la journalisation des actions.
              </p>
            </div>
          </div>
        </section>
        ) : user.role === "admin" ? (
  <section className="admin-dashboard">
    <div className="admin-dashboard-heading">
      <div>
        <p className="eyebrow">GESTION DE VOTRE STRUCTURE</p>
        <h2>Administration</h2>
        <p>
          Gérez les comptes et consultez les informations
          administratives de votre structure.
        </p>
      </div>

      <div className="admin-structure-badge">
        <span className="admin-structure-label">VOTRE STRUCTURE</span>
        <strong>{user.structure_name || "Structure non renseignée"}</strong>
      </div>
    </div>

    <div className="admin-dashboard-grid">
      <a href="#/utilisateurs" className="admin-action-card">
        <span className="admin-action-icon">♙</span>
        <span className="admin-action-content">
          <strong>Gestion des utilisateurs</strong>
          <small>Créer et gérer les comptes de votre structure.</small>
        </span>
        <span className="admin-action-arrow">→</span>
      </a>

      <a href="#/structures" className="admin-action-card">
        <span className="admin-action-icon">⌂</span>
        <span className="admin-action-content">
          <strong>Ma structure</strong>
          <small>Consulter les informations de votre établissement.</small>
        </span>
        <span className="admin-action-arrow">→</span>
      </a>

      <a href="#/notifications" className="admin-action-card">
        <span className="admin-action-icon">♧</span>
        <span className="admin-action-content">
          <strong>Notifications</strong>
          <small>Consulter les informations et alertes reçues.</small>
        </span>
        <span className="admin-action-arrow">→</span>
      </a>

      <a href="#/audit" className="admin-action-card">
        <span className="admin-action-icon">◷</span>
        <span className="admin-action-content">
          <strong>Journal d’activité</strong>
          <small>Consulter les événements enregistrés sur la plateforme.</small>
        </span>
        <span className="admin-action-arrow">→</span>
      </a>
    </div>

    <div className="admin-scope-note">
      <span className="admin-scope-icon">ⓘ</span>
      <div>
        <strong>Votre périmètre d’administration</strong>
        <p>
          Vous gérez les comptes et les informations administratives
          de votre structure. Les dossiers médicaux restent réservés
          aux professionnels de santé autorisés.
        </p>
      </div>
    </div>
  </section>
      ) : isClinician(user) ? (
        <>
          <section>
            <div className="section-heading">
              <div>
                <p className="eyebrow">VUE D'ENSEMBLE</p>
                <h2 className="section-title">Activité de la structure</h2>
                {data && (
                  <p className="mt-1 text-xs text-muted">
                    Du {new Date(data.period.from).toLocaleDateString("fr-FR")}
                    {" au "}
                    {new Date(data.period.to).toLocaleDateString("fr-FR")}
                  </p>
                )}
              </div>
            </div>

            {stats.error ? (
              <div className="state-card">
                <div>
                  <p className="font-semibold">Statistiques indisponibles</p>
                  <p className="mt-1 text-sm text-muted">{stats.error}</p>
                  <button
                    type="button"
                    className="mt-3 text-sm font-semibold"
                    onClick={stats.retry}
                  >
                    Réessayer
                  </button>
                </div>
              </div>
            ) : !data ? (
              <div className="state-card">
                <p className="text-sm text-muted">
                  Chargement des statistiques…
                </p>
              </div>
            ) : (
              <>
                <div className="dashboard-overview-note">
                  <span className="dashboard-overview-mark" aria-hidden="true">
                    ▦
                  </span>
                  <span>
                    <strong>Activité enregistrée</strong>
                    <small>
                      Indicateurs calculés par la plateforme sur la période
                      affichée.
                    </small>
                  </span>
                </div>
                <div className="dashboard-stats-grid">
                  <div className="dashboard-stat-card stat-consultations">
                    <span className="dashboard-stat-label">
                      Consultations validées
                    </span>
                    <strong className="dashboard-stat-value">
                      {data.consultations.validated}
                    </strong>
                  </div>

                  <div className="dashboard-stat-card stat-alerts">
                    <span className="dashboard-stat-label">
                      Alertes actives
                    </span>
                    <strong className="dashboard-stat-value">
                      {data.alerts.open}
                    </strong>
                  </div>

                  <div className="dashboard-stat-card stat-teleexpertise">
                    <span className="dashboard-stat-label">
                      Téléexpertises soumises
                    </span>
                    <strong className="dashboard-stat-value">
                      {data.teleexpertise.submitted}
                    </strong>
                  </div>

                  <div className="dashboard-stat-card stat-referrals">
                    <span className="dashboard-stat-label">
                      Références enregistrées
                    </span>
                    <strong className="dashboard-stat-value">
                      {data.referrals.total}
                    </strong>
                  </div>
                </div>

                <div className="dashboard-details-grid">
                  <div className="dashboard-detail-card">
                    <h3>Types de consultations</h3>
                    {Object.entries(data.consultations.by_kind).length === 0 ? (
                      <p className="text-sm text-muted">Aucune consultation.</p>
                    ) : (
                      Object.entries(data.consultations.by_kind).map(
                        ([kind, count]) => (
                          <div className="dashboard-detail-row" key={kind}>
                            <span>
                              {{
                                prenatal: "Prénatale",
                                gynecological: "Gynécologique",
                                postnatal: "Postnatale",
                                other: "Autre",
                              }[kind] ?? kind}
                            </span>
                            <strong>{count}</strong>
                          </div>
                        ),
                      )
                    )}
                  </div>

                  <div className="dashboard-detail-card">
                    <h3>Alertes par niveau</h3>
                    {Object.entries(data.alerts.by_severity).length === 0 ? (
                      <p className="text-sm text-muted">Aucune alerte.</p>
                    ) : (
                      Object.entries(data.alerts.by_severity).map(
                        ([severity, count]) => (
                          <div className="dashboard-detail-row" key={severity}>
                            <span>
                              {{
                                info: "Information",
                                warning: "Attention",
                                critical: "Critique",
                              }[severity] ?? severity}
                            </span>
                            <strong>{count}</strong>
                          </div>
                        ),
                      )
                    )}
                  </div>
                </div>
              </>
            )}
          </section>

          <section>
            <div className="section-heading">
              <div>
                <p className="eyebrow">ACCÈS RAPIDES</p>
                <h2 className="section-title">Gestion des patientes</h2>
              </div>
            </div>
            <div className="quick-grid">
              <Link to="/rendez-vous" className="quick-card">
                <span className="quick-icon">03</span>
                <span className="font-semibold">Gérer les rendez-vous</span>
                <span className="text-sm text-muted">
                  Consulter les demandes et le calendrier
                </span>
                <span className="quick-arrow">→</span>
              </Link>
              <Link to="/teleexpertise" className="quick-card">
                <span className="quick-icon">04</span>
                <span className="font-semibold">Téléexpertise</span>
                <span className="text-sm text-muted">
                  Suivre les demandes d’avis spécialisé
                </span>
                <span className="quick-arrow">→</span>
              </Link>
              <Link to="/patientes" className="quick-card">
                <span className="quick-icon">01</span>
                <span className="font-semibold">Consulter les patientes</span>
                <span className="text-sm text-muted">
                  Accéder aux dossiers enregistrés
                </span>
                <span className="quick-arrow">→</span>
              </Link>
              <Link to="/patientes/nouvelle" className="quick-card">
                <span className="quick-icon">02</span>
                <span className="font-semibold">Créer un dossier</span>
                <span className="text-sm text-muted">
                  Enregistrer une nouvelle patiente
                </span>
                <span className="quick-arrow">→</span>
              </Link>
            </div>
          </section>
        </>
      ) : (
        <div className="state-card">
          <div>
            <p className="font-semibold">Espace en préparation</p>
            <p className="mt-1 text-sm text-muted">
              Votre rôle ne donne pas accès aux dossiers des patientes. Les
              fonctionnalités de votre espace ne sont pas encore disponibles.
            </p>
          </div>
        </div>
      )}

      <section className="platform-status">
        <span className="platform-status-title">État de la plateforme</span>
        <div className="status-grid">
          <StatusCard label="API" state={health} />
          <StatusCard label="Base de données" state={readiness} />
        </div>
      </section>
    </div>
  );
}

function Patients() {
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const result = useLoad(() => api.patients(page), page);

  const rows = result.data?.results.filter((patient) =>
    `${patient.first_name} ${patient.last_name} ${patient.record_number} ${patient.locality}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );

  return (
    <div className="page-stack">
      <PageHeading
        eyebrow="DOSSIERS MÉDICAUX"
        title="Patientes"
        description="Consultez et retrouvez les dossiers enregistrés dans votre structure."
        action={
          <Link className="btn btn-primary" to="/patientes/nouvelle">
            <span aria-hidden="true">＋</span> Nouveau dossier
          </Link>
        }
      />

      <section className="content-card">
        <div className="list-toolbar">
          <div>
            <h2 className="font-semibold">Liste des dossiers</h2>
            <p className="mt-1 text-sm text-muted">
              {result.data
                ? `${result.data.count} dossier(s) au total`
                : "Dossiers de votre structure"}
            </p>
          </div>
          <div className="search-wrap">
            <span aria-hidden="true">⌕</span>
            <input
              aria-label="Rechercher sur cette page"
              className="search-input"
              placeholder="Nom, numéro, localité…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        </div>

        {result.error ? (
          <Failure text={result.error} retry={result.retry} />
        ) : !rows ? (
          <Loading />
        ) : rows.length === 0 ? (
          <div className="empty-state">
            <span className="empty-icon">⌕</span>
            <p className="font-semibold">Aucun dossier trouvé</p>
            <p className="mt-1 text-sm text-muted">
              {query
                ? "Essayez avec un autre terme de recherche."
                : "Aucune patiente n’est encore enregistrée sur cette page."}
            </p>
          </div>
        ) : (
          <>
            <div className="patient-table-wrap">
              <table className="patient-table">
                <thead>
                  <tr>
                    <th>Patiente</th>
                    <th>Numéro de dossier</th>
                    <th>Localité</th>
                    <th className="text-right">Détail</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((patient) => (
                    <tr key={patient.id}>
                      <td>
                        <div className="patient-identity">
                          <div className="patient-avatar">
                            {patient.first_name.charAt(0).toUpperCase()}
                            {patient.last_name.charAt(0).toUpperCase()}
                          </div>

                          <div className="patient-identity-info">
                            <Link
                              to={`/patientes/${patient.id}`}
                              className="patient-name"
                            >
                              {patient.first_name} {patient.last_name}
                            </Link>
                            <span className="patient-subtitle">
                              Dossier patiente
                            </span>
                          </div>
                        </div>
                      </td>

                      <td>
                        <span className="record-number">
                          {patient.record_number}
                        </span>
                      </td>
                      <td>{patient.locality || "Non renseignée"}</td>
                      <td className="text-right">
                        <Link
                          className="table-link"
                          to={`/patientes/${patient.id}`}
                        >
                          Consulter →
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pagination">
              <span className="pagination-info">
                Affichage de <strong>{(page - 1) * 25 + 1}</strong> à{" "}
                <strong>{Math.min(page * 25, result.data?.count ?? 0)}</strong>{" "}
                sur <strong>{result.data?.count ?? 0}</strong> dossiers
              </span>
              <div className="flex gap-2">
                <button
                  className="btn btn-secondary"
                  disabled={!result.data?.previous}
                  onClick={() => setPage((value) => Math.max(1, value - 1))}
                >
                  Précédent
                </button>
                <button
                  className="btn btn-secondary"
                  disabled={!result.data?.next}
                  onClick={() => setPage((value) => value + 1)}
                >
                  Suivant
                </button>
              </div>
            </div>
          </>
        )}
      </section>
      <p className="text-xs text-muted">
        La recherche actuelle porte uniquement sur les dossiers de la page
        affichée.
      </p>
    </div>
  );
}

function NewPatientForm() {
  const navigate = useNavigate();
  const [id] = useState(() => crypto.randomUUID());

  const form = useSubmit(async (values) => {
    const patient = await api.createPatient({
      id,
      record_number: values.record_number,
      first_name: values.first_name,
      last_name: values.last_name,
      birth_date: values.birth_date || null,
      phone: values.phone,
      locality: values.locality,
    });
    navigate(`/patientes/${patient.id}`);
  });

  return (
    <div className="page-stack">
      <PageHeading
        eyebrow="DOSSIERS MÉDICAUX"
        title="Nouveau dossier"
        description="Renseignez les informations administratives de la patiente."
      />

      <form onSubmit={form.submit} className="content-card form-card">
        <div className="form-section-heading">
          <span className="form-section-number">01</span>
          <div>
            <h2 className="font-semibold">Identité de la patiente</h2>
            <p className="mt-1 text-sm text-muted">
              Les champs marqués d’un astérisque sont obligatoires.
            </p>
          </div>
        </div>

        <div className="form-grid">
          <Input
            label="Prénom"
            name="first_name"
            required
            maxLength={100}
            placeholder="Ex. : Awa"
          />

          <Input
            label="Nom"
            name="last_name"
            required
            maxLength={100}
            placeholder="Ex. : Diop"
          />

          <Input
            label="Numéro de dossier"
            name="record_number"
            required
            maxLength={50}
            placeholder="Ex. : DOS-001"
          />

          <Input
            label="Date de naissance (facultatif)"
            name="birth_date"
            type="date"
          />

          <Input
            label="Téléphone (facultatif)"
            name="phone"
            type="tel"
            maxLength={30}
            placeholder="Ex. : +221 77 000 00 00"
          />

          <Input
            label="Localité ou village (facultatif)"
            name="locality"
            maxLength={150}
            placeholder="Ex. : Rufisque"
          />
        </div>

        {form.error && <Failure text={form.error} />}

        <div className="form-actions">
          <Link to="/patientes" className="btn btn-secondary">
            Annuler
          </Link>
          <button className="btn btn-primary" disabled={form.busy}>
            {form.busy ? "Enregistrement…" : "Enregistrer le dossier"}
            {!form.busy && <span aria-hidden="true">→</span>}
          </button>
        </div>
      </form>
    </div>
  );
}

function Detail() {
  const { id = "" } = useParams();
  const result = useLoad(() => api.patient(id), id);
  const medical = useLoad(() => api.patientRecord(id), id);
  const pregnancies = useLoad(() => api.pregnancies(id), id);
  const consultations = useLoad(() => api.consultations(id), id);
  const vitalSigns = useLoad(() => api.vitalSigns(id), id);
  const examResults = useLoad(() => api.examResults(id), id);
  const [showExamForm, setShowExamForm] = useState(false);
  const [showVitalSignsForm, setShowVitalSignsForm] = useState(false);

  const [showConsultationForm, setShowConsultationForm] = useState(false);
  const [editingConsultation, setEditingConsultation] =
    useState<Consultation | null>(null);
  const [validatingId, setValidatingId] = useState("");
  const [consultationActionError, setConsultationActionError] = useState("");

  const ongoingPregnancy =
    pregnancies.data?.results.find((item) => item.state === "ongoing") ?? null;

  const [showPregnancyForm, setShowPregnancyForm] = useState(false);

  const pregnancyForm = useSubmit(async (values) => {
    const changes = {
      last_menstrual_period: values.last_menstrual_period || null,
      estimated_due_date: values.estimated_due_date || null,
      gravidity: values.gravidity ? Number(values.gravidity) : null,
      parity: values.parity ? Number(values.parity) : null,
      notes: values.notes || "",
    };

    if (ongoingPregnancy) {
      await api.updatePregnancy(
        ongoingPregnancy.id,
        ongoingPregnancy.version,
        changes,
      );
    } else {
      await api.createPregnancy({
        id: crypto.randomUUID(),
        patient: id,
        state: "ongoing",
        ...changes,
      });
    }

    setShowPregnancyForm(false);
    medical.retry();
    pregnancies.retry();
  });

  const consultationForm = useSubmit(async (values) => {
    const changes = {
      kind: values.kind as "prenatal" | "gynecological" | "postnatal" | "other",
      pregnancy: ongoingPregnancy?.id ?? null,
      occurred_at: new Date(values.occurred_at).toISOString(),
      reason: values.reason || "",
      history: values.history || "",
      symptoms: values.symptoms || "",
      examination: values.examination || "",
      assessment: values.assessment || "",
      plan: values.plan || "",
    };

    if (editingConsultation) {
      await api.updateConsultation(
        editingConsultation.id,
        editingConsultation.version,
        changes,
      );
    } else {
      await api.createConsultation({
        id: crypto.randomUUID(),
        patient: id,
        ...changes,
      });
    }

    setShowConsultationForm(false);
    setEditingConsultation(null);
    consultations.retry();
    medical.retry();
  });

  const vitalSignsForm = useSubmit(async (values) => {
    const numericValue = (value: string) =>
      value.trim() === "" ? null : Number(value);

    await api.createVitalSigns({
      id: crypto.randomUUID(),
      patient: id,
      consultation: null,
      measured_at: new Date(values.measured_at).toISOString(),
      systolic_bp: numericValue(values.systolic_bp),
      diastolic_bp: numericValue(values.diastolic_bp),
      pulse: numericValue(values.pulse),
      temperature_c: numericValue(values.temperature_c),
      weight_kg: numericValue(values.weight_kg),
      height_cm: numericValue(values.height_cm),
      fundal_height_cm: numericValue(values.fundal_height_cm),
      fetal_heart_rate: numericValue(values.fetal_heart_rate),
      notes: values.notes || "",
    });

    setShowVitalSignsForm(false);
    vitalSigns.retry();
    medical.retry();
  });

  const examForm = useSubmit(async (values) => {
    await api.createExamResult({
      id: crypto.randomUUID(),
      patient: id,
      consultation: values.consultation || null,
      category: values.category as ExamResult["category"],
      name: values.name.trim(),
      performed_on: values.performed_on || null,
      result: values.result || "",
      document: null,
    });

    setShowExamForm(false);
    examResults.retry();
    medical.retry();
  });

  async function validateConsultation(consultation: Consultation) {
    setValidatingId(consultation.id);
    setConsultationActionError("");

    try {
      await api.validateConsultation(consultation.id, consultation.version);
      consultations.retry();
      medical.retry();
    } catch (error) {
      setConsultationActionError(
        error instanceof Error ? error.message : "La validation a échoué.",
      );
    } finally {
      setValidatingId("");
    }
  }

  if (result.error) return <Failure text={result.error} retry={result.retry} />;
  if (!result.data) return <Loading />;

  const patient = result.data;
  const record = medical.data;

  const initials =
    `${patient.first_name?.charAt(0) ?? ""}${patient.last_name?.charAt(0) ?? ""}`.toUpperCase();

  const birthDate = patient.birth_date
    ? new Date(`${patient.birth_date}T00:00:00`).toLocaleDateString("fr-FR")
    : "Non renseignée";

  const createdDate = patient.created_at
    ? new Date(patient.created_at).toLocaleDateString("fr-FR")
    : "Non renseignée";

  return (
    <div className="page-stack">
      <Link to="/patientes" className="back-link">
        ← Retour à la liste des patientes
      </Link>

      <PageHeading
        eyebrow="DOSSIER PATIENTE"
        title="Fiche administrative"
        description="Consultez les informations d'identification et les coordonnées de la patiente."
      />

      <section id="patient-admin" className="content-card patient-profile-card">
        <div className="patient-profile-header">
          <div className="patient-profile-avatar">{initials}</div>

          <div className="patient-profile-identity">
            <span className="profile-label">DOSSIER PATIENTE</span>
            <h2>
              {patient.first_name} {patient.last_name}
            </h2>
            <span className="record-number">N° {patient.record_number}</span>
          </div>

          <div className="patient-profile-actions">
            <div className="patient-profile-date">
              <span>Enregistrée le</span>
              <strong>{createdDate}</strong>
            </div>

            {patient.phone && (
              <a
                href={`tel:${patient.phone.replace(/[^\d+]/g, "")}`}
                className="btn btn-primary"
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.79a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.89.34 1.83.58 2.79.7a2 2 0 0 1 1.74 2.03z" />
                </svg>
                Appeler
              </a>
            )}
          </div>
        </div>

        <div className="patient-profile-content">
          <div className="profile-section-heading">
            <span className="profile-section-icon">01</span>
            <div>
              <h3>Identité et coordonnées</h3>
              <p>Informations administratives de la patiente</p>
            </div>
          </div>

          <dl className="detail-grid">
            <div className="detail-item">
              <dt>Prénom</dt>
              <dd>{patient.first_name}</dd>
            </div>

            <div className="detail-item">
              <dt>Nom</dt>
              <dd>{patient.last_name}</dd>
            </div>

            <div className="detail-item">
              <dt>Date de naissance</dt>
              <dd className={!patient.birth_date ? "detail-value-empty" : ""}>
                {birthDate}
              </dd>
            </div>

            <div className="detail-item">
              <dt>Téléphone</dt>
              <dd className={!patient.phone ? "detail-value-empty" : ""}>
                {patient.phone || "Non renseigné"}
              </dd>
            </div>

            <div className="detail-item">
              <dt>Localité / Village</dt>
              <dd className={!patient.locality ? "detail-value-empty" : ""}>
                {patient.locality || "Non renseignée"}
              </dd>
            </div>

            <div className="detail-item">
              <dt>Numéro de dossier</dt>
              <dd>{patient.record_number}</dd>
            </div>
          </dl>
        </div>

        <div className="patient-profile-footer">
          <span className="profile-footer-dot" />
          Informations administratives de la patiente
        </div>
      </section>

      <nav
        className="patient-section-nav"
        aria-label="Sections du dossier patiente"
      >
        <span className="patient-section-nav-label">Accès direct</span>
        <button
          type="button"
          onClick={() =>
            document
              .getElementById("patient-admin")
              ?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
        >
          Identité
        </button>
        <button
          type="button"
          onClick={() =>
            document
              .getElementById("medical-profile")
              ?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
        >
          Profil médical
        </button>
        <button
          type="button"
          onClick={() =>
            document
              .getElementById("pregnancy")
              ?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
        >
          Grossesse
        </button>
        <button
          type="button"
          onClick={() =>
            document
              .getElementById("consultations")
              ?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
        >
          Consultations
        </button>
        <button
          type="button"
          onClick={() =>
            document
              .getElementById("antecedents")
              ?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
        >
          Antécédents
        </button>
        <button
          type="button"
          onClick={() =>
            document
              .getElementById("vital-signs")
              ?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
        >
          Constantes
        </button>
        <button
          type="button"
          onClick={() =>
            document
              .getElementById("exams")
              ?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
        >
          Examens
        </button>
        <button
          type="button"
          onClick={() =>
            document
              .getElementById("prescriptions")
              ?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
        >
          Prescriptions
        </button>
        <button
          type="button"
          onClick={() =>
            document
              .getElementById("referrals")
              ?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
        >
          Orientations
        </button>
        <button
          type="button"
          onClick={() =>
            document
              .getElementById("alerts")
              ?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
        >
          Alertes
        </button>
        <button
          type="button"
          onClick={() =>
            document
              .getElementById("documents")
              ?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
        >
          Documents
        </button>
        <button
          type="button"
          onClick={() =>
            document
              .getElementById("portal-link")
              ?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
        >
          Accès patiente
        </button>
      </nav>

      {medical.error && <Failure text={medical.error} retry={medical.retry} />}

      {record && (
        <>
          <section id="medical-profile" className="medical-section">
            <div className="profile-section-heading">
              <span className="profile-section-icon">02</span>
              <div>
                <h3>Profil médical</h3>
                <p>Informations médicales générales</p>
              </div>
            </div>

            {record.medical_profile ? (
              <dl className="detail-grid">
                <div className="detail-item">
                  <dt>Groupe sanguin</dt>
                  <dd>
                    {record.medical_profile.blood_group || "Non renseigné"}
                  </dd>
                </div>
                <div className="detail-item">
                  <dt>Rhésus</dt>
                  <dd>{record.medical_profile.rhesus || "Non renseigné"}</dd>
                </div>
                <div className="detail-item">
                  <dt>Allergies</dt>
                  <dd>
                    {record.medical_profile.allergies || "Aucune information"}
                  </dd>
                </div>
                <div className="detail-item">
                  <dt>Maladies chroniques</dt>
                  <dd>
                    {record.medical_profile.chronic_conditions ||
                      "Aucune information"}
                  </dd>
                </div>
                <div className="detail-item">
                  <dt>Notes</dt>
                  <dd>{record.medical_profile.notes || "Aucune note"}</dd>
                </div>
              </dl>
            ) : (
              <div className="medical-empty-state">
                <div className="medical-empty-icon">+</div>
                <div>
                  <strong>Profil médical non renseigné</strong>
                  <p>
                    Aucune information médicale générale n'a encore été
                    enregistrée pour cette patiente.
                  </p>
                </div>
              </div>
            )}
          </section>

          <section id="pregnancy" className="medical-section">
            <div className="profile-section-heading">
              <span className="profile-section-icon">03</span>
              <div>
                <h3>Grossesse en cours</h3>
                <p>Informations de suivi obstétrical</p>
              </div>
            </div>

            {pregnancies.error ? (
              <Failure text={pregnancies.error} retry={pregnancies.retry} />
            ) : !pregnancies.data ? (
              <Loading />
            ) : (
              <>
                {ongoingPregnancy ? (
                  <>
                    <dl className="detail-grid">
                      <div className="detail-item">
                        <dt>Dernières règles</dt>
                        <dd>
                          {ongoingPregnancy.last_menstrual_period ||
                            "Non renseignées"}
                        </dd>
                      </div>
                      <div className="detail-item">
                        <dt>Date prévue d'accouchement</dt>
                        <dd>
                          {ongoingPregnancy.estimated_due_date ||
                            "Non renseignée"}
                        </dd>
                      </div>
                      <div className="detail-item">
                        <dt>Gestité</dt>
                        <dd>
                          {ongoingPregnancy.gravidity ?? "Non renseignée"}
                        </dd>
                      </div>
                      <div className="detail-item">
                        <dt>Parité</dt>
                        <dd>{ongoingPregnancy.parity ?? "Non renseignée"}</dd>
                      </div>
                      <div className="detail-item">
                        <dt>Notes</dt>
                        <dd>{ongoingPregnancy.notes || "Aucune note"}</dd>
                      </div>
                    </dl>

                    {!showPregnancyForm && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => setShowPregnancyForm(true)}
                      >
                        Modifier les informations
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <div className="medical-empty-state">
                      <div className="medical-empty-icon">♡</div>
                      <div>
                        <strong>Aucune grossesse en cours</strong>
                        <p>
                          Aucun suivi de grossesse actif n'est associé à ce
                          dossier.
                        </p>
                      </div>
                    </div>

                    {!showPregnancyForm && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => setShowPregnancyForm(true)}
                      >
                        + Enregistrer une grossesse
                      </button>
                    )}
                  </>
                )}

                {showPregnancyForm && (
                  <form
                    onSubmit={pregnancyForm.submit}
                    className="content-card form-card"
                  >
                    <div className="form-grid">
                      <Input
                        label="Date des dernières règles"
                        name="last_menstrual_period"
                        type="date"
                        defaultValue={
                          ongoingPregnancy?.last_menstrual_period ?? ""
                        }
                      />
                      <Input
                        label="Date prévue d'accouchement"
                        name="estimated_due_date"
                        type="date"
                        defaultValue={
                          ongoingPregnancy?.estimated_due_date ?? ""
                        }
                      />
                      <Input
                        label="Gestité"
                        name="gravidity"
                        type="number"
                        defaultValue={ongoingPregnancy?.gravidity ?? ""}
                      />
                      <Input
                        label="Parité"
                        name="parity"
                        type="number"
                        defaultValue={ongoingPregnancy?.parity ?? ""}
                      />
                      <Input
                        label="Notes"
                        name="notes"
                        placeholder="Observations complémentaires"
                        defaultValue={ongoingPregnancy?.notes ?? ""}
                      />
                    </div>

                    {pregnancyForm.error && (
                      <Failure text={pregnancyForm.error} />
                    )}

                    <div className="form-actions">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => setShowPregnancyForm(false)}
                      >
                        Annuler
                      </button>
                      <button
                        className="btn btn-primary"
                        disabled={pregnancyForm.busy}
                      >
                        {pregnancyForm.busy
                          ? "Enregistrement…"
                          : ongoingPregnancy
                            ? "Enregistrer les modifications"
                            : "Enregistrer"}
                      </button>
                    </div>
                  </form>
                )}
              </>
            )}
          </section>

          <section id="consultations" className="medical-section">
            <div className="profile-section-heading">
              <span className="profile-section-icon">04</span>
              <div>
                <h3>Consultations</h3>
                <p>
                  Création, suivi et validation des consultations de la patiente
                </p>
              </div>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setEditingConsultation(null);
                setShowConsultationForm((value) => !value);
                setConsultationActionError("");
              }}
            >
              {showConsultationForm
                ? "Fermer le formulaire"
                : "+ Nouvelle consultation"}
            </button>

            {showConsultationForm && (
              <form className="form-card" onSubmit={consultationForm.submit}>
                <div className="form-section-heading">
                  <div>
                    <h4>
                      {editingConsultation
                        ? "Modifier le brouillon"
                        : "Nouvelle consultation"}
                    </h4>
                    <p>Les informations seront enregistrées en brouillon.</p>
                  </div>
                </div>

                <div className="form-grid">
                  <label className="form-label">
                    <span>Type de consultation *</span>
                    <select
                      className="field"
                      name="kind"
                      defaultValue={editingConsultation?.kind ?? "prenatal"}
                      required
                    >
                      <option value="prenatal">Consultation prénatale</option>
                      <option value="gynecological">
                        Consultation gynécologique
                      </option>
                      <option value="postnatal">Consultation postnatale</option>
                      <option value="other">Autre consultation</option>
                    </select>
                  </label>

                  <Input
                    label="Date et heure *"
                    name="occurred_at"
                    type="datetime-local"
                    required
                    defaultValue={
                      editingConsultation
                        ? new Date(editingConsultation.occurred_at)
                            .toISOString()
                            .slice(0, 16)
                        : new Date().toISOString().slice(0, 16)
                    }
                  />
                </div>

                {ongoingPregnancy && (
                  <p className="form-hint">
                    Cette consultation sera associée à la grossesse en cours.
                  </p>
                )}

                <div className="form-grid">
                  <label className="form-label">
                    <span>Motif de consultation</span>
                    <textarea
                      className="field"
                      name="reason"
                      rows={3}
                      defaultValue={editingConsultation?.reason ?? ""}
                    />
                  </label>

                  <label className="form-label">
                    <span>Antécédents et historique</span>
                    <textarea
                      className="field"
                      name="history"
                      rows={3}
                      defaultValue={editingConsultation?.history ?? ""}
                    />
                  </label>

                  <label className="form-label">
                    <span>Symptômes rapportés</span>
                    <textarea
                      className="field"
                      name="symptoms"
                      rows={3}
                      defaultValue={editingConsultation?.symptoms ?? ""}
                    />
                  </label>

                  <label className="form-label">
                    <span>Examen clinique</span>
                    <textarea
                      className="field"
                      name="examination"
                      rows={3}
                      defaultValue={editingConsultation?.examination ?? ""}
                    />
                  </label>

                  <label className="form-label">
                    <span>Évaluation clinique</span>
                    <textarea
                      className="field"
                      name="assessment"
                      rows={3}
                      defaultValue={editingConsultation?.assessment ?? ""}
                    />
                  </label>

                  <label className="form-label">
                    <span>Conduite à tenir</span>
                    <textarea
                      className="field"
                      name="plan"
                      rows={3}
                      defaultValue={editingConsultation?.plan ?? ""}
                    />
                  </label>
                </div>

                {consultationForm.error && (
                  <p className="form-error">{consultationForm.error}</p>
                )}

                <div className="form-actions">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => {
                      setShowConsultationForm(false);
                      setEditingConsultation(null);
                    }}
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={consultationForm.busy}
                  >
                    {consultationForm.busy
                      ? "Enregistrement..."
                      : "Enregistrer le brouillon"}
                  </button>
                </div>
              </form>
            )}

            {consultationActionError && (
              <p className="form-error">{consultationActionError}</p>
            )}

            {consultations.error ? (
              <div className="medical-empty-state">
                <div>
                  <strong>Impossible de charger les consultations</strong>
                  <p>{consultations.error}</p>
                  <button
                    className="btn btn-secondary"
                    onClick={consultations.retry}
                  >
                    Réessayer
                  </button>
                </div>
              </div>
            ) : !consultations.data ? (
              <p className="form-hint">Chargement des consultations...</p>
            ) : consultations.data.results.length > 0 ? (
              <div className="medical-list">
                {consultations.data.results.map((consultation) => (
                  <div className="medical-list-item" key={consultation.id}>
                    <div>
                      <strong>
                        {new Date(consultation.occurred_at).toLocaleString(
                          "fr-FR",
                        )}
                      </strong>
                      <span>
                        {
                          {
                            prenatal: "Consultation prénatale",
                            gynecological: "Consultation gynécologique",
                            postnatal: "Consultation postnatale",
                            other: "Autre consultation",
                          }[consultation.kind]
                        }
                      </span>
                    </div>

                    <dl className="detail-grid">
                      <div className="detail-item">
                        <dt>Statut</dt>
                        <dd>
                          {
                            {
                              draft: "Brouillon",
                              validated: "Validée",
                              entered_in_error: "En erreur",
                            }[consultation.status]
                          }
                        </dd>
                      </div>
                      <div className="detail-item">
                        <dt>Motif</dt>
                        <dd>{consultation.reason || "Non renseigné"}</dd>
                      </div>
                      <div className="detail-item">
                        <dt>Symptômes</dt>
                        <dd>{consultation.symptoms || "Non renseignés"}</dd>
                      </div>
                      <div className="detail-item">
                        <dt>Examen clinique</dt>
                        <dd>{consultation.examination || "Non renseigné"}</dd>
                      </div>
                      <div className="detail-item">
                        <dt>Évaluation</dt>
                        <dd>{consultation.assessment || "Non renseignée"}</dd>
                      </div>
                      <div className="detail-item">
                        <dt>Conduite à tenir</dt>
                        <dd>{consultation.plan || "Non renseignée"}</dd>
                      </div>
                    </dl>

                    {consultation.status === "draft" && (
                      <div className="form-actions">
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => {
                            setEditingConsultation(consultation);
                            setShowConsultationForm(true);
                            setConsultationActionError("");
                          }}
                        >
                          Modifier le brouillon
                        </button>

                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={validatingId === consultation.id}
                          onClick={() => validateConsultation(consultation)}
                        >
                          {validatingId === consultation.id
                            ? "Validation..."
                            : "Valider la consultation"}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="medical-empty-state">
                <div className="medical-empty-icon">+</div>
                <div>
                  <strong>Aucune consultation enregistrée</strong>
                  <p>Les consultations créées apparaîtront ici.</p>
                </div>
              </div>
            )}
          </section>

          <section id="antecedents" className="medical-section">
            <div className="profile-section-heading">
              <span className="profile-section-icon">05</span>
              <div>
                <h3>Antécédents médicaux</h3>
                <p>Historique médical et obstétrical de la patiente</p>
              </div>
            </div>

            {record.antecedents.length > 0 ? (
              <div className="medical-list">
                {record.antecedents.map((item) => (
                  <div className="medical-list-item" key={item.id}>
                    <div>
                      <strong>{item.label}</strong>
                      <span>{item.category}</span>
                    </div>
                    <p>{item.details || "Aucun détail complémentaire."}</p>
                    {item.onset_date && (
                      <small>
                        Date :{" "}
                        {new Date(
                          `${item.onset_date}T00:00:00`,
                        ).toLocaleDateString("fr-FR")}
                      </small>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="medical-empty-state">
                <div className="medical-empty-icon">+</div>
                <div>
                  <strong>Aucun antécédent enregistré</strong>
                  <p>
                    L'historique médical de cette patiente n'a pas encore été
                    renseigné.
                  </p>
                </div>
              </div>
            )}
          </section>
          <section id="vital-signs" className="medical-section">
            <div className="profile-section-heading">
              <span className="profile-section-icon">06</span>
              <div>
                <h3>Constantes vitales</h3>
                <p>Mesures et paramètres enregistrés dans le dossier</p>
              </div>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setShowVitalSignsForm((value) => !value)}
            >
              {showVitalSignsForm
                ? "Fermer le formulaire"
                : "+ Enregistrer des constantes"}
            </button>

            {showVitalSignsForm && (
              <form className="form-card" onSubmit={vitalSignsForm.submit}>
                <div className="form-section-heading">
                  <div>
                    <h3>Nouvelle mesure</h3>
                    <p>
                      Renseignez uniquement les paramètres effectivement
                      mesurés.
                    </p>
                  </div>
                </div>

                <div className="form-grid">
                  <Input
                    label="Date et heure de mesure"
                    name="measured_at"
                    type="datetime-local"
                    required
                    defaultValue={new Date(
                      Date.now() - new Date().getTimezoneOffset() * 60000,
                    )
                      .toISOString()
                      .slice(0, 16)}
                  />

                  <Input
                    label="Tension systolique (mmHg)"
                    name="systolic_bp"
                    type="number"
                    placeholder="Ex. : 120"
                  />

                  <Input
                    label="Tension diastolique (mmHg)"
                    name="diastolic_bp"
                    type="number"
                    placeholder="Ex. : 80"
                  />

                  <Input
                    label="Pouls (bpm)"
                    name="pulse"
                    type="number"
                    placeholder="Fréquence cardiaque"
                  />

                  <Input
                    label="Température (°C)"
                    name="temperature_c"
                    type="number"
                    placeholder="Ex. : 36.5"
                    step="0.1"
                  />

                  <Input
                    label="Poids (kg)"
                    name="weight_kg"
                    type="number"
                    placeholder="Poids mesuré"
                    step="0.1"
                  />

                  <Input
                    label="Taille (cm)"
                    name="height_cm"
                    type="number"
                    placeholder="Taille mesurée"
                    step="0.1"
                  />

                  <Input
                    label="Hauteur utérine (cm)"
                    name="fundal_height_cm"
                    type="number"
                    placeholder="Si mesurée"
                    step="0.1"
                  />

                  <Input
                    label="Rythme cardiaque fœtal (bpm)"
                    name="fetal_heart_rate"
                    type="number"
                    placeholder="Si mesuré"
                  />
                </div>

                <label className="form-label">
                  <span>Notes complémentaires</span>
                  <textarea
                    className="field"
                    name="notes"
                    rows={3}
                    placeholder="Observations liées aux mesures..."
                  />
                </label>

                {vitalSignsForm.error && (
                  <p className="form-error">{vitalSignsForm.error}</p>
                )}

                <div className="form-actions">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setShowVitalSignsForm(false)}
                    disabled={vitalSignsForm.busy}
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={vitalSignsForm.busy}
                  >
                    {vitalSignsForm.busy
                      ? "Enregistrement..."
                      : "Enregistrer les mesures"}
                  </button>
                </div>
              </form>
            )}

            {vitalSigns.error ? (
              <div className="medical-empty-state">
                <div>
                  <strong>Impossible de charger les constantes</strong>
                  <p>{vitalSigns.error}</p>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={vitalSigns.retry}
                  >
                    Réessayer
                  </button>
                </div>
              </div>
            ) : vitalSigns.data ? (
              vitalSigns.data.results.length > 0 ? (
                <div className="medical-list">
                  {vitalSigns.data.results.map((vital) => (
                    <div className="medical-list-item" key={vital.id}>
                      <strong>
                        {new Date(vital.measured_at).toLocaleString("fr-FR")}
                      </strong>

                      {vital.status === "entered_in_error" && (
                        <span className="text-muted">
                          Saisie signalée comme erronée
                        </span>
                      )}

                      <dl className="detail-grid">
                        <div className="detail-item">
                          <dt>Tension artérielle</dt>
                          <dd>
                            {vital.systolic_bp != null &&
                            vital.diastolic_bp != null
                              ? `${vital.systolic_bp}/${vital.diastolic_bp} mmHg`
                              : "Non renseignée"}
                          </dd>
                        </div>

                        <div className="detail-item">
                          <dt>Pouls</dt>
                          <dd>
                            {vital.pulse != null
                              ? `${vital.pulse} bpm`
                              : "Non renseigné"}
                          </dd>
                        </div>

                        <div className="detail-item">
                          <dt>Température</dt>
                          <dd>
                            {vital.temperature_c != null
                              ? `${vital.temperature_c} °C`
                              : "Non renseignée"}
                          </dd>
                        </div>

                        <div className="detail-item">
                          <dt>Poids</dt>
                          <dd>
                            {vital.weight_kg != null
                              ? `${vital.weight_kg} kg`
                              : "Non renseigné"}
                          </dd>
                        </div>

                        <div className="detail-item">
                          <dt>Taille</dt>
                          <dd>
                            {vital.height_cm != null
                              ? `${vital.height_cm} cm`
                              : "Non renseignée"}
                          </dd>
                        </div>

                        <div className="detail-item">
                          <dt>Hauteur utérine</dt>
                          <dd>
                            {vital.fundal_height_cm != null
                              ? `${vital.fundal_height_cm} cm`
                              : "Non renseignée"}
                          </dd>
                        </div>

                        <div className="detail-item">
                          <dt>Rythme cardiaque fœtal</dt>
                          <dd>
                            {vital.fetal_heart_rate != null
                              ? `${vital.fetal_heart_rate} bpm`
                              : "Non renseigné"}
                          </dd>
                        </div>
                      </dl>

                      {vital.notes && <p>{vital.notes}</p>}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="medical-empty-state">
                  <div className="medical-empty-icon">+</div>
                  <div>
                    <strong>Aucune constante enregistrée</strong>
                    <p>
                      Les mesures prises auprès de cette patiente apparaîtront
                      ici après leur enregistrement.
                    </p>
                  </div>
                </div>
              )
            ) : (
              <div className="medical-empty-state">
                <div>
                  <strong>Chargement des constantes...</strong>
                </div>
              </div>
            )}
          </section>

          <section id="exams" className="medical-section">
            <div className="profile-section-heading">
              <span className="profile-section-icon">07</span>
              <div>
                <h3>Examens médicaux</h3>
                <p>Résultats de biologie, imagerie et tests réalisés</p>
              </div>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setShowExamForm(!showExamForm)}
            >
              + Ajouter un examen
            </button>

            {showExamForm && (
              <form className="form-card" onSubmit={examForm.submit}>
                <div className="form-grid">
                  <label className="form-label">
                    <span>
                      Catégorie <span className="required-mark">*</span>
                    </span>
                    <select
                      className="field"
                      name="category"
                      required
                      defaultValue="biology"
                    >
                      <option value="biology">Biologie</option>
                      <option value="imaging">Imagerie / échographie</option>
                      <option value="rapid_test">Test rapide</option>
                      <option value="other">Autre</option>
                    </select>
                  </label>

                  <Input
                    label="Nom de l'examen"
                    name="name"
                    required
                    placeholder="Ex. : Numération formule sanguine"
                  />

                  <Input
                    label="Date de réalisation"
                    name="performed_on"
                    type="date"
                  />

                  <label className="form-label">
                    <span>Consultation associée</span>
                    <select
                      className="field"
                      name="consultation"
                      defaultValue=""
                    >
                      <option value="">Aucune consultation associée</option>
                      {(consultations.data?.results ?? []).map(
                        (consultation) => (
                          <option key={consultation.id} value={consultation.id}>
                            {consultation.reason || "Consultation"} —{" "}
                            {new Date(
                              consultation.occurred_at,
                            ).toLocaleDateString("fr-FR")}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                </div>

                <label className="form-label">
                  <span>Résultat / compte rendu</span>
                  <textarea
                    className="field"
                    name="result"
                    rows={4}
                    placeholder="Saisissez le résultat ou le compte rendu..."
                  />
                </label>

                {examForm.error && (
                  <p className="form-error">{examForm.error}</p>
                )}

                <div className="form-actions">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setShowExamForm(false)}
                    disabled={examForm.busy}
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={examForm.busy}
                  >
                    {examForm.busy
                      ? "Enregistrement..."
                      : "Enregistrer l'examen"}
                  </button>
                </div>
              </form>
            )}

            {examResults.error ? (
              <div className="medical-empty-state">
                <div>
                  <strong>Impossible de charger les examens</strong>
                  <p>{examResults.error}</p>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={examResults.retry}
                  >
                    Réessayer
                  </button>
                </div>
              </div>
            ) : examResults.data ? (
              examResults.data.results.length > 0 ? (
                <div className="medical-list">
                  {examResults.data.results.map((exam) => (
                    <div className="medical-list-item" key={exam.id}>
                      <div>
                        <strong>{exam.name}</strong>
                        <span>
                          {
                            {
                              biology: "Biologie",
                              imaging: "Imagerie / échographie",
                              rapid_test: "Test rapide",
                              other: "Autre",
                            }[exam.category]
                          }
                        </span>
                      </div>

                      <div className="detail-grid">
                        <div className="detail-item">
                          <dt>Date de réalisation</dt>
                          <dd>
                            {exam.performed_on
                              ? new Date(
                                  `${exam.performed_on}T00:00:00`,
                                ).toLocaleDateString("fr-FR")
                              : "Non renseignée"}
                          </dd>
                        </div>
                      </div>

                      {exam.result && (
                        <div className="exam-result">
                          <strong>Résultat / compte rendu</strong>
                          <p>{exam.result}</p>
                        </div>
                      )}

                      {exam.status === "entered_in_error" && (
                        <p className="form-error">
                          Cet examen a été signalé comme erroné.
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="medical-empty-state">
                  <div className="medical-empty-icon">+</div>
                  <div>
                    <strong>Aucun examen enregistré</strong>
                    <p>
                      Les résultats des examens de cette patiente apparaîtront
                      ici après leur enregistrement.
                    </p>
                  </div>
                </div>
              )
            ) : (
              <div className="medical-empty-state">
                <div>
                  <strong>Chargement des examens...</strong>
                </div>
              </div>
            )}
          </section>
        </>
      )}

      <div id="prescriptions" className="patient-anchor-section">
        <PrescriptionsSection patientId={id} />
      </div>
      <div id="referrals" className="patient-anchor-section">
        <ReferralsSection patientId={id} />
      </div>
      <div id="alerts" className="patient-anchor-section">
        <AlertsSection patientId={id} />
      </div>
      <div id="documents" className="patient-anchor-section">
        <DocumentsSection patientId={id} />
      </div>
      <div id="portal-link" className="patient-anchor-section">
        <LinkCode patientId={id} />
      </div>

      <p className="text-xs text-muted">
        Les informations affichées proviennent du dossier médical enregistré.
      </p>
    </div>
  );
}

interface TopbarNotification {
  id: string;
  kind: string;
  title: string;
  body: string;
  created_at: string;
  read_at: string | null;
}


function OfflineVaultControl({ user }: { user: User }) {
  const [open, setOpen] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [pin, setPin] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    offlineVault.lock();
    setUnlocked(false);
    setPin("");
    setConfirmation("");
    setError("");

    void offlineVault.isConfigured(user.id, user.structure_id)
      .then((value) => {
        if (active) setConfigured(value);
      })
      .catch(() => {
        if (active) setError("Impossible de vérifier le coffre local.");
      });

    return () => {
      active = false;
      offlineVault.lock();
    };
  }, [user.id, user.structure_id]);

  async function handleVaultAction() {
    setError("");
    setBusy(true);

    try {
      if (configured && !unlocked) {
        await offlineVault.unlock(pin, user.id, user.structure_id);
      } else if (!configured) {
        if (pin !== confirmation) {
          throw new Error("Les deux codes PIN ne correspondent pas.");
        }
        await offlineVault.create(pin, user.id, user.structure_id);
        setConfigured(true);
      }

      setUnlocked(offlineVault.isUnlocked);
      setPin("");
      setConfirmation("");
    } catch (err) {
      setError((err as Error).message || "Opération impossible.");
    } finally {
      setBusy(false);
    }
  }

  function handleLock() {
    offlineVault.lock();
    setUnlocked(false);
    setPin("");
    setConfirmation("");
    setError("");
  }

  return (
    <div className="offline-vault-container">
      <button
        type="button"
        className={`offline-vault-trigger ${unlocked ? "is-unlocked" : ""}`}
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        title="Gestion du coffre hors ligne"
      >
        <span className="offline-vault-dot" />
        <span>Hors ligne</span>
        <strong>{unlocked ? "Déverrouillé" : "Verrouillé"}</strong>
      </button>

      {open && (
        <>
          <button
            type="button"
            className="offline-vault-backdrop"
            aria-label="Fermer le coffre"
            onClick={() => setOpen(false)}
          />
          <section className="offline-vault-panel" aria-label="Coffre hors ligne">
            <div className="offline-vault-heading">
              <div>
                <strong>Coffre sécurisé</strong>
                <p>
                  {unlocked
                    ? "Votre coffre local est déverrouillé."
                    : configured
                      ? "Saisissez votre PIN pour accéder au coffre."
                      : "Créez un PIN pour initialiser votre coffre."}
                </p>
              </div>
              <button type="button" onClick={() => setOpen(false)}>
                ×
              </button>
            </div>

            <label htmlFor="offline-vault-pin">Code PIN (6 à 12 chiffres)</label>
            <input
              id="offline-vault-pin"
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              maxLength={12}
              value={pin}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
              placeholder="Votre code PIN"
              disabled={unlocked || busy}
            />

            {!configured && !unlocked && (
              <>
                <label htmlFor="offline-vault-confirm">Confirmer le PIN</label>
                <input
                  id="offline-vault-confirm"
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={12}
                  value={confirmation}
                  onChange={(event) =>
                    setConfirmation(event.target.value.replace(/\D/g, ""))
                  }
                  placeholder="Confirmer le code"
                  disabled={busy}
                />
              </>
            )}

            {error && <p className="offline-vault-error" role="alert">{error}</p>}

            {unlocked ? (
              <button
                type="button"
                className="offline-vault-primary"
                onClick={handleLock}
              >
                Verrouiller le coffre
              </button>
            ) : (
              <button
                type="button"
                className="offline-vault-primary"
                disabled={busy || pin.length < 6 || (!configured && confirmation.length < 6)}
                onClick={() => void handleVaultAction()}
              >
                {busy ? "Veuillez patienter…" : configured ? "Déverrouiller" : "Créer mon coffre"}
              </button>
            )}

            <p className="offline-vault-note">
              Le PIN protège le stockage local chiffré. Il ne remplace pas
              votre authentification GYFFAWO.
            </p>
          </section>
        </>
      )}
    </div>
  );
}

function AppLayout({
  user,
  onLogout,
  onUser,
}: {
  user: User;
  onLogout: () => void;
  onUser: (u: User) => void;
}) {
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [notificationItems, setNotificationItems] = useState<
    TopbarNotification[]
  >([]);
  const [notificationUnread, setNotificationUnread] = useState(0);
  const [notificationLoading, setNotificationLoading] = useState(false);
  const [notificationError, setNotificationError] = useState("");
  const location = useLocation();

  const loadTopbarNotifications = async () => {
    setNotificationLoading(true);
    try {
      const page = await raw.get<Page<TopbarNotification>>(
        "/notifications/?page=1",
      );
      setNotificationItems(page.results.slice(0, 5));
      setNotificationUnread(
        page.results.filter((item) => !item.read_at).length,
      );
      setNotificationError("");
    } catch (error) {
      setNotificationError(
        (error as Error).message || "Notifications indisponibles.",
      );
    } finally {
      setNotificationLoading(false);
    }
  };

  useEffect(() => {
    const refresh = () => void loadTopbarNotifications();
    refresh();
    const interval = window.setInterval(refresh, 60000);
    window.addEventListener("gyffawo:notifications-updated", refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("gyffawo:notifications-updated", refresh);
    };
  }, [user.id]);

  useEffect(() => {
    setMenuOpen(false);
    setNotificationOpen(false);
    setProfileMenuOpen(false);
  }, [location.pathname]);

  const openNotification = async (item: TopbarNotification) => {
    if (!item.read_at) {
      try {
        await raw.post(`/notifications/${item.id}/read/`);
        setNotificationItems((items) =>
          items.map((entry) =>
            entry.id === item.id
              ? { ...entry, read_at: new Date().toISOString() }
              : entry,
          ),
        );
        setNotificationUnread((count) => Math.max(0, count - 1));
      } catch (error) {
        setNotificationError((error as Error).message);
      }
    }
    setNotificationOpen(false);
    navigate("/notifications");
  };

  const pageTitle = location.pathname.startsWith("/patientes/nouvelle")
    ? "Nouveau dossier"
    : location.pathname.startsWith("/patientes/")
      ? "Fiche patiente"
      : location.pathname.startsWith("/teleexpertise")
        ? "Téléexpertise"
        : ((
            {
              "/": user.role === "patiente" ? "Mon dossier" : "Accueil",
              "/mon-dossier": "Mon dossier",
              "/rendez-vous": "Rendez-vous",
              "/notifications": "Notifications",
              "/profil": "Mon profil",
              "/structures": "Structures de santé",
              "/utilisateurs": "Utilisateurs",
              "/audit": "Journal d'audit",
              "/urgence": "Accès d'urgence",
            } as Record<string, string>
          )[location.pathname] ?? "GYFFAWO");

  const navigation = [
    { to: "/", label: "Accueil", icon: "⌂", end: true },
    ...(isClinician(user)
      ? [{ to: "/patientes", label: "Patientes", icon: "◉", end: false }]
      : []),
    ...(user.role === "patiente"
      ? [{ to: "/mon-dossier", label: "Mon dossier", icon: "♥", end: false }]
      : []),
    ...(user.role === "super_admin"
      ? [{ to: "/urgence", label: "Urgence", icon: "!", end: false }]
      : []),
    ...(isClinician(user) || user.role === "patiente"
      ? [{ to: "/rendez-vous", label: "Rendez-vous", icon: "▦", end: false }]
      : []),
    ...(user.role !== "patiente" &&
    user.role !== "admin" &&
    user.role !== "super_admin"
      ? [
          {
            to: "/teleexpertise",
            label: "Téléexpertise",
            icon: "✚",
            end: false,
          },
        ]
      : []),
    { to: "/notifications", label: "Notifications", icon: "●", end: false },
    ...(user.role === "admin" || user.role === "super_admin"
      ? [
          { to: "/structures", label: "Structures", icon: "▣", end: false },
          { to: "/utilisateurs", label: "Utilisateurs", icon: "◎", end: false },
          { to: "/audit", label: "Audit", icon: "≡", end: false },
        ]
      : []),
  ];

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `sidebar-link ${isActive ? "sidebar-link-active" : ""}`;

  return (
    <div className="app-shell">
      <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>
        <Link
          to="/"
          className="sidebar-brand"
          onClick={() => setMenuOpen(false)}
        >
          <span className="brand-mark brand-mark-small">G</span>
          <span>
            <strong>GYFFAWO</strong>
            <small>ESPACE SANTÉ</small>
          </span>
        </Link>

        <div className="sidebar-section-label">MENU PRINCIPAL</div>
        <nav className="sidebar-nav">
          {navigation.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={navClass}
              onClick={() => setMenuOpen(false)}
            >
              <span className="sidebar-icon">{item.icon}</span>
              {item.label}
              {item.to === "/patientes" && (
                <span className="sidebar-chevron">›</span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="sidebar-profile">
            <div className="profile-avatar profile-avatar-small">
              {user.first_name?.charAt(0)}
              {user.last_name?.charAt(0)}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">
                {user.first_name} {user.last_name}
              </p>
              <p className="truncate text-xs text-white/55">
                {roles[user.role]}
              </p>
            </div>
          </div>
          <button className="logout-button" onClick={onLogout}>
            <span>↪</span> Se déconnecter
          </button>
        </div>
      </aside>

      {menuOpen && (
        <button
          aria-label="Fermer le menu"
          className="sidebar-backdrop"
          onClick={() => setMenuOpen(false)}
        />
      )}

      <div className="app-main">
        <header className="topbar">
          <div className="flex items-center gap-3">
            <button
              className="mobile-menu-button"
              aria-label="Ouvrir le menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((value) => !value)}
            >
              ☰
            </button>
            <div>
              <p className="eyebrow hidden sm:block">
                GYFFAWO / ESPACE PROFESSIONNEL
              </p>
              <p className="topbar-title">{pageTitle}</p>
            </div>
          </div>
          <div className="topbar-actions">
            <OfflineVaultControl user={user} />
            <div className="notification-menu-container">
              <button
                type="button"
                className="notification-button"
                aria-label={
                  notificationUnread
                    ? `Notifications, ${notificationUnread} non lues`
                    : "Notifications"
                }
                aria-expanded={notificationOpen}
                aria-haspopup="dialog"
                title="Afficher les notifications"
                onClick={() => {
                  const next = !notificationOpen;
                  setNotificationOpen(next);
                  if (next) void loadTopbarNotifications();
                }}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="20"
                  height="20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
                  <path d="M10 21h4" />
                </svg>
                {notificationUnread > 0 && (
                  <span className="notification-count">
                    {notificationUnread > 9 ? "9+" : notificationUnread}
                  </span>
                )}
              </button>
              {notificationOpen && (
                <>
                  <button
                    type="button"
                    className="notification-menu-backdrop"
                    aria-label="Fermer les notifications"
                    onClick={() => setNotificationOpen(false)}
                  />
                  <section
                    className="notification-dropdown"
                    role="dialog"
                    aria-label="Notifications récentes"
                  >
                    <div className="notification-dropdown-header">
                      <div>
                        <strong>Notifications</strong>
                        <span>
                          {notificationUnread} non lue(s) parmi les
                          notifications chargées
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void loadTopbarNotifications()}
                        aria-label="Actualiser"
                      >
                        ↻
                      </button>
                    </div>
                    {notificationLoading && notificationItems.length === 0 ? (
                      <p className="notification-dropdown-state">Chargement…</p>
                    ) : notificationError ? (
                      <div
                        className="notification-dropdown-state notification-dropdown-error"
                        role="alert"
                      >
                        {notificationError}
                        <button
                          type="button"
                          onClick={() => void loadTopbarNotifications()}
                        >
                          Réessayer
                        </button>
                      </div>
                    ) : notificationItems.length === 0 ? (
                      <p className="notification-dropdown-state">
                        Aucune notification pour le moment.
                      </p>
                    ) : (
                      <div className="notification-dropdown-list">
                        {notificationItems.map((item) => (
                          <button
                            type="button"
                            key={item.id}
                            className={`notification-dropdown-item ${item.read_at ? "" : "is-unread"}`}
                            onClick={() => void openNotification(item)}
                          >
                            <span className="notification-item-indicator" />
                            <span className="notification-item-content">
                              <strong>{item.title}</strong>
                              {item.body && <span>{item.body}</span>}
                              <small>
                                {new Date(item.created_at).toLocaleString(
                                  "fr-FR",
                                  { dateStyle: "short", timeStyle: "short" },
                                )}
                              </small>
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                    <button
                      type="button"
                      className="notification-dropdown-footer"
                      onClick={() => {
                        setNotificationOpen(false);
                        navigate("/notifications");
                      }}
                    >
                      Voir toutes les notifications{" "}
                      <span aria-hidden="true">→</span>
                    </button>
                  </section>
                </>
              )}
            </div>

            <div className="profile-menu-container">
              <button
                type="button"
                className="topbar-user profile-menu-trigger"
                aria-expanded={profileMenuOpen}
                onClick={() => setProfileMenuOpen((value) => !value)}
              >
                <div className="topbar-avatar">
                  {user.first_name?.charAt(0)}
                  {user.last_name?.charAt(0)}
                </div>

                <div className="topbar-user-info">
                  <span className="topbar-user-name">
                    {user.first_name} {user.last_name}
                  </span>
                  <span className="topbar-user-role">{roles[user.role]}</span>
                </div>

                <span className="profile-menu-chevron">
                  <svg
                    viewBox="0 0 24 24"
                    width="16"
                    height="16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </span>
              </button>

              {profileMenuOpen && (
                <>
                  <button
                    type="button"
                    className="profile-menu-backdrop"
                    aria-label="Fermer le menu"
                    onClick={() => setProfileMenuOpen(false)}
                  />

                  <div className="profile-dropdown">
                    <div className="profile-dropdown-heading">
                      <strong>
                        {user.first_name} {user.last_name}
                      </strong>
                      <span>{roles[user.role]}</span>
                    </div>

                    <div className="profile-dropdown-divider" />

                    <button
                      type="button"
                      className="profile-dropdown-item"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        navigate("/profil");
                      }}
                    >
                      <span>◎</span> Mon profil
                    </button>

                    <div className="profile-dropdown-divider" />

                    <button
                      type="button"
                      className="profile-dropdown-item profile-dropdown-logout"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onLogout();
                      }}
                    >
                      <span>↪</span> Se déconnecter
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="page-container">
          <Routes>
            <Route
              path="/"
              element={
                user.role === "patiente" ? (
                  <Navigate to="/mon-dossier" replace />
                ) : (
                  <Home user={user} />
                )
              }
            />
            <Route
              path="/patientes"
              element={
                isClinician(user) ? (
                  <Patients />
                ) : (
                  <Failure text="Accès réservé aux sages-femmes et infirmier·ères." />
                )
              }
            />
            <Route
              path="/patientes/nouvelle"
              element={
                isClinician(user) ? (
                  <NewPatientForm />
                ) : (
                  <Failure text="Accès réservé aux sages-femmes et infirmier·ères." />
                )
              }
            />
            <Route
              path="/patientes/:id"
              element={
                isClinician(user) ? (
                  <Detail />
                ) : (
                  <Failure text="Accès réservé aux sages-femmes et infirmier·ères." />
                )
              }
            />
            <Route
              path="/rendez-vous"
              element={<AppointmentsView user={user} />}
            />
            <Route
              path="/teleexpertise"
              element={<Teleexpertise user={user} />}
            />
            <Route
              path="/profil"
              element={
                <Profile user={user} onUser={onUser} onLogout={onLogout} />
              }
            />
            <Route path="/notifications" element={<Notifications />} />
            <Route
              path="/structures"
              element={<StructuresAdmin user={user} />}
            />
            <Route path="/utilisateurs" element={<UsersAdmin user={user} />} />
            <Route path="/mon-dossier" element={<Portal />} />
            <Route path="/urgence" element={<Emergency />} />
            <Route path="/audit" element={<Audit />} />
            <Route
              path="*"
              element={
                <div className="state-card">Cette page n’existe pas.</div>
              }
            />
          </Routes>
          <footer className="app-footer">
            <span>GYFFAWO</span>
            <span>Plateforme de suivi et de coordination en santé</span>
          </footer>
        </main>
      </div>
    </div>
  );
}

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [signup, setSignup] = useState(false);
  const [logoutNote, setLogoutNote] = useState("");
  const [restoring, setRestoring] = useState(true);

  useEffect(() => {
    let active = true;

    setOnExpire(() => {
      setUser(null);
      setLogoutNote("Votre session a expiré. Veuillez vous reconnecter.");
    });

    api
      .restoreSession()
      .then((restoredUser) => {
        if (active && restoredUser) {
          setUser(restoredUser);
        }
      })
      .finally(() => {
        if (active) {
          setRestoring(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const logout = () => {
    api
      .logout()
      .catch(() => {
        setLogoutNote(
          "Déconnexion locale effectuée. Le serveur n’a pas confirmé la déconnexion.",
        );
      })
      .finally(() => setUser(null));
  };

  if (restoring) {
    return <Loading />;
  }

  if (!user) {
    return (
      <>
        {logoutNote && <div className="session-notice">{logoutNote}</div>}
        {signup ? (
          <Register back={() => setSignup(false)} />
        ) : (
          <Login
            onSignup={() => setSignup(true)}
            done={(loggedUser) => {
              setLogoutNote("");
              setUser(loggedUser);
            }}
          />
        )}
      </>
    );
  }

  return <AppLayout user={user} onLogout={logout} onUser={setUser} />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>,
);

