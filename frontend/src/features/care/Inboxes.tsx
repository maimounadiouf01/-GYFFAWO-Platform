/**
 * Boîtes de travail des soignants : alertes (`/alerts/`) et déclarations des patientes
 * (`/care/self-reports/` : liste filtrable, fiche détaillée, prise en compte tracée).
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api/endpoints";
import { useAction, useDebounced, usePolling, useQuery } from "../../api/hooks";
import type { AlertState, StaffSelfReport } from "../../api/types";
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  DataTable,
  DescriptionList,
  EmptyState,
  ErrorState,
  FilterBar,
  FormActions,
  FormError,
  Modal,
  Notice,
  PageHeader,
  Pagination,
  SearchInput,
  SelectField,
  Skeleton,
  Tabs,
  TextField,
  useToast,
} from "../../components/ui";
import { formatDateTime, formatRelative, fullName } from "../../lib/format";
import { ALERT_SEVERITY, ALERT_STATE, ROLE_LABELS, SELF_REPORT_LABELS, optionsOf } from "../../lib/labels";
import { AlertActions } from "../patients/RecordSections";
import { usePatients } from "../shared/lookups";

export function AlertsInbox() {
  const [state, setState] = useState<AlertState>("open");
  const [page, setPage] = useState(1);
  const query = useQuery(() => api.alerts.list({ state, page, page_size: 25 }), [state, page], { tags: ["alerts"] });
  const names = usePatients(query.data?.results.map((item) => item.patient) ?? []);
  return (
    <div className="space-y-5">
      <PageHeader title="Alertes" description="Alertes médicales des dossiers de votre périmètre, à prendre en compte puis résoudre." />
      <Tabs
        label="État des alertes"
        value={state}
        onChange={(value) => {
          setState(value);
          setPage(1);
        }}
        tabs={(Object.keys(ALERT_STATE) as AlertState[]).map((key) => ({ value: key, label: ALERT_STATE[key].label }))}
      />
      <Card padded={false}>
        {query.error ? (
          <ErrorState error={query.error} onRetry={query.reload} />
        ) : !query.data ? (
          <div className="p-5">
            <Skeleton lines={5} />
          </div>
        ) : query.data.results.length === 0 ? (
          <EmptyState icon="check" title="Aucune alerte dans cet état" />
        ) : (
          <>
            <ul className="divide-y divide-line">
              {query.data.results.map((alert) => {
                const patient = names[alert.patient];
                return (
                  <li key={alert.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">
                        <Badge tone={ALERT_SEVERITY[alert.severity].tone} dot>
                          {ALERT_SEVERITY[alert.severity].label}
                        </Badge>{" "}
                        {alert.title}
                      </p>
                      {alert.description && <p className="mt-0.5 text-base whitespace-pre-line">{alert.description}</p>}
                      <p className="mt-1 text-sm text-ink-muted">
                        <Link to={`/patientes/${alert.patient}?onglet=alertes`} className="font-semibold text-brand-700 hover:underline">
                          {fullName(patient ?? undefined) || "Ouvrir le dossier"}
                        </Link>{" "}
                        · {formatDateTime(alert.created_at)}
                        {alert.resolution_note ? ` · Résolution : ${alert.resolution_note}` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <AlertActions item={alert} tags={[`alerts:${alert.patient}`, `record:${alert.patient}`]} />
                    </div>
                  </li>
                );
              })}
            </ul>
            <Pagination page={page} count={query.data.count} pageSize={25} hasNext={Boolean(query.data.next)} hasPrevious={Boolean(query.data.previous)} onChange={setPage} />
          </>
        )}
      </Card>
    </div>
  );
}

const DECLARATION_STATUS = {
  pending: { label: "À prendre en compte", tone: "info" as const },
  reviewed: { label: "Prise en compte", tone: "success" as const },
};

function DeclarationDetail({ report, onClose }: { report: StaffSelfReport; onClose: () => void }) {
  const toast = useToast();
  const detail = useQuery(() => api.care.selfReports.get(report.id), [report.id], { tags: ["self-reports"] });
  const item = detail.data ?? report;
  const review = useAction(() => api.care.selfReports.review(item.id), {
    invalidates: ["self-reports"],
    onSuccess: () => toast("Déclaration prise en compte. La patiente en est informée.", "success"),
  });
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={
        <span className="inline-flex flex-wrap items-center gap-2">
          Déclaration <span className="font-mono text-base text-ink-soft">{item.reference}</span>
        </span>
      }
      description={`${SELF_REPORT_LABELS[item.category]} · reçue le ${formatDateTime(item.created_at)}`}
    >
      <div className="space-y-5">
        <Badge tone={DECLARATION_STATUS[item.status].tone}>{DECLARATION_STATUS[item.status].label}</Badge>
        <DescriptionList
          items={[
            { label: "N° de dossier", value: <span className="font-mono">{item.patient_record_number}</span> },
            { label: "Patiente", value: item.patient_name },
            { label: "Structure d'origine", value: item.structure_name },
            { label: "Auteur", value: `${item.submitted_by_name ?? "—"} (${ROLE_LABELS[item.submitted_by_role]})` },
          ]}
        />
        <section aria-labelledby="decl-content">
          <h3 id="decl-content" className="mb-1.5 text-base font-semibold">
            Contenu déclaré par la patiente
          </h3>
          <p className="rounded-[var(--radius-control)] border border-line bg-surface-soft p-3 text-base whitespace-pre-line">{item.content}</p>
          <p className="mt-1.5 text-sm text-ink-muted">Information non vérifiée, distincte des données cliniques du dossier.</p>
        </section>
        <section aria-labelledby="decl-history">
          <h3 id="decl-history" className="mb-2 text-base font-semibold">
            Historique du traitement
          </h3>
          <ol className="space-y-2 border-l border-line pl-4 text-base">
            <li>
              Transmise le {formatDateTime(item.created_at)} par {item.submitted_by_name ?? "la patiente"}
            </li>
            {item.reviewed_at ? (
              <li>
                Prise en compte le {formatDateTime(item.reviewed_at)}
                {item.reviewed_by_name && ` par ${item.reviewed_by_name}`}
              </li>
            ) : (
              <li className="text-ink-muted">En attente de prise en compte</li>
            )}
          </ol>
        </section>
        <FormError message={review.error} />
        <FormActions>
          <ButtonLink to={`/patientes/${item.patient_id}`} icon="folder">
            Ouvrir le dossier
          </ButtonLink>
          {!item.reviewed_at && (
            <Button variant="primary" icon="check" loading={review.busy} onClick={() => void review.run()}>
              Marquer comme prise en compte
            </Button>
          )}
        </FormActions>
      </div>
    </Modal>
  );
}

export function SelfReportsInbox() {
  const [view, setView] = useState<"false" | "true" | "">("false");
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<StaffSelfReport | null>(null);
  const term = useDebounced(search.trim());
  const query = useQuery(
    () =>
      api.care.selfReports.list({
        reviewed: view,
        category: category || undefined,
        search: term || undefined,
        from: from || undefined,
        to: to || undefined,
        page,
        page_size: 25,
      }),
    [view, category, term, from, to, page],
    { tags: ["self-reports"] },
  );
  usePolling(query.reload, 60_000);
  const reset = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    setPage(1);
  };
  const active = [category, term, from, to].filter(Boolean).length;

  return (
    <div className="space-y-5">
      <PageHeader title="Déclarations des patientes" description="Symptômes, mesures, questions et informations transmis depuis l'espace patiente." />
      <Notice tone="info">
        Ces messages ne sont pas un canal d'urgence pour les patientes : elles sont invitées à se rendre au centre de santé en cas d'urgence.
      </Notice>
      <Tabs
        label="Statut des déclarations"
        value={view}
        onChange={reset(setView)}
        tabs={[
          { value: "false", label: "À prendre en compte" },
          { value: "true", label: "Prises en compte" },
          { value: "", label: "Toutes" },
        ]}
      />
      <Card padded={false}>
        <FilterBar active={active}>
          <div className="ui-filters-grow">
            <SearchInput value={search} onChange={reset(setSearch)} label="Rechercher une déclaration" placeholder="N° de dossier, nom ou référence DEC-…" />
          </div>
          <SelectField label="Type" value={category} onChange={(event) => reset(setCategory)(event.target.value)} placeholder="Tous" options={optionsOf(SELF_REPORT_LABELS)} />
          <TextField label="Du" type="date" value={from} onChange={(event) => reset(setFrom)(event.target.value)} />
          <TextField label="Au" type="date" value={to} min={from || undefined} onChange={(event) => reset(setTo)(event.target.value)} />
        </FilterBar>
        {query.error ? (
          <ErrorState error={query.error} onRetry={query.reload} />
        ) : !query.data ? (
          <div className="p-5">
            <Skeleton lines={5} />
          </div>
        ) : query.data.results.length === 0 ? (
          <EmptyState icon="check" title={active ? "Aucune déclaration ne correspond aux filtres" : view === "false" ? "Aucune déclaration à prendre en compte" : "Aucune déclaration"} />
        ) : (
          <>
            <DataTable<StaffSelfReport>
              caption="Déclarations des patientes"
              rows={query.data.results}
              rowKey={(item) => item.id}
              onRowClick={setSelected}
              rowLabel={(item) => `Ouvrir la déclaration ${item.reference}`}
              rowClassName={(item) => (item.reviewed_at ? undefined : "font-medium")}
              columns={[
                {
                  key: "patient",
                  header: "Patiente",
                  primary: true,
                  cell: (item) => (
                    <span className="block">
                      <span className="block">{item.patient_name}</span>
                      <span className="block font-mono text-xs text-ink-muted">{item.patient_record_number}</span>
                    </span>
                  ),
                },
                { key: "ref", header: "Référence", hideBelow: "xl", cell: (item) => <span className="font-mono text-sm whitespace-nowrap">{item.reference}</span> },
                { key: "type", header: "Type", cell: (item) => SELF_REPORT_LABELS[item.category] },
                { key: "structure", header: "Structure d'origine", hideBelow: "xl", cell: (item) => item.structure_name },
                { key: "author", header: "Auteur", hideBelow: "lg", cell: (item) => item.submitted_by_name ?? "—" },
                {
                  key: "date",
                  header: "Date",
                  cell: (item) => (
                    <span className="whitespace-nowrap" title={formatDateTime(item.created_at)}>
                      {formatRelative(item.created_at)}
                    </span>
                  ),
                },
                { key: "status", header: "Statut", cell: (item) => <Badge tone={DECLARATION_STATUS[item.status].tone}>{DECLARATION_STATUS[item.status].label}</Badge> },
              ]}
            />
            <Pagination page={page} count={query.data.count} pageSize={25} hasNext={Boolean(query.data.next)} hasPrevious={Boolean(query.data.previous)} onChange={setPage} />
          </>
        )}
      </Card>
      {selected && <DeclarationDetail report={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}
