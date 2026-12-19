/** Demandes de téléexpertise / téléassistance (`/teleexpertise/requests/`). */
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../../api/endpoints";
import { useQuery } from "../../api/hooks";
import { isPoolItem, type TeleStatus } from "../../api/types";
import { useUser } from "../../auth/AuthContext";
import { Badge, ButtonLink, Card, EmptyState, ErrorState, Notice, PageHeader, Pagination, SelectField, Skeleton, Tabs } from "../../components/ui";
import { formatDateTime, formatRelative, fullName } from "../../lib/format";
import { TELE_MODE_LABELS, TELE_PRIORITY, TELE_STATUS } from "../../lib/labels";
import { isFieldClinician, isSpecialist } from "../../lib/roles";
import { usePatients } from "../shared/lookups";

export function TeleListPage() {
  const user = useUser();
  const specialist = isSpecialist(user.role);
  const [params, setParams] = useSearchParams();
  const scope = specialist ? ((params.get("vue") as "pool" | "mine") ?? "pool") : undefined;
  const [status, setStatus] = useState<TeleStatus | "">("");
  const [page, setPage] = useState(1);
  const query = useQuery(() => api.tele.list({ scope, status: status || undefined, page }), [scope, status, page], { tags: ["tele"] });
  const results = query.data?.results ?? [];
  const names = usePatients(results.filter((item) => !isPoolItem(item)).map((item) => (isPoolItem(item) ? null : item.patient)));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Téléexpertise"
        description={
          specialist
            ? "File commune des demandes soumises et demandes que vous avez prises en charge."
            : "Demandes d'avis spécialisé de votre structure : brouillon, soumission, échanges, avis et clôture."
        }
        actions={
          isFieldClinician(user.role) && (
            <ButtonLink to="/teleexpertise/nouvelle" variant="primary" icon="plus">
              Nouvelle demande
            </ButtonLink>
          )
        }
      />
      {specialist && (
        <Tabs
          label="Vue"
          value={scope ?? "pool"}
          onChange={(value) => {
            setParams({ vue: value }, { replace: true });
            setPage(1);
          }}
          tabs={[
            { value: "pool", label: "File commune" },
            { value: "mine", label: "Mes demandes" },
          ]}
        />
      )}
      {specialist && scope === "pool" && (
        <Notice tone="info">L'identité et le résumé clinique ne sont visibles qu'après prise en charge de la demande.</Notice>
      )}
      <Card padded={false}>
        {!(specialist && scope === "pool") && (
          <div className="border-b border-line p-4 sm:max-w-xs">
            <SelectField
              label="Statut"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as TeleStatus | "");
                setPage(1);
              }}
              placeholder="Tous les statuts"
              options={Object.entries(TELE_STATUS).map(([key, value]) => [key, value.label])}
            />
          </div>
        )}
        {query.error ? (
          <ErrorState error={query.error} onRetry={query.reload} />
        ) : !query.data ? (
          <div className="p-5">
            <Skeleton lines={5} />
          </div>
        ) : results.length === 0 ? (
          <EmptyState icon="stethoscope" title="Aucune demande" />
        ) : (
          <>
            <ul className="divide-y divide-line">
              {results.map((item) => (
                <li key={item.id}>
                  <Link to={`/teleexpertise/${item.id}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-surface-soft">
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{item.reason}</span>
                      <span className="block text-[13px] text-ink-muted">
                        {TELE_MODE_LABELS[item.mode]} ·{" "}
                        {isPoolItem(item) ? item.requester_structure_name : fullName(names[item.patient] ?? undefined) || "Patiente"} ·{" "}
                        {item.submitted_at ? `soumise ${formatRelative(item.submitted_at)}` : `créée le ${formatDateTime((item as { created_at?: string }).created_at)}`}
                      </span>
                    </span>
                    <span className="flex flex-wrap gap-1.5">
                      {item.priority !== "routine" && <Badge tone={TELE_PRIORITY[item.priority].tone}>{TELE_PRIORITY[item.priority].label}</Badge>}
                      <Badge tone={TELE_STATUS[item.status].tone}>{TELE_STATUS[item.status].label}</Badge>
                    </span>
                  </Link>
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
