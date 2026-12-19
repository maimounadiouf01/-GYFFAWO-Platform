/** Structures (`/structures/`) : création et modification par le super-admin ; consultation pour l'admin. */
import { useState, type FormEvent } from "react";
import { api } from "../../api/endpoints";
import { useAction, useQuery } from "../../api/hooks";
import type { Structure, StructureKind } from "../../api/types";
import { useUser } from "../../auth/AuthContext";
import { Badge, Button, Card, Checkbox, DataTable, EmptyState, ErrorState, FormActions, FormError, FormGrid, Modal, PageHeader, Pagination, SelectField, Skeleton, TextField, useToast } from "../../components/ui";
import { Icon } from "../../components/Icon";
import { formatDate } from "../../lib/format";
import { STRUCTURE_KIND_LABELS, optionsOf } from "../../lib/labels";
import { invalidateStructures } from "../shared/lookups";

function StructureModal({ structure, onClose }: { structure?: Structure; onClose: () => void }) {
  const toast = useToast();
  const action = useAction(
    (values: Pick<Structure, "name" | "kind" | "region" | "district" | "is_active"> & { code?: string }) =>
      structure ? api.structures.update(structure.id, values) : api.structures.create(values),
    {
      invalidates: ["structures"],
      onSuccess: () => {
        invalidateStructures();
        toast(structure ? "Structure mise à jour." : "Structure créée.", "success");
        onClose();
      },
    },
  );
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const code = String(data.get("code") ?? "").trim().toUpperCase();
    void action.run({
      ...(structure?.code_locked ? {} : code ? { code } : {}),
      name: String(data.get("name") ?? "").trim(),
      kind: String(data.get("kind")) as StructureKind,
      region: String(data.get("region") ?? "").trim(),
      district: String(data.get("district") ?? "").trim(),
      is_active: data.get("is_active") === "on",
    });
  }
  return (
    <Modal open onClose={onClose} title={structure ? "Modifier la structure" : "Nouvelle structure"}>
      <form onSubmit={submit} noValidate className="space-y-5">
        <FormGrid>
          <TextField label="Nom" name="name" required defaultValue={structure?.name} className="sm:col-span-2" error={action.fieldErrors.name} />
          <TextField
            label="Code de la structure"
            name="code"
            defaultValue={structure?.code}
            readOnly={structure?.code_locked}
            optional={!structure}
            maxLength={10}
            autoComplete="off"
            style={{ textTransform: "uppercase" }}
            error={action.fieldErrors.code}
            hint={
              structure?.code_locked
                ? "Des dossiers sont déjà numérotés avec ce code : il ne peut plus être modifié."
                : structure
                  ? "Préfixe des numéros de dossier (3 à 10 lettres ou chiffres). Modifiable jusqu'au premier dossier."
                  : "Laissé vide, il est proposé automatiquement à partir du nom. Modifiable jusqu'au premier dossier."
            }
          />
          <SelectField label="Type" name="kind" required defaultValue={structure?.kind ?? "centre_sante"} options={optionsOf(STRUCTURE_KIND_LABELS)} error={action.fieldErrors.kind} />
          <TextField label="Région" name="region" defaultValue={structure?.region} optional error={action.fieldErrors.region} />
          <TextField label="District" name="district" defaultValue={structure?.district} optional error={action.fieldErrors.district} />
          <div className="sm:col-span-2">
            <Checkbox name="is_active" label="Structure active" description="Une structure inactive n'est plus proposée pour les rendez-vous et les références." defaultChecked={structure?.is_active ?? true} />
          </div>
        </FormGrid>
        <FormError message={action.error} />
        <FormActions>
          <Button onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" loading={action.busy}>
            Enregistrer
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

export function StructuresPage() {
  const user = useUser();
  const superAdmin = user.role === "super_admin";
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Structure | "new" | null>(null);
  const query = useQuery(() => api.structures.list({ page }), [page], { tags: ["structures"] });
  // Tri proposé uniquement quand toutes les structures tiennent sur une page (l'API ne trie pas).
  const allLoaded = page === 1 && !query.data?.next;
  return (
    <div className="space-y-5">
      <PageHeader
        title="Structures de santé"
        description={superAdmin ? "Réseau des établissements. Une structure n'est jamais supprimée : elle est désactivée." : "Établissements du réseau (consultation). Seul le super-administrateur les modifie."}
        actions={
          superAdmin && (
            <Button variant="primary" icon="plus" onClick={() => setEditing("new")}>
              Nouvelle structure
            </Button>
          )
        }
      />
      <Card padded={false}>
        {query.error ? (
          <div className="p-4 sm:p-5">
            <ErrorState error={query.error} onRetry={query.reload} />
          </div>
        ) : !query.data ? (
          <div className="p-5">
            <Skeleton lines={5} />
          </div>
        ) : query.data.results.length === 0 ? (
          <EmptyState icon="building" title="Aucune structure" />
        ) : (
          <>
            <DataTable<Structure>
              caption="Structures de santé"
              rows={query.data.results}
              rowKey={(structure) => structure.id}
              initialSort={allLoaded ? { key: "name", direction: "asc" } : undefined}
              columns={[
                {
                  key: "name",
                  header: "Nom",
                  primary: true,
                  sortValue: allLoaded ? (structure) => structure.name : undefined,
                  cell: (structure) => (
                    <span className="inline-flex flex-wrap items-center gap-2">
                      <span className="font-medium">{structure.name}</span>
                      {structure.id === user.structure_id && <Badge tone="brand">Ma structure</Badge>}
                    </span>
                  ),
                },
                {
                  key: "code",
                  header: "Code",
                  sortValue: allLoaded ? (structure) => structure.code : undefined,
                  cell: (structure) => (
                    <span className="inline-flex items-center gap-1.5 font-mono text-sm">
                      {structure.code}
                      {structure.code_locked && (
                        <span title="Code figé : des dossiers sont numérotés avec ce préfixe" className="text-ink-muted">
                          <Icon name="lock" size={13} />
                          <span className="sr-only">(figé)</span>
                        </span>
                      )}
                    </span>
                  ),
                },
                { key: "kind", header: "Type", sortValue: allLoaded ? (structure) => STRUCTURE_KIND_LABELS[structure.kind] : undefined, cell: (structure) => STRUCTURE_KIND_LABELS[structure.kind] },
                {
                  key: "place",
                  header: "Région / district",
                  sortValue: allLoaded ? (structure) => [structure.region, structure.district].join(" ") : undefined,
                  cell: (structure) => [structure.region, structure.district].filter(Boolean).join(" · ") || "—",
                },
                {
                  key: "created",
                  header: "Créée le",
                  hideBelow: "lg",
                  sortValue: allLoaded ? (structure) => structure.created_at : undefined,
                  cell: (structure) => <span className="whitespace-nowrap">{formatDate(structure.created_at)}</span>,
                },
                { key: "state", header: "État", cell: (structure) => (structure.is_active ? <Badge tone="success">Active</Badge> : <Badge tone="muted">Inactive</Badge>) },
                ...(superAdmin
                  ? [
                      {
                        key: "actions",
                        header: "Actions",
                        actions: true,
                        align: "right" as const,
                        cell: (structure: Structure) => (
                          <Button size="sm" variant="ghost" icon="edit" onClick={() => setEditing(structure)}>
                            Modifier
                          </Button>
                        ),
                      },
                    ]
                  : []),
              ]}
            />
            <Pagination page={page} count={query.data.count} pageSize={25} hasNext={Boolean(query.data.next)} hasPrevious={Boolean(query.data.previous)} onChange={setPage} />
          </>
        )}
      </Card>
      {editing && superAdmin && <StructureModal structure={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
