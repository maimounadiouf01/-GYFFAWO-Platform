/** Journal d'audit (`/audit/logs/`) avec filtres serveur. */
import { useState } from "react";
import { api } from "../../api/endpoints";
import { useDebounced, useQuery } from "../../api/hooks";
import { Badge, Card, EmptyState, ErrorState, PageHeader, Pagination, SelectField, Skeleton, TextField } from "../../components/ui";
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
        <div className="grid gap-3 border-b border-line p-4 md:grid-cols-5">
          <TextField label="Action" placeholder="ex. patient.read" value={action} onChange={(event) => update(setAction)(event.target.value)} />
          <TextField label="Type de ressource" placeholder="ex. patient" value={resource} onChange={(event) => update(setResource)(event.target.value)} />
          <SelectField label="Résultat" value={outcome} onChange={(event) => update(setOutcome)(event.target.value)} placeholder="Tous" options={Object.entries(AUDIT_OUTCOME).map(([key, value]) => [key, value.label])} />
          <TextField label="Du" type="date" value={from} max={to || undefined} onChange={(event) => update(setFrom)(event.target.value)} />
          <TextField label="Au" type="date" value={to} min={from || undefined} onChange={(event) => update(setTo)(event.target.value)} />
        </div>
        {query.error ? (
          <ErrorState error={query.error} onRetry={query.reload} />
        ) : !query.data ? (
          <div className="p-5">
            <Skeleton lines={8} />
          </div>
        ) : query.data.results.length === 0 ? (
          <EmptyState icon="list" title="Aucune entrée" />
        ) : (
          <>
            <div className="ui-table-wrap">
              <table className="ui-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Utilisateur</th>
                    <th>Action</th>
                    <th>Ressource</th>
                    <th>Résultat</th>
                    <th>Adresse IP</th>
                  </tr>
                </thead>
                <tbody>
                  {query.data.results.map((log) => (
                    <tr key={log.id}>
                      <td className="whitespace-nowrap">{formatDateTime(log.occurred_at)}</td>
                      <td>
                        <p>{log.actor_email ?? "Anonyme"}</p>
                        {log.actor_role && <p className="text-[12px] text-ink-muted">{labelOf(ROLE_LABELS, log.actor_role)}</p>}
                      </td>
                      <td>
                        <p className="text-[13.5px]">{describeAuditAction(log.action)}</p>
                        <p className="font-mono text-[11.5px] text-ink-muted">{log.action}</p>
                      </td>
                      <td className="text-[12.5px]">
                        {log.resource_type || "—"}
                        {log.resource_id && <span className="block font-mono text-[11.5px] text-ink-muted">{log.resource_id}</span>}
                      </td>
                      <td>
                        <Badge tone={AUDIT_OUTCOME[log.outcome]?.tone ?? "neutral"}>{AUDIT_OUTCOME[log.outcome]?.label ?? log.outcome}</Badge>
                      </td>
                      <td className="font-mono text-[12.5px]">{log.ip_address ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} count={query.data.count} pageSize={25} hasNext={Boolean(query.data.next)} hasPrevious={Boolean(query.data.previous)} onChange={setPage} />
          </>
        )}
      </Card>
    </div>
  );
}
