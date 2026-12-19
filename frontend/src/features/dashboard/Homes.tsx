/**
 * Tableaux de bord des professionnels et des administrateurs.
 * Toutes les valeurs proviennent de l'API, avec les droits de l'utilisateur connecté :
 * aucune donnée n'est calculée à partir d'un jeu fictif. Quand un indicateur n'est calculé
 * que sur la page la plus récente renvoyée par l'API, son libellé le précise.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api/endpoints";
import { useQuery } from "../../api/hooks";
import { isPoolItem, type AlertSeverity, type MedicalAlert, type Role, type TeleListItem, type TelePriority } from "../../api/types";
import { useUser } from "../../auth/AuthContext";
import { ColumnChart, HorizontalBars } from "../../components/charts";
import { Icon, type IconName } from "../../components/Icon";
import { Badge, ButtonLink, Card, CardHeader, EmptyState, ErrorState, Notice, PageHeader, Skeleton, StatCard } from "../../components/ui";
import { dayKey, formatDate, formatDateTime, formatRelative, formatTime, fullName } from "../../lib/format";
import {
  ALERT_SEVERITY,
  APPOINTMENT_STATUS,
  AUDIT_OUTCOME,
  CONSULTATION_KIND_LABELS,
  CONSULTATION_STATUS,
  ROLE_LABELS,
  SELF_REPORT_LABELS,
  TELE_MODE_LABELS,
  TELE_PRIORITY,
  TELE_STATUS,
  describeAuditAction,
  labelOf,
} from "../../lib/labels";
import { usePatients, useStructures } from "../shared/lookups";
import { StatsPanel } from "./StatsPanel";

// --- Éléments communs ----------------------------------------------------------

function greeting() {
  return new Date().getHours() < 18 ? "Bonjour" : "Bonsoir";
}

function todayLabel() {
  return new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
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

/** Carte de liste : gère chargement, erreur et état vide de façon homogène. */
function ListCard<T>({
  title,
  subtitle,
  icon,
  link,
  query,
  items,
  empty,
  emptyIcon = "check",
  render,
  className,
}: {
  title: string;
  subtitle?: string;
  icon: IconName;
  link?: { to: string; label: string };
  query: { error?: unknown; data?: unknown; reload: () => void };
  items: T[];
  empty: string;
  emptyIcon?: IconName;
  render: (item: T) => ReactNode;
  className?: string;
}) {
  return (
    <Card className={className}>
      <CardHeader
        title={title}
        subtitle={subtitle}
        icon={icon}
        actions={
          link && (
            <ButtonLink to={link.to} size="sm" variant="ghost" iconRight="arrowRight">
              {link.label}
            </ButtonLink>
          )
        }
      />
      {query.error ? (
        <ErrorState error={query.error} onRetry={query.reload} />
      ) : query.data === undefined ? (
        <Skeleton />
      ) : items.length === 0 ? (
        <EmptyState compact icon={emptyIcon} title={empty} />
      ) : (
        <ul className="divide-y divide-line">{items.map(render)}</ul>
      )}
    </Card>
  );
}

const PRIORITY_RANK: Record<TelePriority, number> = { emergency: 0, urgent: 1, routine: 2 };
const SEVERITY_RANK: Record<AlertSeverity, number> = { critical: 0, warning: 1, info: 2 };

function TeleRow({ item, showActivity = false }: { item: TeleListItem; showActivity?: boolean }) {
  const when = showActivity && !isPoolItem(item) ? item.updated_at : item.submitted_at;
  return (
    <li key={item.id}>
      <Link to={`/teleexpertise/${item.id}`} className="flex items-center justify-between gap-3 py-3 hover:text-brand-700">
        <span className="min-w-0">
          <span className="block truncate font-medium">{item.reason}</span>
          <span className="text-[12.5px] text-ink-muted">
            {TELE_MODE_LABELS[item.mode]}
            {isPoolItem(item) ? ` · ${item.requester_structure_name}` : ""} · {formatRelative(when) || "non soumise"}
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

const countOf = (query: { data?: { count: number } }) => query.data?.count ?? "—";

// --- Sage-femme / infirmier·ère -------------------------------------------------

export function ClinicianHome() {
  const user = useUser();
  const patients = useQuery(() => api.patients.list({ page_size: 1 }), [], { tags: ["patients"] });
  const consultations = useQuery(() => api.care.consultations.list({ page_size: 50 }), [], { tags: ["consultations"] });
  const appointments = useQuery(() => api.appointments.list({ upcoming: "true", page_size: 50 }), [], { tags: ["appointments"] });
  const requests = useQuery(() => api.appointments.list({ status: "requested", page_size: 6 }), [], { tags: ["appointments"] });
  const alerts = useQuery(() => api.alerts.list({ state: "open", page_size: 50 }), [], { tags: ["alerts"] });
  const reports = useQuery(() => api.care.selfReports.list({ reviewed: "false" }), [], { tags: ["self-reports"] });
  const tele = useQuery(() => api.tele.list({}), [], { tags: ["tele"] });

  const today = dayKey(new Date());
  const recent = (consultations.data?.results ?? []).filter((item) => item.status !== "entered_in_error");
  const todayConsultations = recent.filter((item) => dayKey(item.occurred_at) === today);
  const drafts = recent.filter((item) => item.status === "draft");
  const upcoming = (appointments.data?.results ?? []).filter((item) => item.status === "confirmed" || item.status === "requested");
  const todayAppointments = upcoming.filter((item) => dayKey(item.scheduled_start ?? item.requested_start) === today);
  const nextAppointments = [...upcoming]
    .sort((a, b) => (a.scheduled_start ?? a.requested_start).localeCompare(b.scheduled_start ?? b.requested_start))
    .slice(0, 6);
  const activeTele = (tele.data?.results ?? [])
    .filter((item) => !["closed", "cancelled"].includes(item.status))
    .sort((a, b) => ((isPoolItem(b) ? b.submitted_at : b.updated_at) ?? "").localeCompare((isPoolItem(a) ? a.submitted_at : a.updated_at) ?? ""));
  const opinionsToClose = activeTele.filter((item) => item.status === "answered").length;
  const infoRequested = activeTele.filter((item) => item.status === "info_requested").length;

  // Dossiers à surveiller : patientes ayant des alertes ouvertes, la plus grave en premier.
  const byPatient = new Map<string, { patient: string; worst: MedicalAlert; count: number }>();
  for (const alert of alerts.data?.results ?? []) {
    const entry = byPatient.get(alert.patient);
    if (!entry) byPatient.set(alert.patient, { patient: alert.patient, worst: alert, count: 1 });
    else {
      entry.count += 1;
      if (SEVERITY_RANK[alert.severity] < SEVERITY_RANK[entry.worst.severity]) entry.worst = alert;
    }
  }
  const attention = [...byPatient.values()].sort((a, b) => SEVERITY_RANK[a.worst.severity] - SEVERITY_RANK[b.worst.severity]).slice(0, 6);
  const criticalCount = (alerts.data?.results ?? []).filter((item) => item.severity === "critical").length;

  const names = usePatients([
    ...attention.map((item) => item.patient),
    ...nextAppointments.map((item) => item.patient),
    ...recent.slice(0, 5).map((item) => item.patient),
  ]);
  const patientName = (id: string | null | undefined, fallback = "Patiente") => (id && fullName(names[id] ?? undefined)) || fallback;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`${user.structure_name ?? "Espace soignant"} · ${todayLabel()}`}
        title={`${greeting()} ${user.first_name}`}
        description="Votre journée de suivi : agenda, dossiers à surveiller et échanges avec les spécialistes."
        actions={
          <>
            <ButtonLink to="/patientes?nouvelle=1" icon="plus" variant="primary">
              Nouvelle patiente
            </ButtonLink>
            <ButtonLink to="/rendez-vous" icon="calendar">
              Planifier un rendez-vous
            </ButtonLink>
            <ButtonLink to="/teleexpertise/nouvelle" icon="stethoscope">
              Demander un avis
            </ButtonLink>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
        <StatCard label="Patientes suivies" value={countOf(patients)} hint="Dossiers de la structure" icon="users" to="/patientes" />
        <StatCard
          label="Consultations du jour"
          value={consultations.data ? todayConsultations.length : "—"}
          hint={consultations.data ? `${drafts.length} brouillon(s) à valider` : undefined}
          icon="clipboard"
          tone={drafts.length ? "warning" : "brand"}
        />
        <StatCard
          label="Rendez-vous aujourd'hui"
          value={appointments.data ? todayAppointments.length : "—"}
          hint={appointments.data ? `${upcoming.length} à venir au total` : undefined}
          icon="calendar"
          tone="info"
          to="/rendez-vous"
        />
        <StatCard
          label="Demandes de rendez-vous"
          value={countOf(requests)}
          hint="En attente de réponse"
          icon="inbox"
          tone={requests.data?.count ? "warning" : "success"}
          to="/rendez-vous"
        />
        <StatCard
          label="Alertes à traiter"
          value={countOf(alerts)}
          hint={alerts.data ? `${criticalCount} critique(s)` : undefined}
          icon="alert"
          tone={alerts.data?.count ? "danger" : "success"}
          to="/alertes"
        />
        <StatCard
          label="Téléexpertises en cours"
          value={tele.data ? activeTele.length : "—"}
          hint={tele.data ? `${opinionsToClose} avis reçu(s) · ${infoRequested} complément(s) demandé(s)` : undefined}
          icon="stethoscope"
          tone="accent"
          to="/teleexpertise"
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <ListCard
            title="Dossiers nécessitant une attention"
            subtitle="Patientes ayant au moins une alerte ouverte, la plus grave en premier"
            icon="shieldAlert"
            link={{ to: "/alertes", label: "Toutes les alertes" }}
            query={alerts}
            items={attention}
            empty="Aucun dossier en alerte"
            render={(entry) => (
              <li key={entry.patient}>
                <Link to={`/patientes/${entry.patient}?onglet=alertes`} className="flex items-center justify-between gap-3 py-3 hover:text-brand-700">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{patientName(entry.patient)}</span>
                    <span className="block truncate text-[12.5px] text-ink-muted">
                      {entry.worst.title} · {formatRelative(entry.worst.created_at)}
                      {entry.count > 1 ? ` · ${entry.count} alertes ouvertes` : ""}
                    </span>
                  </span>
                  <Badge tone={ALERT_SEVERITY[entry.worst.severity].tone} dot>
                    {ALERT_SEVERITY[entry.worst.severity].label}
                  </Badge>
                </Link>
              </li>
            )}
          />

          <ListCard
            title="Agenda"
            subtitle="Rendez-vous confirmés et demandés, par ordre chronologique"
            icon="calendar"
            link={{ to: "/rendez-vous", label: "Agenda complet" }}
            query={appointments}
            items={nextAppointments}
            empty="Aucun rendez-vous à venir"
            emptyIcon="calendar"
            render={(item) => {
              const start = item.scheduled_start ?? item.requested_start;
              const isToday = dayKey(start) === today;
              return (
                <li key={item.id} className="flex items-center gap-4 py-3">
                  <span className={`flex w-[72px] shrink-0 flex-col items-center rounded-[10px] px-2 py-1.5 ${isToday ? "bg-brand-50 text-brand-800" : "bg-canvas text-ink-soft"}`}>
                    <span className="text-[11px] font-semibold uppercase">{isToday ? "Aujourd'hui" : formatDate(start)}</span>
                    <span className="text-[15px] font-semibold tabular">{formatTime(start)}</span>
                  </span>
                  <span className="min-w-0 flex-1">
                    {item.patient ? (
                      <Link to={`/patientes/${item.patient}`} className="block truncate font-medium hover:text-brand-700">
                        {patientName(item.patient)}
                      </Link>
                    ) : (
                      <span className="block truncate font-medium">Patiente (compte non relié à un dossier)</span>
                    )}
                    <span className="block truncate text-[12.5px] text-ink-muted">{item.reason || "Motif non précisé"}</span>
                  </span>
                  <Badge tone={APPOINTMENT_STATUS[item.status].tone}>{APPOINTMENT_STATUS[item.status].label}</Badge>
                </li>
              );
            }}
          />

          <ListCard
            title="Consultations récentes"
            subtitle="Dernières consultations enregistrées dans la structure"
            icon="clipboard"
            query={consultations}
            items={recent.slice(0, 5)}
            empty="Aucune consultation enregistrée"
            emptyIcon="clipboard"
            render={(item) => (
              <li key={item.id}>
                <Link to={`/patientes/${item.patient}?onglet=consultations`} className="flex items-center justify-between gap-3 py-3 hover:text-brand-700">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{patientName(item.patient)}</span>
                    <span className="block truncate text-[12.5px] text-ink-muted">
                      {CONSULTATION_KIND_LABELS[item.kind]} · {formatDateTime(item.occurred_at)}
                      {item.reason ? ` · ${item.reason}` : ""}
                    </span>
                  </span>
                  <Badge tone={CONSULTATION_STATUS[item.status].tone}>{CONSULTATION_STATUS[item.status].label}</Badge>
                </Link>
              </li>
            )}
          />
        </div>

        <div className="space-y-6">
          <ListCard
            title="Demandes de rendez-vous"
            subtitle="Envoyées par les patientes depuis leur espace"
            icon="inbox"
            link={{ to: "/rendez-vous", label: "Répondre" }}
            query={requests}
            items={requests.data?.results ?? []}
            empty="Aucune demande en attente"
            render={(item) => (
              <li key={item.id} className="py-3">
                <p className="font-medium">{formatDateTime(item.requested_start)}</p>
                <p className="truncate text-[12.5px] text-ink-muted">
                  {item.reason || "Motif non précisé"} · reçue {formatRelative(item.created_at)}
                </p>
              </li>
            )}
          />

          <ListCard
            title="Échanges avec les spécialistes"
            subtitle="Demandes d'avis actives, dernière activité en premier"
            icon="stethoscope"
            link={{ to: "/teleexpertise", label: "Toutes" }}
            query={tele}
            items={activeTele.slice(0, 5)}
            empty="Aucune demande d'avis en cours"
            emptyIcon="stethoscope"
            render={(item) => <TeleRow key={item.id} item={item} showActivity />}
          />

          <ListCard
            title="Déclarations des patientes"
            subtitle="Symptômes, mesures et questions à lire"
            icon="message"
            link={{ to: "/declarations", label: "Traiter" }}
            query={reports}
            items={(reports.data?.results ?? []).slice(0, 4)}
            empty="Aucune déclaration en attente"
            render={(report) => (
              <li key={report.id} className="py-3">
                <p className="text-[12.5px] font-semibold text-ink-muted">
                  {SELF_REPORT_LABELS[report.category]} · {formatRelative(report.created_at)}
                </p>
                <p className="line-clamp-2 text-[14px]">{report.content}</p>
              </li>
            )}
          />
        </div>
      </div>

      <section>
        <h2 className="mb-3 text-[17px] font-semibold">Activité de la structure</h2>
        <StatsPanel />
      </section>
    </div>
  );
}

// --- Spécialiste ----------------------------------------------------------------

export function SpecialistHome() {
  const user = useUser();
  const pool = useQuery(() => api.tele.list({ scope: "pool" }), [], { tags: ["tele"] });
  // Demandes adressées nommément : hors file commune, en attente d'acceptation par ce spécialiste.
  const addressed = useQuery(() => api.tele.list({ scope: "mine", status: "submitted" }), [], { tags: ["tele"] });
  const toAnswer = useQuery(() => api.tele.list({ scope: "mine", status: "accepted" }), [], { tags: ["tele"] });
  const waitingInfo = useQuery(() => api.tele.list({ scope: "mine", status: "info_requested" }), [], { tags: ["tele"] });
  const answered = useQuery(() => api.tele.list({ scope: "mine", status: "answered" }), [], { tags: ["tele"] });
  const closed = useQuery(() => api.tele.list({ scope: "mine", status: "closed" }), [], { tags: ["tele"] });

  const poolItems = [...(addressed.data?.results ?? []), ...(pool.data?.results ?? [])].sort(
    (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || (a.submitted_at ?? "").localeCompare(b.submitted_at ?? ""),
  );
  const urgent = poolItems.filter((item) => item.priority !== "routine").length;
  const treated = [...(answered.data?.results ?? []), ...(closed.data?.results ?? [])]
    .filter((item) => !isPoolItem(item))
    .sort((a, b) => ((isPoolItem(b) ? null : b.answered_at) ?? "").localeCompare((isPoolItem(a) ? null : a.answered_at) ?? ""))
    .slice(0, 5);
  const treatedCount = answered.data && closed.data ? answered.data.count + closed.data.count : "—";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Espace spécialiste · ${todayLabel()}`}
        title={`${greeting()} Dr ${user.last_name}`}
        description="Demandes d'avis à prendre en charge, avis à rédiger et échanges en cours avec les équipes de terrain."
        actions={
          <ButtonLink to="/teleexpertise" variant="primary" iconRight="arrowRight">
            Ouvrir les demandes
          </ButtonLink>
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          label="En attente de prise en charge"
          value={pool.data && addressed.data ? pool.data.count + addressed.data.count : "—"}
          hint={addressed.data?.count ? `Dont ${addressed.data.count} adressée(s) à vous` : "File commune"}
          icon="inbox"
          tone="info"
          to="/teleexpertise"
        />
        <StatCard label="Dont urgentes" value={pool.data && addressed.data ? urgent : "—"} hint="Urgentes et très urgentes" icon="alert" tone={urgent ? "danger" : "success"} to="/teleexpertise" />
        <StatCard label="Avis à rédiger" value={countOf(toAnswer)} hint="Demandes prises en charge" icon="edit" tone="accent" to="/teleexpertise?vue=mine" />
        <StatCard label="Compléments attendus" value={countOf(waitingInfo)} hint="En attente du demandeur" icon="clock" tone="warning" to="/teleexpertise?vue=mine" />
        <StatCard label="Demandes traitées" value={treatedCount} hint="Avis rendus et demandes clôturées" icon="check" tone="success" to="/teleexpertise?vue=mine" />
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <ListCard
          title="À prendre en charge"
          subtitle="Demandes qui vous sont adressées et file commune, par urgence puis ancienneté"
          icon="inbox"
          link={{ to: "/teleexpertise", label: "File complète" }}
          query={addressed.error ? addressed : pool}
          items={poolItems.slice(0, 6)}
          empty="Aucune demande en attente"
          render={(item) => <TeleRow key={item.id} item={item} />}
        />
        <ListCard
          title="Avis à rédiger"
          subtitle="Dossier accessible en lecture pendant la prise en charge"
          icon="edit"
          query={toAnswer}
          items={(toAnswer.data?.results ?? []).slice(0, 6)}
          empty="Aucun avis en attente de rédaction"
          emptyIcon="stethoscope"
          render={(item) => <TeleRow key={item.id} item={item} showActivity />}
        />
        <ListCard
          title="En attente de compléments"
          subtitle="Vous avez demandé des informations au soignant demandeur"
          icon="clock"
          query={waitingInfo}
          items={(waitingInfo.data?.results ?? []).slice(0, 6)}
          empty="Aucune demande de compléments en cours"
          render={(item) => <TeleRow key={item.id} item={item} showActivity />}
        />
        <ListCard
          title="Récemment traitées"
          subtitle="Avis rendus, en attente de clôture ou clôturés"
          icon="check"
          query={answered.error ? answered : closed}
          items={treated}
          empty="Aucun avis rendu pour l'instant"
          emptyIcon="stethoscope"
          render={(item) => <TeleRow key={item.id} item={item} showActivity />}
        />
      </div>
      <Notice tone="info" title="Accès aux dossiers">
        Une prise en charge ouvre la lecture du dossier de la patiente, jusqu'à 30 jours après la clôture de la demande. Chaque consultation du dossier est
        tracée.
      </Notice>
    </div>
  );
}

// --- Administration ---------------------------------------------------------------

const PRO_ROLES: { role: Role; tone: "brand" | "accent" | "info" | "warning" | "neutral" }[] = [
  { role: "sage_femme", tone: "brand" },
  { role: "infirmier", tone: "info" },
  { role: "gynecologue", tone: "accent" },
];

/** Comptes actifs par rôle : une requête légère par rôle (seul le total est lu). */
function useActiveAccounts(roles: Role[]) {
  const query = useQuery(
    () =>
      Promise.all(roles.map((role) => api.users.list({ role, is_active: "true", page_size: 1 }).then((page) => [role, page.count] as const))).then(
        (entries) => Object.fromEntries(entries) as Partial<Record<Role, number>>,
      ),
    [roles.join(",")],
    { tags: ["users"] },
  );
  return query;
}

function RecentActivity({ title = "Activité récente" }: { title?: string }) {
  const logs = useQuery(() => api.audit.list({ page: 1 }), [], { tags: ["audit"] });
  return (
    <ListCard
      title={title}
      subtitle="Dernières actions tracées dans le journal d'audit"
      icon="history"
      link={{ to: "/audit", label: "Journal complet" }}
      query={logs}
      items={(logs.data?.results ?? []).slice(0, 8)}
      empty="Aucune activité enregistrée"
      emptyIcon="list"
      render={(log) => (
        <li key={log.id} className="flex items-start justify-between gap-3 py-2.5">
          <span className="min-w-0">
            <span className="block truncate text-[14px] font-medium">{describeAuditAction(log.action)}</span>
            <span className="block truncate text-[12.5px] text-ink-muted">
              {log.actor_email ?? "Anonyme"}
              {log.actor_role ? ` · ${labelOf(ROLE_LABELS, log.actor_role)}` : ""} · {formatRelative(log.occurred_at)}
            </span>
          </span>
          {log.outcome !== "success" && <Badge tone={AUDIT_OUTCOME[log.outcome]?.tone ?? "neutral"}>{AUDIT_OUTCOME[log.outcome]?.label ?? log.outcome}</Badge>}
        </li>
      )}
    />
  );
}

export function AdminHome() {
  const user = useUser();
  const accounts = useActiveAccounts(PRO_ROLES.map((item) => item.role));
  const inactive = useQuery(() => api.users.list({ is_active: "false", page_size: 1 }), [], { tags: ["users"] });
  const data = accounts.data;
  const totalActive = data ? PRO_ROLES.reduce((sum, item) => sum + (data[item.role] ?? 0), 0) : "—";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration de structure"
        title={user.structure_name ?? "Ma structure"}
        description="Équipe, activité agrégée et traçabilité de la structure. Aucune donnée médicale individuelle n'est accessible depuis cet espace."
        actions={
          <ButtonLink to="/utilisateurs?nouveau=1" icon="plus" variant="primary">
            Créer un compte
          </ButtonLink>
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Professionnels actifs" value={totalActive} icon="users" to="/utilisateurs" />
        {PRO_ROLES.map((item) => (
          <StatCard key={item.role} label={labelOf(ROLE_LABELS, item.role)} value={data ? data[item.role] ?? 0 : "—"} hint="Comptes actifs" icon="user" tone={item.tone} to="/utilisateurs" />
        ))}
        <StatCard label="Comptes désactivés" value={countOf(inactive)} icon="lock" tone="neutral" to="/utilisateurs" />
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <StatsPanel />
        </div>
        <div className="space-y-6">
          <div className="grid gap-3">
            <QuickAction to="/utilisateurs" icon="users" title="Comptes" text="Créer, modifier, désactiver" />
            <QuickAction to="/structures" icon="building" title="Ma structure" text="Informations de l'établissement" />
            <QuickAction to="/audit" icon="list" title="Journal d'audit" text="Actions des comptes de la structure" />
          </div>
          <RecentActivity />
        </div>
      </div>
    </div>
  );
}

const ALL_ACCOUNT_ROLES: Role[] = ["patiente", "sage_femme", "infirmier", "gynecologue", "admin"];
const ROLE_TONES: Partial<Record<Role, "brand" | "accent" | "info" | "warning" | "neutral">> = {
  patiente: "accent",
  sage_femme: "brand",
  infirmier: "info",
  gynecologue: "warning",
  admin: "neutral",
};

function monthWindows(count: number) {
  const now = new Date();
  const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  return Array.from({ length: count }, (_, index) => {
    const start = new Date(now.getFullYear(), now.getMonth() - (count - 1 - index), 1);
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
    return {
      key: iso(start).slice(0, 7),
      label: new Intl.DateTimeFormat("fr-FR", { month: "short" }).format(start),
      from: iso(start),
      to: iso(end > now ? now : end),
    };
  });
}

/** Évolution mensuelle : un appel agrégé `/dashboard/stats/` par mois (6 mois). */
function ActivityTrend() {
  const windows = monthWindows(6);
  const trend = useQuery(
    () => Promise.all(windows.map((window) => api.dashboard.stats({ from: window.from, to: window.to }).then((stats) => [window.key, stats] as const))),
    [windows[0].key],
    { tags: ["stats"] },
  );
  const values = Object.fromEntries(
    (trend.data ?? []).map(([key, stats]) => [
      key,
      { consultations: stats.consultations.validated, teleexpertise: stats.teleexpertise.submitted, alerts: stats.alerts.total },
    ]),
  );
  return (
    <Card>
      <CardHeader title="Évolution de l'activité" subtitle="Six derniers mois · toutes structures" icon="chart" />
      {trend.error ? (
        <ErrorState error={trend.error} onRetry={trend.reload} />
      ) : !trend.data ? (
        <Skeleton lines={5} />
      ) : (
        <ColumnChart
          periods={windows}
          values={values}
          series={[
            { key: "consultations", label: "Consultations validées", tone: "brand" },
            { key: "teleexpertise", label: "Téléexpertises soumises", tone: "accent" },
            { key: "alerts", label: "Alertes signalées", tone: "warning" },
          ]}
        />
      )}
    </Card>
  );
}

export function SuperAdminHome() {
  const user = useUser();
  const accounts = useActiveAccounts(ALL_ACCOUNT_ROLES);
  const structures = useQuery(() => api.structures.list({ page_size: 1 }), [], { tags: ["structures"] });
  const { structures: structureList } = useStructures();
  const data = accounts.data;
  const professionals = data ? (data.sage_femme ?? 0) + (data.infirmier ?? 0) + (data.gynecologue ?? 0) : "—";
  const activeStructures = structureList.filter((item) => item.is_active).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Super-administration · ${todayLabel()}`}
        title={`Vue globale · ${user.first_name}`}
        description="Supervision de la plateforme : réseau des structures, comptes, activité agrégée et sécurité. Aucun contenu médical individuel n'est affiché."
        actions={
          <>
            <ButtonLink to="/structures" icon="building" variant="primary">
              Structures
            </ButtonLink>
            <ButtonLink to="/utilisateurs" icon="users">
              Comptes
            </ButtonLink>
          </>
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
        <StatCard label="Comptes patientes" value={data ? data.patiente ?? 0 : "—"} hint="Comptes actifs (dossiers sans compte non inclus)" icon="heart" tone="accent" to="/utilisateurs" />
        <StatCard label="Professionnels actifs" value={professionals} hint="Sages-femmes, infirmier·ères, spécialistes" icon="users" to="/utilisateurs" />
        <StatCard label="Sages-femmes" value={data ? data.sage_femme ?? 0 : "—"} icon="user" tone="brand" to="/utilisateurs" />
        <StatCard label="Infirmier·ères" value={data ? data.infirmier ?? 0 : "—"} icon="user" tone="info" to="/utilisateurs" />
        <StatCard label="Spécialistes" value={data ? data.gynecologue ?? 0 : "—"} hint="Gynécologues-obstétricien·nes" icon="stethoscope" tone="warning" to="/utilisateurs" />
        <StatCard label="Établissements" value={countOf(structures)} hint={structureList.length ? `${activeStructures} actif(s)` : undefined} icon="building" tone="neutral" to="/structures" />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <ActivityTrend />
        </div>
        <Card>
          <CardHeader title="Répartition des comptes actifs" icon="users" />
          {accounts.error ? (
            <ErrorState error={accounts.error} onRetry={accounts.reload} />
          ) : !data ? (
            <Skeleton lines={5} />
          ) : (
            <HorizontalBars
              data={ALL_ACCOUNT_ROLES.map((role) => ({ key: role, label: labelOf(ROLE_LABELS, role), value: data[role] ?? 0, tone: ROLE_TONES[role] }))}
              emptyText="Aucun compte actif."
            />
          )}
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <StatsPanel allowStructureFilter />
        </div>
        <div className="space-y-6">
          <RecentActivity />
          <QuickAction to="/urgence" icon="shieldAlert" title="Accès d'urgence" text="Bris de glace justifié et tracé" />
        </div>
      </div>
    </div>
  );
}
