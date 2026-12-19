/**
 * Comptes (`/users/`). Admin de structure : sages-femmes, infirmier·ères et gynécologues de
 * sa structure. Super-admin : tous les rôles sauf super-admin (créés en console).
 */
import { useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../../api/endpoints";
import { useAction, useDebounced, useQuery } from "../../api/hooks";
import type { ManagedUser, Role } from "../../api/types";
import { useUser } from "../../auth/AuthContext";
import { Avatar, Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, FilterBar, ErrorState, FormActions, FormError, FormGrid, Modal, PageHeader, Pagination, SearchInput, SelectField, Skeleton, TextField, useToast } from "../../components/ui";
import { formatDate, formatRelative } from "../../lib/format";
import { ROLE_LABELS, ROLE_SHORT } from "../../lib/labels";
import { assignableRoles, requiresStructure } from "../../lib/roles";
import { useStructures } from "../shared/lookups";

function UserFormModal({ account, onClose }: { account?: ManagedUser; onClose: () => void }) {
  const actor = useUser();
  const toast = useToast();
  const { structures } = useStructures();
  const roles = assignableRoles(actor);
  const [role, setRole] = useState<Role>(account?.role ?? roles[0]);
  const [structure, setStructure] = useState<string>(account?.structure_id ?? (actor.role === "admin" ? (actor.structure_id ?? "") : ""));

  const action = useAction(
    async (values: { email: string; first_name: string; last_name: string; phone: string; password: string }) => {
      const structure_id = role === "patiente" ? null : structure || null;
      if (account) {
        const changes: Parameters<typeof api.users.update>[1] = {};
        if (values.email !== account.email) changes.email = values.email;
        if (values.first_name !== account.first_name) changes.first_name = values.first_name;
        if (values.last_name !== account.last_name) changes.last_name = values.last_name;
        if (values.phone !== account.phone) changes.phone = values.phone;
        if (role !== account.role) changes.role = role;
        if (structure_id !== account.structure_id) changes.structure_id = structure_id;
        return api.users.update(account.id, changes);
      }
      return api.users.create({ ...values, role, structure_id });
    },
    {
      invalidates: ["users"],
      onSuccess: () => {
        toast(account ? "Compte mis à jour." : "Compte créé.", "success");
        onClose();
      },
    },
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (name: string) => String(data.get(name) ?? "").trim();
    void action.run({ email: value("email"), first_name: value("first_name"), last_name: value("last_name"), phone: value("phone"), password: String(data.get("password") ?? "") });
  }

  const errors = action.fieldErrors;
  const structureOptions = (actor.role === "admin" ? structures.filter((item) => item.id === actor.structure_id) : structures).map((item) => [item.id, item.name] as [string, string]);
  return (
    <Modal open onClose={onClose} size="lg" title={account ? "Modifier le compte" : "Nouveau compte"} description={account && (account.role !== role || account.structure_id !== structure) ? "Un changement de rôle ou de structure ferme les sessions de l'utilisateur." : undefined}>
      <form onSubmit={submit} noValidate className="space-y-5">
        <FormGrid>
          <TextField label="Prénom" name="first_name" required defaultValue={account?.first_name} error={errors.first_name} />
          <TextField label="Nom" name="last_name" required defaultValue={account?.last_name} error={errors.last_name} />
          <TextField label="Adresse e-mail" name="email" type="email" required defaultValue={account?.email} error={errors.email} />
          <TextField label="Téléphone" name="phone" type="tel" defaultValue={account?.phone} error={errors.phone} optional />
          <SelectField label="Rôle" value={role} onChange={(event) => setRole(event.target.value as Role)} options={roles.map((item) => [item, ROLE_LABELS[item]])} error={errors.role} />
          {role !== "patiente" && (
            <SelectField
              label="Structure"
              value={structure}
              onChange={(event) => setStructure(event.target.value)}
              placeholder={requiresStructure(role) ? "Choisir" : "Aucune"}
              required={requiresStructure(role)}
              optional={!requiresStructure(role)}
              options={structureOptions}
              error={errors.structure_id}
            />
          )}
          {!account && (
            <TextField label="Mot de passe initial" name="password" type="password" autoComplete="new-password" required hint="À transmettre de façon sécurisée ; l'utilisateur le changera depuis Mon compte." error={errors.password} />
          )}
        </FormGrid>
        <FormError message={action.error} />
        <FormActions>
          <Button onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" loading={action.busy}>
            {account ? "Enregistrer" : "Créer le compte"}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

function ActiveToggle({ account }: { account: ManagedUser }) {
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const action = useAction(() => (account.is_active ? api.users.deactivate(account.id) : api.users.activate(account.id)), {
    invalidates: ["users"],
    onSuccess: () => {
      setConfirming(false);
      toast(account.is_active ? "Compte désactivé." : "Compte réactivé.", "success");
    },
  });
  return (
    <>
      <Button size="sm" variant={account.is_active ? "ghost" : "subtle"} onClick={() => setConfirming(true)}>
        {account.is_active ? "Désactiver" : "Réactiver"}
      </Button>
      <ConfirmDialog
        open={confirming}
        title={account.is_active ? "Désactiver le compte" : "Réactiver le compte"}
        message={account.is_active ? `${account.first_name} ${account.last_name} ne pourra plus se connecter ; ses sessions sont fermées. Rien n'est supprimé.` : `${account.first_name} ${account.last_name} pourra de nouveau se connecter.`}
        confirmLabel={account.is_active ? "Désactiver" : "Réactiver"}
        tone={account.is_active ? "danger" : "primary"}
        busy={action.busy}
        error={action.error}
        onConfirm={() => void action.run()}
        onClose={() => setConfirming(false)}
      />
    </>
  );
}

export function UsersPage() {
  const actor = useUser();
  const { structures } = useStructures();
  const [term, setTerm] = useState("");
  const [role, setRole] = useState<Role | "">("");
  const [structure, setStructure] = useState("");
  const [active, setActive] = useState<"true" | "false" | "">("");
  const [page, setPage] = useState(1);
  const [params, setParams] = useSearchParams();
  const [editing, setEditingState] = useState<ManagedUser | "new" | null>(params.get("nouveau") === "1" ? "new" : null);
  const setEditing = (value: ManagedUser | "new" | null) => {
    setEditingState(value);
    if (value === null && params.has("nouveau")) setParams({}, { replace: true });
  };
  const search = useDebounced(term.trim(), 350);
  const query = useQuery(
    () => api.users.list({ search: search || undefined, role: role || undefined, structure: structure || undefined, is_active: active || undefined, page }),
    [search, role, structure, active, page],
    { tags: ["users"] },
  );
  const structureName = (id: string | null) => structures.find((item) => item.id === id)?.name ?? "—";
  const resetPage = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    setPage(1);
  };
  const visibleRoles: Role[] = actor.role === "super_admin" ? ["sage_femme", "infirmier", "gynecologue", "admin", "patiente", "super_admin"] : ["sage_femme", "infirmier", "gynecologue"];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Comptes"
        description={actor.role === "admin" ? `Professionnels de ${actor.structure_name ?? "votre structure"}.` : "Tous les comptes de la plateforme. Les super-administrateurs sont gérés en console."}
        actions={
          <Button variant="primary" icon="plus" onClick={() => setEditing("new")}>
            Nouveau compte
          </Button>
        }
      />
      <Card padded={false}>
        <FilterBar active={[term, role, structure, active].filter(Boolean).length}>
          <div className="ui-filters-grow">
            <SearchInput label="Rechercher un compte" placeholder="Nom, prénom, e-mail" value={term} onChange={resetPage(setTerm)} />
          </div>
          <SelectField label="Rôle" value={role} onChange={(event) => resetPage(setRole)(event.target.value as Role | "")} placeholder="Tous les rôles" options={visibleRoles.map((item) => [item, ROLE_SHORT[item]])} />
          {actor.role === "super_admin" && (
            <SelectField label="Structure" value={structure} onChange={(event) => resetPage(setStructure)(event.target.value)} placeholder="Toutes" options={structures.map((item) => [item.id, item.name])} />
          )}
          <SelectField label="État" value={active} onChange={(event) => resetPage(setActive)(event.target.value as "true" | "false" | "")} placeholder="Tous" options={[["true", "Actifs"], ["false", "Désactivés"]]} />
        </FilterBar>
        {query.error ? (
          <div className="p-4 sm:p-5">
            <ErrorState error={query.error} onRetry={query.reload} />
          </div>
        ) : !query.data ? (
          <div className="p-5">
            <Skeleton lines={5} />
          </div>
        ) : query.data.results.length === 0 ? (
          <EmptyState icon="users" title="Aucun compte" description={search || role || structure || active ? "Aucun compte ne correspond à ces filtres." : undefined} />
        ) : (
          <>
            <DataTable<ManagedUser>
              caption="Comptes"
              rows={query.data.results}
              rowKey={(account) => account.id}
              columns={[
                {
                  key: "user",
                  header: "Utilisateur",
                  primary: true,
                  cell: (account) => (
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar first={account.first_name} last={account.last_name} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate font-medium">
                          {account.first_name} {account.last_name}
                        </p>
                        <p className="truncate text-sm text-ink-muted">{account.email}</p>
                      </div>
                    </div>
                  ),
                },
                { key: "role", header: "Rôle", cell: (account) => ROLE_SHORT[account.role] },
                ...(actor.role === "super_admin"
                  ? [{ key: "structure", header: "Structure", hideBelow: "lg" as const, cell: (account: ManagedUser) => structureName(account.structure_id) }]
                  : []),
                {
                  key: "login",
                  header: "Dernière connexion",
                  hideBelow: "xl",
                  cell: (account) => (
                    <span className="whitespace-nowrap" title={account.last_login ? formatDate(account.last_login) : undefined}>
                      {account.last_login ? formatRelative(account.last_login) : "Jamais"}
                    </span>
                  ),
                },
                {
                  key: "state",
                  header: "État",
                  cell: (account) => (
                    <span className="inline-flex flex-wrap justify-end gap-1 md:justify-start">
                      {account.is_active ? <Badge tone="success">Actif</Badge> : <Badge tone="muted">Désactivé</Badge>}
                      {account.is_locked && <Badge tone="danger">Verrouillé</Badge>}
                    </span>
                  ),
                },
                {
                  key: "actions",
                  header: "Actions",
                  actions: true,
                  align: "right",
                  isEmpty: (account) => account.role === "super_admin" || account.id === actor.id,
                  cell: (account) =>
                    account.role !== "super_admin" &&
                    account.id !== actor.id && (
                      <div className="ui-table-actions">
                        <Button size="sm" variant="ghost" icon="edit" onClick={() => setEditing(account)}>
                          Modifier
                        </Button>
                        <ActiveToggle account={account} />
                      </div>
                    ),
                },
              ]}
            />
            <Pagination page={page} count={query.data.count} pageSize={25} hasNext={Boolean(query.data.next)} hasPrevious={Boolean(query.data.previous)} onChange={setPage} />
          </>
        )}
      </Card>
      {editing && <UserFormModal account={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
