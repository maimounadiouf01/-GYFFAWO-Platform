/** Liste des patientes du périmètre (`GET /patients/?search=&page=`), recherche côté serveur. */
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../../api/endpoints";
import { useDebounced } from "../../api/hooks";
import { useUser } from "../../auth/AuthContext";
import { Avatar, Badge, Button, Card, EmptyState, ErrorState, Notice, PageHeader, Pagination, SearchInput, Skeleton } from "../../components/ui";
import { ageFrom, formatDate, formatRelative } from "../../lib/format";
import { canWriteRecords, isSpecialist } from "../../lib/roles";
import { useCachedQuery } from "../../offline/OfflineContext";
import { PatientFormModal } from "./PatientForm";

const PAGE_SIZE = 25;

export function PatientsPage() {
  const user = useUser();
  const [params, setParams] = useSearchParams();
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const search = useDebounced(term.trim(), 350);
  const creating = params.get("nouvelle") === "1";
  const canWrite = canWriteRecords(user.role);

  const list = useCachedQuery(
    `patients:${search}:${page}`,
    () => api.patients.list({ search: search || undefined, page, page_size: PAGE_SIZE }),
    [search, page],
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
        <div className="border-b border-line p-4">
          <SearchInput
            label="Rechercher une patiente"
            placeholder="Nom, prénom, n° de dossier ou téléphone"
            value={term}
            onChange={(value) => {
              setTerm(value);
              setPage(1);
            }}
          />
        </div>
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
            title={search ? "Aucune patiente ne correspond" : "Aucun dossier"}
            description={search ? "Vérifiez l'orthographe ou cherchez par n° de dossier." : undefined}
          />
        ) : (
          <>
            <ul className="divide-y divide-line">
              {list.data.results.map((patient) => {
                const age = ageFrom(patient.birth_date);
                return (
                  <li key={patient.id}>
                    <Link to={`/patientes/${patient.id}`} className="flex items-center gap-4 px-5 py-3.5 hover:bg-surface-soft">
                      <Avatar first={patient.first_name} last={patient.last_name} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">
                          {patient.last_name.toUpperCase()} {patient.first_name}
                        </span>
                        <span className="block truncate text-[13px] text-ink-muted">
                          N° {patient.record_number}
                          {age !== null ? ` · ${age} ans` : ""}
                          {patient.locality ? ` · ${patient.locality}` : ""}
                          {patient.phone ? ` · ${patient.phone}` : ""}
                        </span>
                      </span>
                      {patient.has_account && <Badge tone="brand">Espace patiente</Badge>}
                      {user.structure_id && patient.structure_id !== user.structure_id && <Badge tone="accent">Orientée</Badge>}
                    </Link>
                  </li>
                );
              })}
            </ul>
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
