/**
 * Notifications (`/notifications/`) : contexte de l'action (auteur, rôle, structure,
 * n° de dossier, statut), filtres par type, état et période, marquage individuel et
 * global, accès direct à l'élément concerné. Actualisation automatique.
 * Aucune donnée médicale n'est contenue dans une notification.
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../../api/endpoints";
import { useAction, usePolling, useQuery } from "../../api/hooks";
import type { Notification } from "../../api/types";
import { useUser } from "../../auth/AuthContext";
import { Icon, type IconName } from "../../components/Icon";
import { Badge, Button, Card, EmptyState, ErrorState, FilterBar, PageHeader, Pagination, SelectField, Skeleton, Tabs, TextField, useToast } from "../../components/ui";
import { formatDateTime, formatRelative } from "../../lib/format";
import { APPOINTMENT_STATUS, ROLE_LABELS, optionsOf, type Tone } from "../../lib/labels";
import { NOTIFICATION_KIND_LABELS, notificationTarget } from "../../lib/notifications";

const KIND_ICON: Record<string, IconName> = {
  appointment: "calendar",
  message: "messages",
  teleexpertise: "stethoscope",
  alert: "alert",
  referral: "route",
  record: "folder",
  declaration: "clipboard",
  security: "shieldAlert",
};

/** Libellé lisible d'un statut recopié dans la notification (valeurs codées du backend). */
const STATUS_LABELS: Record<string, { label: string; tone: Tone }> = {
  ...APPOINTMENT_STATUS,
  pending: { label: "En attente", tone: "info" },
  reviewed: { label: "Prise en compte", tone: "success" },
  submitted: { label: "Envoyée", tone: "info" },
  accepted: { label: "Prise en charge", tone: "brand" },
  info_requested: { label: "Compléments demandés", tone: "warning" },
  answered: { label: "Avis rendu", tone: "success" },
  closed: { label: "Clôturée", tone: "muted" },
  open: { label: "Ouverte", tone: "danger" },
  acknowledged: { label: "Prise en compte", tone: "warning" },
  resolved: { label: "Résolue", tone: "success" },
  sent: { label: "Envoyée", tone: "info" },
  received: { label: "Reçue", tone: "success" },
  decided: { label: "Décidée", tone: "neutral" },
};

export function NotificationsPage() {
  const user = useUser();
  const toast = useToast();
  const navigate = useNavigate();
  const [view, setView] = useState<"unread" | "read" | "all">("unread");
  const [kind, setKind] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const query = useQuery(
    () =>
      api.notifications.list({
        unread: view === "unread" ? "true" : undefined,
        read: view === "read" ? "true" : undefined,
        kind: kind || undefined,
        from: from || undefined,
        to: to || undefined,
        page,
        page_size: 25,
      }),
    [view, kind, from, to, page],
    { tags: ["notifications"] },
  );
  usePolling(query.reload, 30_000);
  const read = useAction((id: string) => api.notifications.read(id), { invalidates: ["notifications"] });
  const readAll = useAction(() => api.notifications.readAll(), {
    invalidates: ["notifications"],
    onSuccess: (result) => toast(`${result.marked} notification(s) marquée(s) comme lue(s).`, "success"),
  });
  const reset = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    setPage(1);
  };

  async function open(notification: Notification) {
    if (!notification.is_read) await read.run(notification.id);
    const target = notificationTarget(notification, user.role);
    if (target) navigate(target);
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Notifications"
        description="Activité qui vous concerne. Ouvrez une notification pour accéder à l'élément, selon vos droits."
        actions={
          <Button icon="check" loading={readAll.busy} onClick={() => void readAll.run()}>
            Tout marquer comme lu
          </Button>
        }
      />
      <Tabs
        label="État des notifications"
        value={view}
        onChange={reset(setView)}
        tabs={[
          { value: "unread", label: "Non lues" },
          { value: "read", label: "Lues" },
          { value: "all", label: "Historique complet" },
        ]}
      />
      <Card padded={false}>
        <FilterBar active={[kind, from, to].filter(Boolean).length}>
          <SelectField label="Type" value={kind} onChange={(event) => reset(setKind)(event.target.value)} placeholder="Tous" options={optionsOf(NOTIFICATION_KIND_LABELS)} />
          <TextField label="Du" type="date" value={from} onChange={(event) => reset(setFrom)(event.target.value)} />
          <TextField label="Au" type="date" value={to} min={from || undefined} onChange={(event) => reset(setTo)(event.target.value)} />
        </FilterBar>
        {query.error ? (
          <ErrorState error={query.error} onRetry={query.reload} />
        ) : !query.data ? (
          <div className="p-5">
            <Skeleton lines={5} />
          </div>
        ) : query.data.results.length === 0 ? (
          <EmptyState icon="bell" title={view === "unread" ? "Aucune notification non lue" : "Aucune notification"} />
        ) : (
          <>
            <ul className="divide-y divide-line">
              {query.data.results.map((item) => {
                const status = item.status ? STATUS_LABELS[item.status] : undefined;
                const target = notificationTarget(item, user.role);
                return (
                  <li key={item.id}>
                    <button type="button" onClick={() => void open(item)} className="flex w-full items-start gap-3 px-4 py-4 text-left hover:bg-surface-soft sm:px-5">
                      <span className={`ui-stat-icon mt-0.5 shrink-0 ui-tone-${item.is_read ? "muted" : "brand"}`} aria-hidden="true">
                        <Icon name={KIND_ICON[item.kind] ?? "bell"} size={17} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className={item.is_read ? "" : "font-semibold"}>{item.title}</span>
                          {!item.is_read && <span className="h-2 w-2 rounded-full bg-accent-500" aria-label="Non lue" />}
                        </span>
                        {item.body && <span className="block text-base text-ink-soft">{item.body}</span>}
                        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">
                          <Badge tone="neutral">{NOTIFICATION_KIND_LABELS[item.kind] ?? item.kind}</Badge>
                          {status && <Badge tone={status.tone}>{status.label}</Badge>}
                          {item.actor_name && (
                            <span>
                              {item.actor_name}
                              {item.actor_role && ` · ${ROLE_LABELS[item.actor_role]}`}
                            </span>
                          )}
                          {item.structure_name && <span>{item.structure_name}</span>}
                          {item.record_number && <span className="font-mono">Dossier {item.record_number}</span>}
                          <span title={formatDateTime(item.created_at)}>{formatRelative(item.created_at)}</span>
                        </span>
                      </span>
                      {target && <Icon name="chevronRight" size={16} className="mt-2 shrink-0 text-ink-muted" />}
                    </button>
                  </li>
                );
              })}
            </ul>
            <Pagination page={page} count={query.data.count} pageSize={25} hasNext={Boolean(query.data.next)} hasPrevious={Boolean(query.data.previous)} onChange={setPage} />
          </>
        )}
      </Card>
    </div>
  );
}
