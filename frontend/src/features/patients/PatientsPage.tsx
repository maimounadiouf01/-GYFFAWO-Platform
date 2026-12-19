/**
 * Liste des patientes du périmètre (`GET /patients/`) : recherche, tri et filtres
 * appliqués par le serveur (`search`, `ordering`, `account`, `origin`), pagination.
 */
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../../api/endpoints";
import { useDebounced } from "../../api/hooks";
import { useUser } from "../../auth/AuthContext";
import type { Patient } from "../../api/types";
import { Icon } from "../../components/Icon";
import { Avatar, Badge, Button, Card, DataTable, EmptyState, ErrorState, FilterBar, Notice, PageHeader, Pagination, SearchInput, SelectField, Skeleton } from "../../components/ui";
import { ageFrom, formatDate, formatRelative } from "../../lib/format";
import { canWriteRecords, isFieldClinician, isSpecialist } from "../../lib/roles";
import { useCachedQuery } from "../../offline/OfflineContext";
import { PatientFormModal } from "./PatientForm";

const PAGE_SIZE = 25;
type Ordering = "last_name" | "-created_at" | "-updated_at" | "record_number";
const ORDERING: [Ordering, string][] = [
  ["last_name", "Nom (A → Z)"],
  ["-updated_at", "Dernière mise à jour"],
  ["-created_at", "Derniers dossiers créés"],
  ["record_number", "N° de dossier"],
];

export function PatientsPage() {
  const user = useUser();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const [ordering, setOrdering] = useState<Ordering>("last_name");
  const [account, setAccount] = useState<"" | "true" | "false">("");
  const [origin, setOrigin] = useState<"" | "own" | "shared">("");
  const search = useDebounced(term.trim(), 350);
  const field = isFieldClinician(user.role);
  const reset = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    setPage(1);
  };
  const active = [search, account, origin].filter(Boolean).length;
  const creating = params.get("nouvelle") === "1";
  const canWrite = canWriteRecords(user.role);

  const list = useCachedQuery(
    `patients:${search}:${ordering}:${account}:${origin}:${page}`,
    () =>
      api.patients.list({
        search: search || undefined,
        ordering,
        account: account || undefined,
        origin: origin || undefined,
        page,
        page_size: PAGE_SIZE,
      }),
    [search, ordering, account, origin, page],
    { tags: ["patients"] },
  );

  const title = isSpecialist(user.role) ? "Dossiers partagés" : user.role === "super_admin" ? "Dossiers en accès d'urgence" : "Patientes";
  const description = isSpecialist(user.role)
    ? "Patientes des demandes de téléexpertise que vous avez prises en charge (lecture seule)."
    : user.role === "super_admin"
      ? "Seuls les dossiers couverts par un accès d'urgence actif sont visibles (lecture seule, tracée)."
      : `Dossiers de ${user.structure_name ?? "votre structure"} et patientes qui vous sont orientées.`;

  return (
    <div className="space-y-5">
      <PageHeader
        title={title}
        description={description}
        actions={
          canWrite && (
            <Button variant="primary" icon="plus" onClick={() => setParams({ nouvelle: "1" })}>
              Nouvelle patiente
            </Button>
          )
        }
      />
      <Card padded={false}>
        <FilterBar active={active}>
          <div className="ui-filters-grow">
            <SearchInput label="Rechercher une patiente" placeholder="Nom, prénom, n° de dossier ou téléphone" value={term} onChange={reset(setTerm)} />
          </div>
          <SelectField label="Trier par" value={ordering} onChange={(event) => reset(setOrdering)(event.target.value as Ordering)} options={ORDERING} />
          {field && (
            <>
              <SelectField
                label="Rattachement"
                value={origin}
                onChange={(event) => reset(setOrigin)(event.target.value as typeof origin)}
                options={[
                  ["", "Tous les dossiers"],
                  ["own", "Ma structure"],
                  ["shared", "Orientées vers nous"],
                ]}
              />
              <SelectField
                label="Espace patiente"
                value={account}
                onChange={(event) => reset(setAccount)(event.target.value as typeof account)}
                options={[
                  ["", "Tous"],
                  ["true", "Compte relié"],
                  ["false", "Sans compte"],
                ]}
              />
            </>
          )}
        </FilterBar>
        {list.savedAt && (
          <div className="p-4">
            <Notice tone="warning" icon="wifiOff">
              Hors connexion : copie chiffrée de l'appareil du {formatDate(list.savedAt)} ({formatRelative(list.savedAt)}).
            </Notice>
          </div>
        )}
        {list.error ? (
          <ErrorState error={list.error} onRetry={list.reload} />
        ) : !list.data ? (
          <div className="p-5">
            <Skeleton lines={5} />
          </div>
        ) : list.data.results.length === 0 ? (
          <EmptyState
            icon="users"
            title={active ? "Aucune patiente ne correspond" : "Aucun dossier"}
            description={active ? "Vérifiez l'orthographe, cherchez par n° de dossier ou retirez des filtres." : undefined}
            action={
              !active && canWrite ? (
                <Button variant="primary" icon="plus" onClick={() => setParams({ nouvelle: "1" })}>
                  Créer le premier dossier
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <DataTable<Patient>
              caption="Patientes"
              rows={list.data.results}
              rowKey={(patient) => patient.id}
              onRowClick={(patient) => navigate(`/patientes/${patient.id}`)}
              rowLabel={(patient) => `Ouvrir le dossier de ${patient.first_name} ${patient.last_name}`}
              columns={[
                {
                  key: "patient",
                  header: "Patiente",
                  primary: true,
                  cell: (patient) => (
                    <span className="flex min-w-0 items-center gap-3">
                      <Avatar first={patient.first_name} last={patient.last_name} size="sm" tone="accent" />
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-ink">
                          {patient.last_name.toUpperCase()} {patient.first_name}
                        </span>
                        <span className="block text-xs text-ink-muted">N° {patient.record_number}</span>
                      </span>
                    </span>
                  ),
                },
                {
                  key: "age",
                  header: "Âge",
                  isEmpty: (patient) => ageFrom(patient.birth_date) === null,
                  cell: (patient) => {
                    const age = ageFrom(patient.birth_date);
                    return age !== null ? <span className="whitespace-nowrap tabular">{age} ans</span> : <span className="text-ink-muted">—</span>;
                  },
                },
                {
                  key: "structure",
                  header: "Structure",
                  hideBelow: "xl",
                  cell: (patient) => <span className="block max-w-[200px] truncate">{patient.structure_name}</span>,
                },
                {
                  key: "updated",
                  header: "Mis à jour",
                  hideBelow: "lg",
                  cell: (patient) => (
                    <span className="whitespace-nowrap" title={`Créé le ${formatDate(patient.created_at)}`}>
                      {formatRelative(patient.updated_at)}
                    </span>
                  ),
                },
                { key: "locality", header: "Localité", hideBelow: "xl", isEmpty: (patient) => !patient.locality, cell: (patient) => patient.locality || <span className="text-ink-muted">—</span> },
                { key: "phone", header: "Téléphone", hideBelow: "xl", isEmpty: (patient) => !patient.phone, cell: (patient) => (patient.phone ? <span className="whitespace-nowrap tabular">{patient.phone}</span> : <span className="text-ink-muted">—</span>) },
                {
                  key: "status",
                  header: "Statut",
                  isEmpty: (patient) => !patient.has_account && !(user.structure_id && patient.structure_id !== user.structure_id),
                  cell: (patient) => (
                    <span className="inline-flex flex-wrap justify-end gap-1 md:justify-start">
                      {patient.has_account && <Badge tone="brand">Espace patiente</Badge>}
                      {user.structure_id && patient.structure_id !== user.structure_id && <Badge tone="accent">Orientée</Badge>}
                    </span>
                  ),
                },
                {
                  key: "open",
                  header: "Ouvrir",
                  actions: true,
                  align: "right",
                  className: "ui-cell-open",
                  cell: (patient) => (
                    <Link to={`/patientes/${patient.id}`} className="ui-icon-btn" aria-label={`Ouvrir le dossier de ${patient.first_name} ${patient.last_name}`}>
                      <Icon name="chevronRight" size={18} />
                    </Link>
                  ),
                },
              ]}
            />
            <Pagination
              page={page}
              count={list.data.count}
              pageSize={PAGE_SIZE}
              hasNext={Boolean(list.data.next)}
              hasPrevious={Boolean(list.data.previous)}
              onChange={setPage}
            />
          </>
        )}
      </Card>
      {creating && canWrite && <PatientFormModal onClose={() => setParams({})} />}
    </div>
  );
}
