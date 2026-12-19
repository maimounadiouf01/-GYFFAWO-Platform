/** Pages d'accueil des professionnels et des administrateurs. */
import { Link } from "react-router-dom";
import { api } from "../../api/endpoints";
import { useQuery } from "../../api/hooks";
import { isPoolItem, type TeleListItem } from "../../api/types";
import { useUser } from "../../auth/AuthContext";
import { Icon, type IconName } from "../../components/Icon";
import { Badge, ButtonLink, Card, CardHeader, EmptyState, ErrorState, Notice, PageHeader, Skeleton, StatCard } from "../../components/ui";
import { formatDateTime, formatRelative, fullName } from "../../lib/format";
import { ALERT_SEVERITY, APPOINTMENT_STATUS, SELF_REPORT_LABELS, TELE_MODE_LABELS, TELE_PRIORITY, TELE_STATUS } from "../../lib/labels";
import { usePatients } from "../shared/lookups";
import { StatsPanel } from "./StatsPanel";

function greeting() {
  const hour = new Date().getHours();
  return hour < 18 ? "Bonjour" : "Bonsoir";
}

function QuickAction({ to, icon, title, text }: { to: string; icon: IconName; title: string; text: string }) {
  return (
    <Link to={to} className="ui-card group flex items-center gap-4 p-4 transition hover:border-brand-300">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-brand-50 text-brand-700 transition group-hover:bg-brand-600 group-hover:text-white">
        <Icon name={icon} size={20} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="block text-[13px] text-ink-muted">{text}</span>
      </span>
      <Icon name="chevronRight" size={18} className="text-ink-muted" />
    </Link>
  );
}

function TeleRow({ item }: { item: TeleListItem }) {
  return (
    <li>
      <Link to={`/teleexpertise/${item.id}`} className="flex items-center justify-between gap-3 py-3 hover:text-brand-700">
        <span className="min-w-0">
          <span className="block truncate font-medium">{item.reason}</span>
          <span className="text-[12.5px] text-ink-muted">
            {TELE_MODE_LABELS[item.mode]}
            {isPoolItem(item) ? ` · ${item.requester_structure_name}` : ""} · {formatRelative(item.submitted_at) || "non soumise"}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <Badge tone={TELE_STATUS[item.status].tone}>{TELE_STATUS[item.status].label}</Badge>
          {item.priority !== "routine" && <Badge tone={TELE_PRIORITY[item.priority].tone}>{TELE_PRIORITY[item.priority].label}</Badge>}
        </span>
      </Link>
    </li>
  );
}

export function ClinicianHome() {
  const user = useUser();
  const alerts = useQuery(() => api.alerts.list({ state: "open", page_size: 5 }), [], { tags: ["alerts"] });
  const reports = useQuery(() => api.care.selfReports.list({ reviewed: "false" }), [], { tags: ["self-reports"] });
  const appointments = useQuery(() => api.appointments.list({ upcoming: "true", page_size: 5 }), [], { tags: ["appointments"] });
  const tele = useQuery(() => api.tele.list({}), [], { tags: ["tele"] });
  const names = usePatients([
    ...(alerts.data?.results.map((item) => item.patient) ?? []),
    ...(appointments.data?.results.map((item) => item.patient) ?? []),
  ]);
  const activeTele = (tele.data?.results ?? []).filter((item) => !["closed", "cancelled"].includes(item.status));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={user.structure_name ?? "Espace soignant"}
        title={`${greeting()} ${user.first_name}`}
        description="Ce qui demande votre attention aujourd'hui dans votre structure."
        actions={
          <>
            <ButtonLink to="/patientes?nouvelle=1" icon="plus" variant="primary">
              Nouvelle patiente
            </ButtonLink>
            <ButtonLink to="/teleexpertise/nouvelle" icon="stethoscope">
              Demander un avis
            </ButtonLink>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Alertes à traiter" value={alerts.data?.count ?? "—"} icon="alert" tone={alerts.data?.count ? "danger" : "success"} to="/alertes" />
        <StatCard label="Déclarations à lire" value={reports.data?.count ?? "—"} icon="message" tone={reports.data?.count ? "warning" : "success"} to="/declarations" />
        <StatCard label="Rendez-vous à venir" value={appointments.data?.count ?? "—"} icon="calendar" to="/rendez-vous" />
        <StatCard label="Téléexpertises en cours" value={tele.data ? activeTele.length : "—"} icon="stethoscope" tone="accent" to="/teleexpertise" />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Alertes ouvertes" icon="alert" actions={<ButtonLink to="/alertes" size="sm" variant="ghost" iconRight="arrowRight">Toutes</ButtonLink>} />
          {alerts.error ? (
            <ErrorState error={alerts.error} onRetry={alerts.reload} />
          ) : !alerts.data ? (
            <Skeleton />
          ) : !alerts.data.results.length ? (
            <EmptyState compact icon="check" title="Aucune alerte ouverte" />
          ) : (
            <ul className="divide-y divide-line">
              {alerts.data.results.map((alert) => (
                <li key={alert.id}>
                  <Link to={`/patientes/${alert.patient}?onglet=alertes`} className="flex items-center justify-between gap-3 py-3 hover:text-brand-700">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{alert.title}</span>
                      <span className="text-[12.5px] text-ink-muted">
                        {fullName(names[alert.patient] ?? undefined) || "Patiente"} · {formatRelative(alert.created_at)}
                      </span>
                    </span>
                    <Badge tone={ALERT_SEVERITY[alert.severity].tone} dot>
                      {ALERT_SEVERITY[alert.severity].label}
                    </Badge>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Prochains rendez-vous" icon="calendar" actions={<ButtonLink to="/rendez-vous" size="sm" variant="ghost" iconRight="arrowRight">Agenda</ButtonLink>} />
          {appointments.error ? (
            <ErrorState error={appointments.error} onRetry={appointments.reload} />
          ) : !appointments.data ? (
            <Skeleton />
          ) : !appointments.data.results.length ? (
            <EmptyState compact icon="calendar" title="Aucun rendez-vous à venir" />
          ) : (
            <ul className="divide-y divide-line">
              {appointments.data.results.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 py-3">
                  <span className="min-w-0">
                    <span className="block font-medium">{formatDateTime(item.scheduled_start ?? item.requested_start)}</span>
                    <span className="block truncate text-[12.5px] text-ink-muted">
                      {(item.patient && fullName(names[item.patient] ?? undefined)) || "Patiente (compte non relié)"}
                      {item.reason ? ` · ${item.reason}` : ""}
                    </span>
                  </span>
                  <Badge tone={APPOINTMENT_STATUS[item.status].tone}>{APPOINTMENT_STATUS[item.status].label}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Téléexpertises en cours" icon="stethoscope" actions={<ButtonLink to="/teleexpertise" size="sm" variant="ghost" iconRight="arrowRight">Toutes</ButtonLink>} />
          {tele.error ? (
            <ErrorState error={tele.error} onRetry={tele.reload} />
          ) : !tele.data ? (
            <Skeleton />
          ) : !activeTele.length ? (
            <EmptyState compact icon="stethoscope" title="Aucune demande en cours" />
          ) : (
            <ul className="divide-y divide-line">
              {activeTele.slice(0, 5).map((item) => (
                <TeleRow key={item.id} item={item} />
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Déclarations des patientes" icon="message" actions={<ButtonLink to="/declarations" size="sm" variant="ghost" iconRight="arrowRight">Traiter</ButtonLink>} />
          {reports.error ? (
            <ErrorState error={reports.error} onRetry={reports.reload} />
          ) : !reports.data ? (
            <Skeleton />
          ) : !reports.data.results.length ? (
            <EmptyState compact icon="check" title="Aucune déclaration en attente" />
          ) : (
            <ul className="divide-y divide-line">
              {reports.data.results.slice(0, 5).map((report) => (
                <li key={report.id} className="py-3">
                  <p className="text-[12.5px] font-semibold text-ink-muted">
                    {SELF_REPORT_LABELS[report.category]} · {formatRelative(report.created_at)}
                  </p>
                  <p className="line-clamp-2 text-[14px]">{report.content}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <section>
        <h2 className="mb-3 text-[17px] font-semibold">Activité de la structure</h2>
        <StatsPanel />
      </section>
    </div>
  );
}

export function SpecialistHome() {
  const user = useUser();
  const pool = useQuery(() => api.tele.list({ scope: "pool" }), [], { tags: ["tele"] });
  const mine = useQuery(() => api.tele.list({ scope: "mine" }), [], { tags: ["tele"] });
  const mineActive = (mine.data?.results ?? []).filter((item) => ["accepted", "info_requested", "answered"].includes(item.status));
  const urgent = (pool.data?.results ?? []).filter((item) => item.priority !== "routine").length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Espace spécialiste"
        title={`${greeting()} Dr ${user.last_name}`}
        description="Demandes d'avis en attente et dossiers que vous suivez."
        actions={<ButtonLink to="/teleexpertise" variant="primary" iconRight="arrowRight">Ouvrir les demandes</ButtonLink>}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="En attente de prise en charge" value={pool.data?.count ?? "—"} icon="inbox" tone="info" to="/teleexpertise" />
        <StatCard label="Dont urgentes" value={pool.data ? urgent : "—"} icon="alert" tone={urgent ? "danger" : "success"} to="/teleexpertise" />
        <StatCard label="Mes demandes actives" value={mine.data ? mineActive.length : "—"} icon="stethoscope" tone="accent" to="/teleexpertise?vue=mine" />
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="File commune" subtitle="Identité et résumé visibles après prise en charge" icon="inbox" />
          {pool.error ? (
            <ErrorState error={pool.error} onRetry={pool.reload} />
          ) : !pool.data ? (
            <Skeleton />
          ) : !pool.data.results.length ? (
            <EmptyState compact icon="check" title="Aucune demande en attente" />
          ) : (
            <ul className="divide-y divide-line">
              {pool.data.results.slice(0, 6).map((item) => (
                <TeleRow key={item.id} item={item} />
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title="Mes demandes en cours" icon="stethoscope" />
          {mine.error ? (
            <ErrorState error={mine.error} onRetry={mine.reload} />
          ) : !mine.data ? (
            <Skeleton />
          ) : !mineActive.length ? (
            <EmptyState compact icon="stethoscope" title="Aucune demande en cours" description="Prenez en charge une demande de la file commune." />
          ) : (
            <ul className="divide-y divide-line">
              {mineActive.slice(0, 6).map((item) => (
                <TeleRow key={item.id} item={item} />
              ))}
            </ul>
          )}
        </Card>
      </div>
      <Notice tone="info" title="Accès aux dossiers">
        Une prise en charge ouvre la lecture du dossier de la patiente, jusqu'à 30 jours après la clôture de la demande. Chaque
        consultation est tracée.
      </Notice>
    </div>
  );
}

export function AdminHome() {
  const user = useUser();
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration de structure"
        title={user.structure_name ?? "Ma structure"}
        description="Activité agrégée de la structure et gestion des comptes. Aucune donnée médicale individuelle n'est accessible."
        actions={<ButtonLink to="/utilisateurs" icon="users" variant="primary">Gérer les comptes</ButtonLink>}
      />
      <div className="grid gap-4 md:grid-cols-3">
        <QuickAction to="/utilisateurs" icon="users" title="Comptes" text="Sages-femmes, infirmier·ères, gynécologues" />
        <QuickAction to="/structures" icon="building" title="Ma structure" text="Informations de l'établissement" />
        <QuickAction to="/audit" icon="list" title="Journal d'audit" text="Actions des comptes de la structure" />
      </div>
      <StatsPanel />
    </div>
  );
}

export function SuperAdminHome() {
  const user = useUser();
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Super-administration"
        title={`Vue globale · ${user.first_name}`}
        description="Pilotage de la plateforme : statistiques agrégées, structures, comptes et sécurité."
      />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <QuickAction to="/structures" icon="building" title="Structures" text="Réseau des établissements" />
        <QuickAction to="/utilisateurs" icon="users" title="Comptes" text="Professionnels et administrateurs" />
        <QuickAction to="/audit" icon="list" title="Journal d'audit" text="Traçabilité complète" />
        <QuickAction to="/urgence" icon="shieldAlert" title="Accès d'urgence" text="Bris de glace justifié" />
      </div>
      <StatsPanel allowStructureFilter />
    </div>
  );
}
