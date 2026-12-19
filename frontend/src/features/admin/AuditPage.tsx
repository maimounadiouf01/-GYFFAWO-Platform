/** Journal d'audit (`/audit/logs/`) avec filtres serveur. */
import { useState } from "react";
import { api } from "../../api/endpoints";
import { useDebounced, useQuery } from "../../api/hooks";
import type { AuditLog } from "../../api/types";
import { Badge, Card, DataTable, EmptyState, FilterBar, ErrorState, PageHeader, Pagination, SelectField, Skeleton, TextField } from "../../components/ui";
import { formatDateTime } from "../../lib/format";
import { AUDIT_OUTCOME, ROLE_LABELS, describeAuditAction, labelOf } from "../../lib/labels";

export function AuditPage() {
  const [action, setAction] = useState("");
  const [resource, setResource] = useState("");
  const [outcome, setOutcome] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const actionFilter = useDebounced(action.trim(), 400);
  const resourceFilter = useDebounced(resource.trim(), 400);
  const query = useQuery(
    () =>
      api.audit.list({
        page,
        action: actionFilter || undefined,
        resource_type: resourceFilter || undefined,
        outcome: outcome || undefined,
        from: from || undefined,
        to: to || undefined,
      }),
    [page, actionFilter, resourceFilter, outcome, from, to],
  );
  const update = (setter: (value: string) => void) => (value: string) => {
    setter(value);
    setPage(1);
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Journal d'audit" description="Traçabilité des connexions, accès aux dossiers et modifications. Le journal est en lecture seule." />
      <Card padded={false}>
        <FilterBar active={[action, resource, outcome, from, to].filter(Boolean).length}>
          <TextField label="Action" placeholder="ex. patient.read" value={action} onChange={(event) => update(setAction)(event.target.value)} />
          <TextField label="Type de ressource" placeholder="ex. patient" value={resource} onChange={(event) => update(setResource)(event.target.value)} />
          <SelectField label="Résultat" value={outcome} onChange={(event) => update(setOutcome)(event.target.value)} placeholder="Tous" options={Object.entries(AUDIT_OUTCOME).map(([key, value]) => [key, value.label])} />
          <TextField label="Du" type="date" value={from} max={to || undefined} onChange={(event) => update(setFrom)(event.target.value)} />
          <TextField label="Au" type="date" value={to} min={from || undefined} onChange={(event) => update(setTo)(event.target.value)} />
        </FilterBar>
        {query.error ? (
          <div className="p-4 sm:p-5">
            <ErrorState error={query.error} onRetry={query.reload} />
          </div>
        ) : !query.data ? (
          <div className="p-5">
            <Skeleton lines={8} />
          </div>
        ) : query.data.results.length === 0 ? (
          <EmptyState icon="list" title="Aucune entrée" description="Aucune action tracée ne correspond à ces filtres." />
        ) : (
          <>
            <DataTable<AuditLog>
              caption="Journal d'audit"
              rows={query.data.results}
              rowKey={(log) => log.id}
              columns={[
                {
                  key: "action",
                  header: "Action",
                  primary: true,
                  cell: (log) => (
                    <div className="min-w-0">
                      <p className="font-medium">{describeAuditAction(log.action)}</p>
                      <p className="truncate font-mono text-xs text-ink-muted">{log.action}</p>
                      {/* Résumé affiché seulement en présentation carte (mobile). */}
                      <p className="ui-card-only mt-1 text-xs text-ink-muted">
                        {formatDateTime(log.occurred_at)} · {log.actor_email ?? "Anonyme"}
                      </p>
                    </div>
                  ),
                },
                { key: "date", header: "Date", hideInCards: true, cell: (log) => <span className="whitespace-nowrap tabular">{formatDateTime(log.occurred_at)}</span> },
                {
                  key: "actor",
                  header: "Utilisateur",
                  hideInCards: true,
                  cell: (log) => (
                    <div className="min-w-0 max-w-[240px] md:max-w-none">
                      <p className="truncate">{log.actor_email ?? "Anonyme"}</p>
                      {log.actor_role && <p className="text-xs text-ink-muted">{labelOf(ROLE_LABELS, log.actor_role)}</p>}
                    </div>
                  ),
                },
                {
                  key: "resource",
                  header: "Ressource",
                  hideBelow: "xl",
                  isEmpty: (log) => !log.resource_type,
                  cell: (log) => (
                    <div className="min-w-0 max-w-[200px]">
                      <p className="text-sm">{log.resource_type || "—"}</p>
                      {log.resource_id && <p className="truncate font-mono text-xs text-ink-muted" title={log.resource_id}>{log.resource_id}</p>}
                    </div>
                  ),
                },
                {
                  key: "outcome",
                  header: "Résultat",
                  cell: (log) => <Badge tone={AUDIT_OUTCOME[log.outcome]?.tone ?? "neutral"}>{AUDIT_OUTCOME[log.outcome]?.label ?? log.outcome}</Badge>,
                },
                {
                  key: "ip",
                  header: "Adresse IP",
                  hideInCards: true,
                  hideBelow: "lg",
                  isEmpty: (log) => !log.ip_address,
                  cell: (log) => <span className="font-mono text-sm">{log.ip_address ?? "—"}</span>,
                },
              ]}
            />
            <Pagination page={page} count={query.data.count} pageSize={25} hasNext={Boolean(query.data.next)} hasPrevious={Boolean(query.data.previous)} onChange={setPage} />
          </>
        )}
      </Card>
    </div>
  );
}
