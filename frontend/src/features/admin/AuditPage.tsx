/**
 * Journal d'audit (`/audit/logs/`), en lecture seule.
 * Cloisonnement par structure appliqué par le serveur : l'administrateur ne voit que
 * les évènements de sa structure, le super-administrateur voit tout (filtre structure).
 * Filtres : recherche, catégorie d'action, résultat, rôle, utilisateur, période.
 * La consultation du journal (liste et détail) est elle-même journalisée.
 */
import { useState } from "react";
import { api } from "../../api/endpoints";
import { useDebounced, useQuery } from "../../api/hooks";
import type { AuditLog } from "../../api/types";
import { useUser } from "../../auth/AuthContext";
import { Badge, Button, Card, DataTable, DescriptionList, EmptyState, FilterBar, ErrorState, Modal, PageHeader, Pagination, SearchInput, SelectField, Skeleton, TextField } from "../../components/ui";
import { formatDateTime } from "../../lib/format";
import { AUDIT_OUTCOME, ROLE_LABELS, describeAuditAction, labelOf, optionsOf } from "../../lib/labels";
import { useStructures } from "../shared/lookups";

/** Catégories = préfixes d'action réellement écrits par le backend. */
const CATEGORIES: Record<string, string> = {
  "auth.": "Connexions et sessions",
  "patient.": "Dossiers patientes",
  "consultation.": "Consultations",
  "prescription.": "Prescriptions",
  "pregnancy.": "Grossesses",
  "vital_signs.": "Constantes",
  "appointment.": "Rendez-vous",
  "self_report.": "Déclarations",
  "message.": "Messagerie",
  "teleexpertise_request.": "Téléexpertise",
  "alert.": "Alertes",
  "referral.": "Références",
  "document.": "Documents",
  "account.": "Comptes",
  "portal.": "Espace patiente",
  "sync.": "Synchronisation hors ligne",
  "structure.": "Structures",
  "audit.": "Consultation du journal",
};

function AuditDetail({ entry, onClose, onFilterActor }: { entry: AuditLog; onClose: () => void; onFilterActor: (entry: AuditLog) => void }) {
  const detail = useQuery(() => api.audit.get(entry.id), [entry.id]);
  const item = detail.data ?? entry;
  const metadata = Object.entries(item.metadata ?? {});
  return (
    <Modal open onClose={onClose} size="lg" title={describeAuditAction(item.action)} description={formatDateTime(item.occurred_at)}>
      <div className="space-y-5">
        {detail.error && <p className="text-base text-danger-600">{detail.error.message}</p>}
        <DescriptionList
          items={[
            { label: "Action (code)", value: <span className="font-mono text-sm">{item.action}</span> },
            { label: "Résultat", value: <Badge tone={AUDIT_OUTCOME[item.outcome]?.tone ?? "neutral"}>{AUDIT_OUTCOME[item.outcome]?.label ?? item.outcome}</Badge> },
            { label: "Utilisateur", value: item.actor_name ? `${item.actor_name} · ${item.actor_email ?? ""}` : (item.actor_email ?? "Anonyme") },
            { label: "Rôle", value: item.actor_role ? labelOf(ROLE_LABELS, item.actor_role) : "—", empty: !item.actor_role },
            { label: "Établissement", value: item.structure_name ? `${item.structure_name}${item.structure_code ? ` (${item.structure_code})` : ""}` : "—", empty: !item.structure_name },
            { label: "Adresse IP", value: <span className="font-mono text-sm">{item.ip_address ?? "—"}</span>, empty: !item.ip_address },
            { label: "Ressource", value: item.resource_type || "—", empty: !item.resource_type },
            { label: "Identifiant de ressource", value: <span className="font-mono text-xs break-all">{item.resource_id || "—"}</span>, empty: !item.resource_id },
          ]}
        />
        {metadata.length > 0 && (
          <section aria-labelledby="audit-meta">
            <h3 id="audit-meta" className="mb-2 text-base font-semibold">
              Détails techniques
            </h3>
            <dl className="divide-y divide-line rounded-[var(--radius-control)] border border-line text-sm">
              {metadata.map(([key, value]) => (
                <div key={key} className="grid gap-1 px-3 py-2 sm:grid-cols-[180px_1fr]">
                  <dt className="font-mono text-ink-muted">{key}</dt>
                  <dd className="font-mono break-all">{typeof value === "string" ? value : JSON.stringify(value)}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
        <p className="text-sm text-ink-muted">Entrée en ajout seul : elle ne peut être ni modifiée ni supprimée.</p>
        <div className="flex flex-wrap justify-end gap-2">
          {item.actor_id && (
            <Button icon="user" onClick={() => onFilterActor(item)}>
              Actions de cet utilisateur
            </Button>
          )}
          <Button variant="primary" onClick={onClose}>
            Fermer
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function AuditPage() {
  const user = useUser();
  const superAdmin = user.role === "super_admin";
  const { structures } = useStructures();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [outcome, setOutcome] = useState("");
  const [role, setRole] = useState("");
  const [structure, setStructure] = useState("");
  const [actor, setActor] = useState<{ id: string; label: string } | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<AuditLog | null>(null);
  const term = useDebounced(search.trim(), 400);
  const query = useQuery(
    () =>
      api.audit.list({
        page,
        search: term || undefined,
        action: category || undefined,
        outcome: outcome || undefined,
        actor_role: role || undefined,
        structure: superAdmin && structure ? structure : undefined,
        actor: actor?.id,
        from: from || undefined,
        to: to || undefined,
      }),
    [page, term, category, outcome, role, structure, actor?.id, from, to],
  );
  const update = (setter: (value: string) => void) => (value: string) => {
    setter(value);
    setPage(1);
  };
  const active = [term, category, outcome, role, structure, actor?.id, from, to].filter(Boolean).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Journal d'audit"
        description={
          superAdmin
            ? "Traçabilité de l'ensemble de la plateforme : connexions, accès aux dossiers et modifications. Lecture seule."
            : `Traçabilité des évènements de ${user.structure_name ?? "votre structure"}, y compris les accès externes à ses dossiers. Lecture seule.`
        }
      />
      <Card padded={false}>
        <FilterBar active={active}>
          <div className="ui-filters-grow">
            <SearchInput value={search} onChange={update(setSearch)} label="Rechercher dans le journal" placeholder="Utilisateur, e-mail, action ou identifiant" />
          </div>
          <SelectField label="Catégorie" value={category} onChange={(event) => update(setCategory)(event.target.value)} placeholder="Toutes" options={optionsOf(CATEGORIES)} />
          <SelectField label="Résultat" value={outcome} onChange={(event) => update(setOutcome)(event.target.value)} placeholder="Tous" options={Object.entries(AUDIT_OUTCOME).map(([key, value]) => [key, value.label])} />
          <SelectField label="Rôle" value={role} onChange={(event) => update(setRole)(event.target.value)} placeholder="Tous" options={optionsOf(ROLE_LABELS)} />
          {superAdmin && (
            <SelectField label="Établissement" value={structure} onChange={(event) => update(setStructure)(event.target.value)} placeholder="Tous" options={structures.map((item) => [item.id, item.code ? `${item.name} (${item.code})` : item.name])} />
          )}
          <TextField label="Du" type="date" value={from} max={to || undefined} onChange={(event) => update(setFrom)(event.target.value)} />
          <TextField label="Au" type="date" value={to} min={from || undefined} onChange={(event) => update(setTo)(event.target.value)} />
        </FilterBar>
        {actor && (
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5 text-sm sm:px-5">
            <span className="text-ink-muted">Utilisateur :</span>
            <Badge tone="brand">{actor.label}</Badge>
            <Button size="sm" variant="ghost" icon="x" onClick={() => setActor(null)}>
              Retirer
            </Button>
          </div>
        )}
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
              rowKey={(log) => String(log.id)}
              onRowClick={setSelected}
              rowLabel={(log) => `Voir le détail : ${describeAuditAction(log.action)}`}
              columns={[
                {
                  key: "action",
                  header: "Action",
                  primary: true,
                  cell: (log) => (
                    <div className="min-w-0">
                      <p className="font-medium">{describeAuditAction(log.action)}</p>
                      <p className="truncate font-mono text-xs text-ink-muted">{log.action}</p>
                      <p className="ui-card-only mt-1 text-xs text-ink-muted">
                        {formatDateTime(log.occurred_at)} · {log.actor_name ?? log.actor_email ?? "Anonyme"}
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
                      <p className="truncate">{log.actor_name ?? log.actor_email ?? "Anonyme"}</p>
                      {log.actor_role && <p className="text-xs text-ink-muted">{labelOf(ROLE_LABELS, log.actor_role)}</p>}
                    </div>
                  ),
                },
                {
                  key: "structure",
                  header: "Établissement",
                  hideBelow: "lg",
                  isEmpty: (log) => !log.structure_name,
                  cell: (log) => <span className="block max-w-[200px] truncate">{log.structure_name ?? "—"}</span>,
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
              ]}
            />
            <Pagination page={page} count={query.data.count} pageSize={25} hasNext={Boolean(query.data.next)} hasPrevious={Boolean(query.data.previous)} onChange={setPage} />
          </>
        )}
      </Card>
      {selected && (
        <AuditDetail
          entry={selected}
          onClose={() => setSelected(null)}
          onFilterActor={(entry) => {
            setActor({ id: entry.actor_id as string, label: entry.actor_name ?? entry.actor_email ?? "Utilisateur" });
            setPage(1);
            setSelected(null);
          }}
        />
      )}
    </div>
  );
}
