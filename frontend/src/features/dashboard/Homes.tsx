/**
 * Tableaux de bord des professionnels et des administrateurs.
 * Principe : quatre indicateurs essentiels au plus, puis ce qui demande une action, puis le
 * détail. Les statistiques complètes sont sur la page « Statistiques ».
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
import { Badge, ButtonLink, Card, CardHeader, EmptyState, ErrorState, PageHeader, Skeleton, StatCard, StatGrid } from "../../components/ui";
import { dayKey, formatDate, formatDateTime, formatRelative, formatTime, fullName, todayISO } from "../../lib/format";
import {
  ALERT_SEVERITY,
  APPOINTMENT_STATUS,
  AUDIT_OUTCOME,
  CONSULTATION_KIND_LABELS,
  CONSULTATION_STATUS,
  ROLE_LABELS,
  TELE_MODE_LABELS,
  TELE_PRIORITY,
  TELE_STATUS,
  describeAuditAction,
  labelOf,
  type Tone,
} from "../../lib/labels";
import { usePatients, useStructures } from "../shared/lookups";

// --- Éléments communs ----------------------------------------------------------

function greeting() {
  return new Date().getHours() < 18 ? "Bonjour" : "Bonsoir";
}

function todayLabel() {
  return new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
}

function daysAgoISO(days: number) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date.toISOString().slice(0, 10);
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
  subtitle?: ReactNode;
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
        <ul className="-my-1 space-y-0.5">{items.map(render)}</ul>
      )}
    </Card>
  );
}

/** Une tâche du panneau « À traiter » : un libellé, un volume réel et la page où agir. */
interface Task {
  key: string;
  icon: IconName;
  label: string;
  count: number | undefined;
  to: string;
  tone: Tone;
}

/** Panneau « À traiter » : ce qui attend une action, avec un accès direct à la page concernée. */
function TaskPanel({ tasks, loading, error, onRetry }: { tasks: Task[]; loading: boolean; error?: unknown; onRetry?: () => void }) {
  const pending = tasks.filter((task) => (task.count ?? 0) > 0);
  return (
    <Card>
      <CardHeader title="À traiter" subtitle="Ce qui attend une action de votre part" icon="inbox" />
      {error ? (
        <ErrorState error={error} onRetry={onRetry} />
      ) : loading ? (
        <Skeleton lines={4} />
      ) : pending.length === 0 ? (
        <EmptyState compact icon="check" title="Rien en attente" description="Toutes les demandes ont été traitées." />
      ) : (
        <ul className="-my-1 space-y-0.5">
          {pending.map((task) => (
            <li key={task.key}>
              <Link to={task.to} className="ui-row-link">
                <span className="flex min-w-0 items-center gap-3">
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] ui-tone-${task.tone}`}>
                    <Icon name={task.icon} size={16} />
                  </span>
                  <span className="truncate font-medium">{task.label}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="text-md font-semibold tabular">{task.count}</span>
                  <Icon name="chevronRight" size={16} className="text-ink-muted" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

const PRIORITY_RANK: Record<TelePriority, number> = { emergency: 0, urgent: 1, routine: 2 };
const SEVERITY_RANK: Record<AlertSeverity, number> = { critical: 0, warning: 1, info: 2 };

function TeleRow({ item, showActivity = false, patientName }: { item: TeleListItem; showActivity?: boolean; patientName?: string }) {
  const when = showActivity && !isPoolItem(item) ? item.updated_at : item.submitted_at;
  return (
    <li key={item.id}>
      <Link to={`/teleexpertise/${item.id}`} className="ui-row-link">
        <span className="min-w-0">
          <span className="ui-row-title">{item.reason}</span>
          <span className="ui-row-meta">
            {patientName ?? item.requester_structure_name ?? TELE_MODE_LABELS[item.mode]} · {formatRelative(when) || "non soumise"}
          </span>
        </span>
        <span className="flex shrink-0 flex-wrap justify-end gap-1">
          {item.priority !== "routine" && <Badge tone={TELE_PRIORITY[item.priority].tone}>{TELE_PRIORITY[item.priority].label}</Badge>}
          <Badge tone={TELE_STATUS[item.status].tone}>{TELE_STATUS[item.status].label}</Badge>
        </span>
      </Link>
    </li>
  );
}

const countOf = (query: { data?: { count: number } }) => query.data?.count ?? "—";

/** Séances de téléassistance planifiées (à venir ou en cours depuis moins de 2 h). */
function upcomingSessions(items: TeleListItem[]) {
  const from = Date.now() - 2 * 3_600_000;
  return items
    .flatMap((item) => (isPoolItem(item) ? [] : [item]))
    .filter((item) => item.mode === "teleassistance" && item.session_scheduled_at && ["accepted", "info_requested", "answered"].includes(item.status))
    .filter((item) => new Date(item.session_scheduled_at as string).getTime() >= from)
    .sort((a, b) => (a.session_scheduled_at as string).localeCompare(b.session_scheduled_at as string));
}

function SessionsCard({ items, label }: { items: ReturnType<typeof upcomingSessions>; label: (item: ReturnType<typeof upcomingSessions>[number]) => string }) {
  if (items.length === 0) return null;
  return (
    <Card>
      <CardHeader title="Séances de téléassistance" subtitle="Séances vidéo planifiées par ordre chronologique" icon="video" />
      <ul className="-my-1 space-y-0.5">
        {items.slice(0, 5).map((item) => {
          const start = item.session_scheduled_at as string;
          const isToday = dayKey(start) === dayKey(new Date());
          return (
            <li key={item.id}>
              <Link to={`/teleexpertise/${item.id}`} className="ui-row-link">
                <span className="min-w-0">
                  <span className="ui-row-title">
                    {isToday ? "Aujourd'hui" : formatDate(start)} à {formatTime(start)}
                  </span>
                  <span className="ui-row-meta">{label(item)}</span>
                </span>
                <Icon name="chevronRight" size={16} className="shrink-0 text-ink-muted" />
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

// --- Sage-femme / infirmier·ère -------------------------------------------------

export function ClinicianHome() {
  const user = useUser();
  const patients = useQuery(() => api.patients.list({ page_size: 1 }), [], { tags: ["patients"] });
  const consultations = useQuery(() => api.care.consultations.list({ page_size: 50 }), [], { tags: ["consultations"] });
  const appointments = useQuery(() => api.appointments.list({ upcoming: "true", ordering: "date", page_size: 50 }), [], { tags: ["appointments"] });
  const requests = useQuery(() => api.appointments.list({ status: "requested", page_size: 1 }), [], { tags: ["appointments"] });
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
  const awaitingSpecialist = activeTele.filter((item) => item.status === "submitted" || item.status === "accepted").length;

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
  const attention = [...byPatient.values()].sort((a, b) => SEVERITY_RANK[a.worst.severity] - SEVERITY_RANK[b.worst.severity]).slice(0, 5);
  const criticalCount = (alerts.data?.results ?? []).filter((item) => item.severity === "critical").length;

  const names = usePatients([
    ...attention.map((item) => item.patient),
    ...nextAppointments.map((item) => item.patient),
    ...recent.slice(0, 5).map((item) => item.patient),
    ...activeTele.slice(0, 5).flatMap((item) => (isPoolItem(item) ? [] : [item.patient])),
  ]);
  const patientName = (id: string | null | undefined, fallback = "Patiente") => (id && fullName(names[id] ?? undefined)) || fallback;

  const tasks: Task[] = [
    { key: "requests", icon: "calendar", label: "Demandes de rendez-vous", count: requests.data?.count, to: "/rendez-vous", tone: "info" },
    { key: "reports", icon: "message", label: "Déclarations de patientes à lire", count: reports.data?.count, to: "/declarations", tone: "accent" },
    { key: "answered", icon: "check", label: "Avis reçus à clôturer", count: tele.data ? opinionsToClose : undefined, to: "/teleexpertise", tone: "success" },
    { key: "info", icon: "clock", label: "Compléments demandés par un spécialiste", count: tele.data ? infoRequested : undefined, to: "/teleexpertise", tone: "warning" },
  ];
  const pendingTotal = requests.data && reports.data && tele.data ? requests.data.count + reports.data.count + opinionsToClose + infoRequested : "—";
  const taskError = requests.error ?? reports.error ?? tele.error;
  const taskPanel = (
    <TaskPanel
      tasks={tasks}
      loading={!requests.data || !reports.data || !tele.data}
      error={taskError}
      onRetry={() => {
        requests.reload();
        reports.reload();
        tele.reload();
      }}
    />
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`${user.structure_name ?? "Espace soignant"} · ${todayLabel()}`}
        title={`${greeting()} ${user.first_name}`}
        actions={
          <>
            <ButtonLink to="/patientes?nouvelle=1" icon="plus" variant="primary">
              Nouvelle patiente
            </ButtonLink>
            <ButtonLink to="/rendez-vous" icon="calendar">
              Rendez-vous
            </ButtonLink>
            <ButtonLink to="/teleexpertise/nouvelle" icon="stethoscope">
              Demander un avis
            </ButtonLink>
          </>
        }
      />

      <StatGrid>
        <StatCard label="Patientèle suivie" value={countOf(patients)} hint="Dossiers de la structure" icon="users" to="/patientes" />
        <StatCard
          label="Consultations du jour"
          value={consultations.data ? todayConsultations.length : "—"}
          hint={consultations.data ? (drafts.length ? `${drafts.length} brouillon(s) à valider` : "Aucun brouillon en attente") : undefined}
          icon="clipboard"
          tone={drafts.length ? "warning" : "brand"}
        />
        <StatCard
          label="Alertes ouvertes"
          value={countOf(alerts)}
          hint={alerts.data ? `${criticalCount} critique(s)` : undefined}
          icon="alert"
          tone={criticalCount ? "danger" : alerts.data?.count ? "warning" : "success"}
          to="/alertes"
        />
        <StatCard label="Actions en attente" value={pendingTotal} hint="Rendez-vous, déclarations, retours d'avis" icon="inbox" tone={typeof pendingTotal === "number" && pendingTotal > 0 ? "info" : "success"} />
      </StatGrid>

      {/* Sur mobile et tablette, ce qui demande une action passe avant le détail. */}
      <div className="xl:hidden">{taskPanel}</div>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="min-w-0 space-y-6 xl:col-span-2">
          <ListCard
            title="Dossiers nécessitant une attention"
            subtitle="Patientes ayant une alerte ouverte, la plus grave en premier"
            icon="shieldAlert"
            link={{ to: "/alertes", label: "Alertes" }}
            query={alerts}
            items={attention}
            empty="Aucun dossier en alerte"
            render={(entry) => (
              <li key={entry.patient}>
                <Link to={`/patientes/${entry.patient}?onglet=alertes`} className="ui-row-link">
                  <span className="min-w-0">
                    <span className="ui-row-title">{patientName(entry.patient)}</span>
                    <span className="ui-row-meta">
                      {entry.worst.title} · {formatRelative(entry.worst.created_at)}
                      {entry.count > 1 ? ` · ${entry.count} alertes` : ""}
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
            title="Rendez-vous à venir"
            subtitle={appointments.data ? `${todayAppointments.length} aujourd'hui · ${upcoming.length} à venir` : "Confirmés et demandés, par ordre chronologique"}
            icon="calendar"
            link={{ to: "/rendez-vous", label: "Agenda" }}
            query={appointments}
            items={nextAppointments}
            empty="Aucun rendez-vous à venir"
            emptyIcon="calendar"
            render={(item) => {
              const start = item.scheduled_start ?? item.requested_start;
              const isToday = dayKey(start) === today;
              return (
                <li key={item.id} className="flex items-center gap-3 py-2 sm:gap-4">
                  <span className={`flex w-[68px] shrink-0 flex-col items-center rounded-[8px] px-1.5 py-1.5 ${isToday ? "bg-brand-50 text-brand-800" : "bg-canvas text-ink-soft"}`}>
                    <span className="text-2xs font-semibold uppercase">{isToday ? "Auj." : formatDate(start).replace(/ \d{4}$/, "")}</span>
                    <span className="text-base font-semibold tabular">{formatTime(start)}</span>
                  </span>
                  <span className="min-w-0 flex-1">
                    {item.patient ? (
                      <Link to={`/patientes/${item.patient}`} className="ui-row-title hover:text-brand-700">
                        {patientName(item.patient)}
                      </Link>
                    ) : (
                      <span className="ui-row-title">Patiente (compte non relié)</span>
                    )}
                    <span className="ui-row-meta">{item.reason || "Motif non précisé"}</span>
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
                <Link to={`/patientes/${item.patient}?onglet=consultations`} className="ui-row-link">
                  <span className="min-w-0">
                    <span className="ui-row-title">{patientName(item.patient)}</span>
                    <span className="ui-row-meta">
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

        <div className="min-w-0 space-y-6">
          <div className="hidden xl:block">{taskPanel}</div>
          <SessionsCard items={upcomingSessions(activeTele)} label={(item) => `${patientName(item.patient)} · ${item.specialist_name ? `Dr ${item.specialist_name}` : "Spécialiste"}`} />
          <ListCard
            title="Échanges avec les spécialistes"
            subtitle={tele.data ? `${activeTele.length} demande(s) active(s) · ${awaitingSpecialist} chez un spécialiste` : "Demandes d'avis actives, dernière activité en premier"}
            icon="stethoscope"
            link={{ to: "/teleexpertise", label: "Toutes" }}
            query={tele}
            items={activeTele.slice(0, 5)}
            empty="Aucune demande d'avis en cours"
            emptyIcon="stethoscope"
            render={(item) => <TeleRow key={item.id} item={item} showActivity patientName={isPoolItem(item) ? undefined : patientName(item.patient)} />}
          />
        </div>
      </div>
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
  const treatedCount = answered.data && closed.data ? answered.data.count + closed.data.count : null;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Espace spécialiste · ${todayLabel()}`}
        title={`${greeting()} Dr ${user.last_name}`}
        actions={
          <ButtonLink to="/teleexpertise" variant="primary" iconRight="arrowRight">
            Ouvrir les demandes
          </ButtonLink>
        }
      />
      <StatGrid>
        <StatCard
          label="En attente de prise en charge"
          value={pool.data && addressed.data ? pool.data.count + addressed.data.count : "—"}
          hint={addressed.data?.count ? `Dont ${addressed.data.count} adressée(s) à vous` : "File commune"}
          icon="inbox"
          tone="info"
          to="/teleexpertise"
        />
        <StatCard label="Demandes prioritaires" value={pool.data && addressed.data ? urgent : "—"} hint="Urgentes et très urgentes" icon="alert" tone={urgent ? "danger" : "success"} to="/teleexpertise" />
        <StatCard label="Avis à rédiger" value={countOf(toAnswer)} hint="Demandes prises en charge" icon="edit" tone="accent" to="/teleexpertise?vue=mine" />
        <StatCard label="Compléments attendus" value={countOf(waitingInfo)} hint="En attente du demandeur" icon="clock" tone="warning" to="/teleexpertise?vue=mine" />
      </StatGrid>
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="min-w-0 space-y-6 xl:col-span-2">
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
        </div>
        <div className="min-w-0 space-y-6">
          <SessionsCard
            items={upcomingSessions([...(toAnswer.data?.results ?? []), ...(waitingInfo.data?.results ?? []), ...(answered.data?.results ?? [])])}
            label={(item) => `${item.requester_structure_name}${item.patient_record_number ? ` · Dossier ${item.patient_record_number}` : ""}`}
          />
          <ListCard
            title="En attente de compléments"
            subtitle="Informations demandées au soignant"
            icon="clock"
            query={waitingInfo}
            items={(waitingInfo.data?.results ?? []).slice(0, 5)}
            empty="Aucun complément attendu"
            render={(item) => <TeleRow key={item.id} item={item} showActivity />}
          />
          <ListCard
            title="Activité récente"
            subtitle={treatedCount !== null ? `${treatedCount} demande(s) traitée(s) au total` : "Avis rendus et demandes clôturées"}
            icon="check"
            link={{ to: "/teleexpertise?vue=mine", label: "Historique" }}
            query={answered.error ? answered : closed}
            items={treated}
            empty="Aucun avis rendu pour l'instant"
            emptyIcon="stethoscope"
            render={(item) => <TeleRow key={item.id} item={item} showActivity />}
          />
          <p className="flex gap-2 px-1 text-xs text-ink-muted">
            <Icon name="info" size={14} className="mt-0.5 shrink-0" />
            Une prise en charge ouvre la lecture du dossier jusqu'à 30 jours après la clôture. Chaque consultation du dossier est tracée.
          </p>
        </div>
      </div>
    </div>
  );
}

// --- Administration ---------------------------------------------------------------

const PRO_ROLES: Role[] = ["sage_femme", "infirmier", "gynecologue"];
const ROLE_TONES: Partial<Record<Role, Tone>> = {
  patiente: "accent",
  sage_femme: "brand",
  infirmier: "sage",
  gynecologue: "warning",
  admin: "neutral",
};

/** Comptes actifs par rôle : une requête légère par rôle (seul le total est lu). */
function useActiveAccounts(roles: Role[]) {
  return useQuery(
    () =>
      Promise.all(roles.map((role) => api.users.list({ role, is_active: "true", page_size: 1 }).then((page) => [role, page.count] as const))).then(
        (entries) => Object.fromEntries(entries) as Partial<Record<Role, number>>,
      ),
    [roles.join(",")],
    { tags: ["users"] },
  );
}

function RecentActivity({ limit = 8 }: { limit?: number }) {
  const logs = useQuery(() => api.audit.list({ page: 1, page_size: 100 }), [], { tags: ["audit"] });
  // Chaque lecture du journal est elle-même journalisée (y compris par ce tableau de bord), de
  // même que chaque affichage de liste : ces entrées sont écartées ici pour laisser voir les
  // actions ; le journal complet les conserve toutes.
  const activity = (logs.data?.results ?? []).filter((log) => !log.action.startsWith("audit.") && !log.action.endsWith(".list"));
  return (
    <ListCard
      title="Activité récente"
      subtitle="Dernières actions tracées, hors simples affichages de listes"
      icon="history"
      link={{ to: "/audit", label: "Journal" }}
      query={logs}
      items={activity.slice(0, limit)}
      empty="Aucune activité enregistrée"
      emptyIcon="list"
      render={(log) => (
        <li key={log.id} className="flex items-start justify-between gap-3 py-2">
          <span className="min-w-0">
            <span className="ui-row-title">{describeAuditAction(log.action)}</span>
            <span className="ui-row-meta">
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

function AccountsBreakdown({ roles, title }: { roles: Role[]; title: string }) {
  const accounts = useActiveAccounts(roles);
  const data = accounts.data;
  return (
    <Card>
      <CardHeader title={title} subtitle="Comptes actifs par rôle" icon="users" />
      {accounts.error ? (
        <ErrorState error={accounts.error} onRetry={accounts.reload} />
      ) : !data ? (
        <Skeleton lines={4} />
      ) : (
        <HorizontalBars data={roles.map((role) => ({ key: role, label: labelOf(ROLE_LABELS, role), value: data[role] ?? 0, tone: ROLE_TONES[role] }))} emptyText="Aucun compte actif." />
      )}
    </Card>
  );
}

function ShortcutList({ items }: { items: { to: string; icon: IconName; label: string; text: string }[] }) {
  return (
    <Card>
      <CardHeader title="Raccourcis" icon="arrowRight" />
      <ul className="-my-1 space-y-0.5">
        {items.map((item) => (
          <li key={item.to}>
            <Link to={item.to} className="ui-row-link">
              <span className="flex min-w-0 items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-brand-50 text-brand-700">
                  <Icon name={item.icon} size={16} />
                </span>
                <span className="min-w-0">
                  <span className="ui-row-title">{item.label}</span>
                  <span className="ui-row-meta">{item.text}</span>
                </span>
              </span>
              <Icon name="chevronRight" size={16} className="shrink-0 text-ink-muted" />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function AdminHome() {
  const user = useUser();
  const accounts = useActiveAccounts(PRO_ROLES);
  const inactive = useQuery(() => api.users.list({ is_active: "false", page_size: 1 }), [], { tags: ["users"] });
  const month = useQuery(() => api.dashboard.stats({ from: daysAgoISO(30), to: todayISO() }), [], { tags: ["stats"] });
  const data = accounts.data;
  const totalActive = data ? PRO_ROLES.reduce((sum, role) => sum + (data[role] ?? 0), 0) : "—";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Administration de structure · ${todayLabel()}`}
        title={user.structure_name ?? "Ma structure"}
        description="Équipe et traçabilité de la structure. Aucune donnée médicale individuelle n'est accessible depuis cet espace."
        actions={
          <ButtonLink to="/utilisateurs?nouveau=1" icon="plus" variant="primary">
            Créer un compte
          </ButtonLink>
        }
      />
      <StatGrid>
        <StatCard
          label="Professionnels actifs"
          value={totalActive}
          hint={data ? `${data.sage_femme ?? 0} SF · ${data.infirmier ?? 0} inf. · ${data.gynecologue ?? 0} spéc.` : undefined}
          icon="users"
          to="/utilisateurs"
        />
        <StatCard label="Comptes désactivés" value={countOf(inactive)} hint="Conservés, sans accès" icon="lock" tone="neutral" to="/utilisateurs" />
        <StatCard label="Consultations validées" value={month.data ? month.data.consultations.validated : "—"} hint="30 derniers jours" icon="clipboard" tone="info" to="/statistiques" />
        <StatCard
          label="Alertes ouvertes"
          value={month.data ? month.data.alerts.open : "—"}
          hint="Structure, toutes patientes"
          icon="alert"
          tone={month.data?.alerts.open ? "warning" : "success"}
          to="/statistiques"
        />
      </StatGrid>
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2">
          <RecentActivity limit={10} />
        </div>
        <div className="min-w-0 space-y-6">
          <AccountsBreakdown roles={PRO_ROLES} title="Équipe" />
          <ShortcutList
            items={[
              { to: "/utilisateurs", icon: "users", label: "Comptes", text: "Créer, modifier, désactiver" },
              { to: "/statistiques", icon: "activity", label: "Statistiques", text: "Activité agrégée par période" },
              { to: "/structures", icon: "building", label: "Ma structure", text: "Informations de l'établissement" },
            ]}
          />
        </div>
      </div>
    </div>
  );
}

const ALL_ACCOUNT_ROLES: Role[] = ["patiente", "sage_femme", "infirmier", "gynecologue", "admin"];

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
      <CardHeader
        title="Évolution de l'activité"
        subtitle="Six derniers mois · toutes structures"
        icon="chart"
        actions={
          <ButtonLink to="/statistiques" size="sm" variant="ghost" iconRight="arrowRight">
            Statistiques
          </ButtonLink>
        }
      />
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
            { key: "teleexpertise", label: "Téléexpertises soumises", tone: "sage" },
            { key: "alerts", label: "Alertes signalées", tone: "warning" },
          ]}
        />
      )}
    </Card>
  );
}

/** Indicateurs de fonctionnement : disponibilité de l'API, refus d'accès tracés, délai d'avis. */
function PlatformHealth() {
  const ready = useQuery(() => api.health.ready(), []);
  const denied = useQuery(() => api.audit.list({ outcome: "denied", from: daysAgoISO(7) }), [], { tags: ["audit"] });
  const month = useQuery(() => api.dashboard.stats({ from: daysAgoISO(30), to: todayISO() }), [], { tags: ["stats"] });
  const hours = month.data?.teleexpertise.average_response_hours;
  const rows: { key: string; label: string; value: ReactNode; to?: string }[] = [
    {
      key: "api",
      label: "Service et base de données",
      value: ready.error ? <Badge tone="danger" dot>Indisponibles</Badge> : ready.data ? <Badge tone="success" dot>Opérationnels</Badge> : <span className="text-ink-muted">…</span>,
    },
    {
      key: "denied",
      label: "Accès refusés (7 jours)",
      value: denied.error ? "—" : denied.data ? <Badge tone={denied.data.count ? "warning" : "success"}>{denied.data.count}</Badge> : "…",
      to: "/audit",
    },
    {
      key: "tele",
      label: "Délai moyen d'avis (30 jours)",
      value: month.error ? "—" : !month.data ? "…" : hours === null || hours === undefined ? <span className="text-ink-muted">Aucun avis</span> : <span className="font-semibold tabular">{hours} h</span>,
      to: "/statistiques",
    },
    {
      key: "open",
      label: "Alertes ouvertes (réseau)",
      value: month.error ? "—" : month.data ? <span className="font-semibold tabular">{month.data.alerts.open}</span> : "…",
      to: "/statistiques",
    },
  ];
  return (
    <Card>
      <CardHeader title="Fonctionnement de la plateforme" icon="activity" />
      <ul className="-my-1 divide-y divide-line">
        {rows.map((row) => {
          const content = (
            <>
              <span className="min-w-0 truncate text-ink-soft">{row.label}</span>
              <span className="shrink-0">{row.value}</span>
            </>
          );
          return (
            <li key={row.key}>
              {row.to ? (
                <Link to={row.to} className="flex items-center justify-between gap-3 py-2.5 hover:text-brand-700">
                  {content}
                </Link>
              ) : (
                <div className="flex items-center justify-between gap-3 py-2.5">{content}</div>
              )}
            </li>
          );
        })}
      </ul>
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
  const totalUsers = data ? ALL_ACCOUNT_ROLES.reduce((sum, role) => sum + (data[role] ?? 0), 0) : "—";
  const activeStructures = structureList.filter((item) => item.is_active).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Super-administration · ${todayLabel()}`}
        title="Vue globale"
        description={`Bonjour ${user.first_name}. Réseau, comptes, activité agrégée et sécurité. Aucun contenu médical individuel n'est affiché.`}
        actions={
          <>
            <ButtonLink to="/utilisateurs?nouveau=1" icon="plus" variant="primary">
              Créer un compte
            </ButtonLink>
            <ButtonLink to="/structures" icon="building">
              Structures
            </ButtonLink>
          </>
        }
      />
      <StatGrid>
        <StatCard label="Utilisateurs actifs" value={totalUsers} hint="Tous rôles (hors super-admin)" icon="users" to="/utilisateurs" />
        <StatCard label="Patientèle" value={data ? data.patiente ?? 0 : "—"} hint="Comptes patientes actifs" icon="heart" tone="accent" to="/utilisateurs" />
        <StatCard
          label="Professionnels actifs"
          value={professionals}
          hint={data ? `${data.sage_femme ?? 0} SF · ${data.infirmier ?? 0} inf. · ${data.gynecologue ?? 0} spéc.` : undefined}
          icon="stethoscope"
          tone="info"
          to="/utilisateurs"
        />
        <StatCard
          label="Structures actives"
          value={structureList.length ? activeStructures : "—"}
          hint={structures.data ? `Sur ${structures.data.count} au total` : undefined}
          icon="building"
          tone="neutral"
          to="/structures"
        />
      </StatGrid>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2">
          <ActivityTrend />
        </div>
        <div className="min-w-0">
          <AccountsBreakdown roles={ALL_ACCOUNT_ROLES} title="Répartition des comptes" />
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2">
          <RecentActivity />
        </div>
        <div className="min-w-0 space-y-6">
          <PlatformHealth />
          <ShortcutList
            items={[
              { to: "/urgence", icon: "shieldAlert", label: "Accès d'urgence", text: "Bris de glace justifié et tracé" },
              { to: "/audit", icon: "list", label: "Journal d'audit", text: "Toutes les actions tracées" },
            ]}
          />
        </div>
      </div>
    </div>
  );
}
