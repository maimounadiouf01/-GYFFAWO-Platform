/** Boîtes de travail des soignants : alertes (`/alerts/`) et déclarations des patientes (`/care/self-reports/`). */
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api/endpoints";
import { useAction, useQuery } from "../../api/hooks";
import type { AlertState } from "../../api/types";
import { Badge, Button, Card, EmptyState, ErrorState, Notice, PageHeader, Pagination, Skeleton, Tabs, useToast } from "../../components/ui";
import { formatDateTime, formatRelative, fullName } from "../../lib/format";
import { ALERT_SEVERITY, ALERT_STATE, SELF_REPORT_LABELS } from "../../lib/labels";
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
                      {alert.description && <p className="mt-0.5 text-[13.5px] whitespace-pre-line">{alert.description}</p>}
                      <p className="mt-1 text-[12.5px] text-ink-muted">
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

export function SelfReportsInbox() {
  const toast = useToast();
  const [view, setView] = useState<"pending" | "all">("pending");
  const [page, setPage] = useState(1);
  const query = useQuery(
    () => api.care.selfReports.list({ reviewed: view === "pending" ? "false" : undefined, page }),
    [view, page],
    { tags: ["self-reports"] },
  );
  const names = usePatients(query.data?.results.map((item) => item.patient_id) ?? []);
  const review = useAction((id: string) => api.care.selfReports.review(id), {
    invalidates: ["self-reports"],
    onSuccess: () => toast("Déclaration marquée comme lue.", "success"),
  });

  return (
    <div className="space-y-5">
      <PageHeader title="Déclarations des patientes" description="Symptômes, mesures et questions transmis depuis l'espace patiente." />
      <Notice tone="info">
        Ces messages ne sont pas un canal d'urgence pour les patientes : elles sont invitées à se rendre au centre de santé en cas d'urgence.
      </Notice>
      <Tabs
        label="Filtre"
        value={view}
        onChange={(value) => {
          setView(value);
          setPage(1);
        }}
        tabs={[
          { value: "pending", label: "À lire" },
          { value: "all", label: "Toutes" },
        ]}
      />
      <Card padded={false}>
        {review.error && (
          <div className="p-4">
            <Notice tone="danger">{review.error}</Notice>
          </div>
        )}
        {query.error ? (
          <ErrorState error={query.error} onRetry={query.reload} />
        ) : !query.data ? (
          <div className="p-5">
            <Skeleton lines={5} />
          </div>
        ) : query.data.results.length === 0 ? (
          <EmptyState icon="check" title={view === "pending" ? "Aucune déclaration à lire" : "Aucune déclaration"} />
        ) : (
          <>
            <ul className="divide-y divide-line">
              {query.data.results.map((report) => (
                <li key={report.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <p className="text-[12.5px] font-semibold text-ink-muted">
                      {SELF_REPORT_LABELS[report.category]} · {formatRelative(report.created_at)} ·{" "}
                      <Link to={`/patientes/${report.patient_id}`} className="text-brand-700 hover:underline">
                        {fullName(names[report.patient_id] ?? undefined) || "Dossier"}
                      </Link>
                    </p>
                    <p className="mt-1 text-[14px] whitespace-pre-line">{report.content}</p>
                  </div>
                  {report.reviewed_at ? (
                    <Badge tone="success">Lue le {formatDateTime(report.reviewed_at)}</Badge>
                  ) : (
                    <Button size="sm" variant="subtle" icon="check" loading={review.busy} onClick={() => void review.run(report.id)}>
                      Marquer comme lue
                    </Button>
                  )}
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
