/** Structures (`/structures/`) : création et modification par le super-admin ; consultation pour l'admin. */
import { useState, type FormEvent } from "react";
import { api } from "../../api/endpoints";
import { useAction, useQuery } from "../../api/hooks";
import type { Structure, StructureKind } from "../../api/types";
import { useUser } from "../../auth/AuthContext";
import { Badge, Button, Card, Checkbox, EmptyState, ErrorState, FormActions, FormError, FormGrid, Modal, PageHeader, Pagination, SelectField, Skeleton, TextField, useToast } from "../../components/ui";
import { formatDate } from "../../lib/format";
import { STRUCTURE_KIND_LABELS, optionsOf } from "../../lib/labels";
import { invalidateStructures } from "../shared/lookups";

function StructureModal({ structure, onClose }: { structure?: Structure; onClose: () => void }) {
  const toast = useToast();
  const action = useAction(
    (values: Pick<Structure, "name" | "kind" | "region" | "district" | "is_active">) => (structure ? api.structures.update(structure.id, values) : api.structures.create(values)),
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
    void action.run({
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
          <ErrorState error={query.error} onRetry={query.reload} />
        ) : !query.data ? (
          <div className="p-5">
            <Skeleton lines={5} />
          </div>
        ) : query.data.results.length === 0 ? (
          <EmptyState icon="building" title="Aucune structure" />
        ) : (
          <>
            <div className="ui-table-wrap">
              <table className="ui-table">
                <thead>
                  <tr>
                    <th>Nom</th>
                    <th>Type</th>
                    <th>Région / district</th>
                    <th>Créée le</th>
                    <th>État</th>
                    {superAdmin && <th className="text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {query.data.results.map((structure) => (
                    <tr key={structure.id}>
                      <td className="font-semibold">
                        {structure.name} {structure.id === user.structure_id && <Badge tone="brand">Ma structure</Badge>}
                      </td>
                      <td>{STRUCTURE_KIND_LABELS[structure.kind]}</td>
                      <td>{[structure.region, structure.district].filter(Boolean).join(" · ") || "—"}</td>
                      <td>{formatDate(structure.created_at)}</td>
                      <td>{structure.is_active ? <Badge tone="success">Active</Badge> : <Badge tone="muted">Inactive</Badge>}</td>
                      {superAdmin && (
                        <td className="text-right">
                          <Button size="sm" variant="ghost" icon="edit" onClick={() => setEditing(structure)}>
                            Modifier
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} count={query.data.count} pageSize={25} hasNext={Boolean(query.data.next)} hasPrevious={Boolean(query.data.previous)} onChange={setPage} />
          </>
        )}
      </Card>
      {editing && superAdmin && <StructureModal structure={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
