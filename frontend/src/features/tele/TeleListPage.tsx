/**
 * Demandes de téléexpertise / téléassistance (`/teleexpertise/requests/`).
 * Filtres serveur (statut, urgence), tri « urgentes d'abord », actualisation
 * automatique. En file commune, le spécialiste ne voit ni identité ni résumé.
 */
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../../api/endpoints";
import { usePolling, useQuery } from "../../api/hooks";
import { isPoolItem, type TeleListItem, type TeleStatus } from "../../api/types";
import { Icon } from "../../components/Icon";
import { useUser } from "../../auth/AuthContext";
import { Badge, ButtonLink, Card, DataTable, EmptyState, ErrorState, FilterBar, Notice, PageHeader, Pagination, SelectField, Skeleton, Tabs } from "../../components/ui";
import { formatDate, formatDateTime, formatRelative, fullName } from "../../lib/format";
import { TELE_MODE_LABELS, TELE_PRIORITY, TELE_STATUS } from "../../lib/labels";
import { isFieldClinician, isSpecialist } from "../../lib/roles";
import { usePatients } from "../shared/lookups";

export function TeleListPage() {
  const user = useUser();
  const specialist = isSpecialist(user.role);
  const [params, setParams] = useSearchParams();
  const scope = specialist ? ((params.get("vue") as "pool" | "mine") ?? "pool") : undefined;
  const [status, setStatus] = useState<TeleStatus | "">("");
  const navigate = useNavigate();
  const isPoolScope = specialist && scope === "pool";
  const [priority, setPriority] = useState("");
  const [ordering, setOrdering] = useState<"" | "urgency">(specialist ? "urgency" : "");
  const [page, setPage] = useState(1);
  const query = useQuery(
    () => api.tele.list({ scope, status: status || undefined, priority: priority || undefined, ordering: ordering || undefined, page }),
    [scope, status, priority, ordering, page],
    { tags: ["tele"] },
  );
  usePolling(query.reload, 60_000);
  const results = query.data?.results ?? [];
  const names = usePatients(results.map((item) => (isPoolItem(item) ? null : item.patient)));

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
        <FilterBar active={[status, priority].filter(Boolean).length}>
          {!isPoolScope && (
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
          )}
          <SelectField
            label="Urgence"
            value={priority}
            onChange={(event) => {
              setPriority(event.target.value);
              setPage(1);
            }}
            placeholder="Toutes"
            options={Object.entries(TELE_PRIORITY).map(([key, value]) => [key, value.label])}
          />
          <SelectField
            label="Trier par"
            value={ordering}
            onChange={(event) => {
              setOrdering(event.target.value as "" | "urgency");
              setPage(1);
            }}
            options={[
              ["urgency", "Urgentes d'abord"],
              ["", "Plus récentes d'abord"],
            ]}
          />
        </FilterBar>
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
            <DataTable<TeleListItem>
              caption="Demandes de téléexpertise"
              rows={results}
              rowKey={(item) => item.id}
              onRowClick={(item) => navigate(`/teleexpertise/${item.id}`)}
              rowLabel={(item) => `Ouvrir la demande : ${item.reason}`}
              columns={[
                {
                  key: "reason",
                  header: "Demande",
                  primary: true,
                  cell: (item) => (
                    <span className="block min-w-0 md:max-w-[420px]">
                      <span className="block font-medium text-ink md:truncate">{item.reason}</span>
                      <span className="block text-xs text-ink-muted">{TELE_MODE_LABELS[item.mode]}</span>
                    </span>
                  ),
                },
                {
                  key: "who",
                  header: specialist && scope === "pool" ? "Structure" : "Patiente",
                  label: isPoolScope ? "Structure" : "Patiente / structure",
                  cell: (item) => (
                    isPoolItem(item) ? (
                      <span className="block min-w-0 truncate">{item.requester_structure_name}</span>
                    ) : (
                      <span className="block min-w-0">
                        <span className="block truncate">{fullName(names[item.patient] ?? undefined) || "Patiente"}</span>
                        <span className="block font-mono text-xs text-ink-muted">Dossier {item.patient_record_number}</span>
                        <span className="block truncate text-xs text-ink-muted">{item.requester_structure_name}</span>

                      </span>
                    )
                  ),
                },
                ...(isPoolScope
                    ? []
                    : [
                        {
                          key: "people",
                          header: specialist ? "Demandeur" : "Spécialiste",
                          hideBelow: "xl" as const,
                          cell: (item: TeleListItem) =>
                            isPoolItem(item) ? "—" : (specialist ? item.requester_name : item.specialist_name) ?? <span className="text-ink-muted">Non attribué</span>,
                        },
                      ]),
                {
                  key: "date",
                  header: "Soumise",
                  hideBelow: "lg",
                  cell: (item) => (
                    <span className="whitespace-nowrap" title={item.submitted_at ? formatDateTime(item.submitted_at) : undefined}>
                      {item.submitted_at ? formatRelative(item.submitted_at) : `Brouillon du ${formatDate((item as { created_at?: string }).created_at)}`}
                    </span>
                  ),
                },
                {
                  key: "priority",
                  header: "Urgence",
                  cell: (item) => <Badge tone={TELE_PRIORITY[item.priority].tone}>{TELE_PRIORITY[item.priority].label}</Badge>,
                },
                { key: "status", header: "Statut", cell: (item) => <Badge tone={TELE_STATUS[item.status].tone}>{TELE_STATUS[item.status].label}</Badge> },
                {
                  key: "open",
                  header: "Ouvrir",
                  actions: true,
                  align: "right",
                  className: "ui-cell-open",
                  cell: (item) => (
                    <Link to={`/teleexpertise/${item.id}`} className="ui-icon-btn" aria-label={`Ouvrir la demande : ${item.reason}`}>
                      <Icon name="chevronRight" size={18} />
                    </Link>
                  ),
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
