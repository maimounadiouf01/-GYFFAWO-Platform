/** Section générique du dossier : liste réelle, création, modification, historique, annulation. */
import { useState, type ReactNode } from "react";
import type { Page, Revision, SyncEntity } from "../../api/types";
import type { IconName } from "../../components/Icon";
import { Badge, Button, Card, CardHeader, DataTable, EmptyState, ErrorState, IconButton, Notice, Skeleton, type Column } from "../../components/ui";
import { formatDate, formatRelative } from "../../lib/format";
import { useCachedQuery } from "../../offline/OfflineContext";
import { ClinicalFormModal, type FieldSpec } from "./ClinicalForm";
import { HistoryButton, VoidButton } from "../shared/Revisions";

export interface Resource<T> {
  list: (query: { patient: string }) => Promise<Page<T>>;
  create: (body: never) => Promise<unknown>;
  update: (item: T, changes: never) => Promise<unknown>;
  void: (id: string, reason: string) => Promise<unknown>;
  history: (id: string) => Promise<Revision[]>;
}

export interface Entry {
  id: string;
  version: number;
  status: string;
  void_reason?: string;
  created_at: string;
}

export function useSectionQuery<T>(key: string, patientId: string, list: (query: { patient: string }) => Promise<Page<T>>) {
  return useCachedQuery(`${key}:${patientId}`, () => list({ patient: patientId }), [patientId], {
    tags: [`${key}:${patientId}`, `record:${patientId}`],
  });
}

export function ClinicalSection<T extends Entry>({
  sectionKey,
  title,
  subtitle,
  icon,
  patientId,
  resource,
  canWrite,
  fields,
  defaults,
  entity,
  entryLabel,
  what,
  renderItem,
  renderActions,
  isEditable = () => true,
  emptyText,
  addLabel = "Ajouter",
  formNote,
  maxActive,
  columns,
}: {
  sectionKey: string;
  title: string;
  subtitle?: string;
  icon: IconName;
  patientId: string;
  resource: Resource<T>;
  canWrite: boolean;
  fields: FieldSpec[];
  defaults?: Record<string, unknown>;
  entity?: SyncEntity;
  entryLabel: string;
  what: string;
  renderItem: (item: T) => ReactNode;
  renderActions?: (item: T) => ReactNode;
  isEditable?: (item: T) => boolean;
  emptyText: string;
  addLabel?: string;
  formNote?: ReactNode;
  /** Nombre maximal d'entrées actives (ex. un seul profil médical par patiente). */
  maxActive?: number;
  /** Présentation en tableau (historiques comparables ligne à ligne) ; sinon liste détaillée. */
  columns?: Column<T>[];
}) {
  const query = useSectionQuery<T>(sectionKey, patientId, resource.list);
  const [editing, setEditing] = useState<T | "new" | null>(null);
  const [showVoided, setShowVoided] = useState(false);
  const tags = [`${sectionKey}:${patientId}`];
  const items = query.data?.results ?? [];
  const voided = items.filter((item) => item.status === "entered_in_error");
  const active = items.filter((item) => item.status !== "entered_in_error");
  const visible = showVoided ? items : active;
  const canAdd = canWrite && Boolean(query.data) && (maxActive === undefined || active.length < maxActive);

  return (
    <Card>
      <CardHeader
        title={title}
        subtitle={subtitle}
        icon={icon}
        actions={
          canAdd && (
            <Button size="sm" variant="primary" icon="plus" onClick={() => setEditing("new")}>
              {addLabel}
            </Button>
          )
        }
      />
      {query.savedAt && (
        <Notice tone="warning" icon="wifiOff">
          Copie chiffrée de l'appareil ({formatRelative(query.savedAt)}).
        </Notice>
      )}
      {query.error ? (
        <ErrorState error={query.error} onRetry={query.reload} />
      ) : !query.data ? (
        <Skeleton />
      ) : visible.length === 0 ? (
        <EmptyState compact icon={icon} title={emptyText} />
      ) : columns ? (
        <DataTable<T>
          caption={title}
          rows={visible}
          rowKey={(item) => item.id}
          rowClassName={(item) => (item.status === "entered_in_error" ? "ui-voided" : undefined)}
          columns={[
            ...columns.map((column) =>
              column.primary
                ? {
                    ...column,
                    cell: (item: T) => (
                      <>
                        {column.cell(item)}
                        {item.status === "entered_in_error" && (
                          <span className="mt-1 block text-xs text-danger-600">
                            <Badge tone="muted">Saisie erronée</Badge> {item.void_reason}
                          </span>
                        )}
                      </>
                    ),
                  }
                : column,
            ),
            {
              key: "actions",
              header: "Actions",
              actions: true,
              align: "right" as const,
              cell: (item: T) => {
                const isVoid = item.status === "entered_in_error";
                return (
                  <div className="ui-table-actions flex-nowrap">
                    {!isVoid && renderActions?.(item)}
                    {canWrite && !isVoid && isEditable(item) && (
                      <IconButton icon="edit" label="Modifier" onClick={() => setEditing(item)} />
                    )}
                    <HistoryButton load={() => resource.history(item.id)} title={entryLabel} />
                    {canWrite && !isVoid && (
                      <VoidButton what={what} invalidates={[...tags, `record:${patientId}`]} onVoid={(reason) => resource.void(item.id, reason)} />
                    )}
                  </div>
                );
              },
            },
          ]}
        />
      ) : (
        <ul className="ui-list">
          {visible.map((item) => {
            const isVoid = item.status === "entered_in_error";
            return (
              <li key={item.id} className={isVoid ? "ui-voided" : undefined}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    {renderItem(item)}
                    {isVoid && (
                      <p className="mt-1 text-sm text-danger-600">
                        <Badge tone="muted">Saisie erronée</Badge> {item.void_reason}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1">
                    {!isVoid && renderActions?.(item)}
                    {canWrite && !isVoid && isEditable(item) && (
                      <Button size="sm" variant="ghost" icon="edit" onClick={() => setEditing(item)}>
                        Modifier
                      </Button>
                    )}
                    <HistoryButton load={() => resource.history(item.id)} title={entryLabel} />
                    {canWrite && !isVoid && (
                      <VoidButton what={what} invalidates={[...tags, `record:${patientId}`]} onVoid={(reason) => resource.void(item.id, reason)} />
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {voided.length > 0 && (
        <button type="button" className="mt-3 text-sm font-semibold text-ink-muted hover:text-ink" onClick={() => setShowVoided((value) => !value)}>
          {showVoided ? "Masquer" : "Afficher"} les saisies annulées ({voided.length})
        </button>
      )}
      {editing && (
        <ClinicalFormModal<T>
          title={editing === "new" ? `${addLabel} · ${title.toLowerCase()}` : `Modifier · ${entryLabel}`}
          description={editing === "new" ? undefined : `Enregistré le ${formatDate(editing.created_at)} · version ${editing.version}`}
          fields={fields}
          item={editing === "new" ? undefined : editing}
          defaults={defaults}
          patientId={patientId}
          entity={entity}
          label={`${entryLabel} (${formatDate(new Date())})`}
          create={(body) => resource.create(body as never)}
          update={(item, changes) => resource.update(item, changes as never)}
          tags={tags}
          onClose={() => setEditing(null)}
          extra={formNote}
        />
      )}
    </Card>
  );
}
