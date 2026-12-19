/** Notifications (`/notifications/`), marquage individuel et global. */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../../api/endpoints";
import { useAction, useQuery } from "../../api/hooks";
import type { Notification } from "../../api/types";
import { useUser } from "../../auth/AuthContext";
import { Button, Card, EmptyState, ErrorState, PageHeader, Pagination, Skeleton, Tabs, useToast } from "../../components/ui";
import { formatDateTime, formatRelative } from "../../lib/format";
import type { Role } from "../../api/types";

/** Écran correspondant à la ressource d'une notification, selon le rôle. */
export function notificationTarget(notification: Notification, role: Role): string | null {
  const { resource_type: type, resource_id: id } = notification;
  if (!id) return null;
  if (type === "teleexpertise_request" && role !== "patiente") return `/teleexpertise/${id}`;
  if (type === "appointment") return "/rendez-vous";
  if (type === "self_report" && role !== "patiente") return "/declarations";
  if (type === "alert" && role !== "patiente") return "/alertes";
  if (type === "patient" && role !== "patiente") return `/patientes/${id}`;
  if (role === "patiente" && ["consultation", "document", "prescription", "care_instruction"].includes(type)) return "/mon-dossier";
  return null;
}

export function NotificationsPage() {
  const user = useUser();
  const toast = useToast();
  const navigate = useNavigate();
  const [view, setView] = useState<"unread" | "all">("unread");
  const [page, setPage] = useState(1);
  const query = useQuery(() => api.notifications.list({ unread: view === "unread" ? "true" : undefined, page, page_size: 25 }), [view, page], {
    tags: ["notifications"],
  });
  const read = useAction((id: string) => api.notifications.read(id), { invalidates: ["notifications"] });
  const readAll = useAction(() => api.notifications.readAll(), {
    invalidates: ["notifications"],
    onSuccess: (result) => toast(`${result.marked} notification(s) marquée(s) comme lue(s).`, "success"),
  });

  async function open(notification: Notification) {
    if (!notification.is_read) await read.run(notification.id);
    const target = notificationTarget(notification, user.role);
    if (target) navigate(target);
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Notifications"
        actions={
          <Button icon="check" loading={readAll.busy} onClick={() => void readAll.run()}>
            Tout marquer comme lu
          </Button>
        }
      />
      <Tabs
        label="Filtre"
        value={view}
        onChange={(value) => {
          setView(value);
          setPage(1);
        }}
        tabs={[
          { value: "unread", label: "Non lues" },
          { value: "all", label: "Toutes" },
        ]}
      />
      <Card padded={false}>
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
              {query.data.results.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => void open(item)} className="flex w-full items-start gap-3 px-5 py-4 text-left hover:bg-surface-soft">
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${item.is_read ? "bg-transparent" : "bg-accent-500"}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className={`block ${item.is_read ? "" : "font-semibold"}`}>{item.title}</span>
                      {item.body && <span className="block text-[13.5px] text-ink-soft">{item.body}</span>}
                      <span className="block text-[12.5px] text-ink-muted" title={formatDateTime(item.created_at)}>
                        {formatRelative(item.created_at)}
                        {!item.is_read && " · non lue"}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <Pagination page={page} count={query.data.count} pageSize={25} hasNext={Boolean(query.data.next)} hasPrevious={Boolean(query.data.previous)} onChange={setPage} />
          </>
        )}
      </Card>
    </div>
  );
}
