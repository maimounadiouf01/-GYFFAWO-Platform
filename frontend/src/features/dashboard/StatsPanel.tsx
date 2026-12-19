/** Statistiques agrégées (`GET /dashboard/stats/`) : aucun contenu individuel de patiente. */
import { useState } from "react";
import { api } from "../../api/endpoints";
import { useQuery } from "../../api/hooks";
import type { DashboardStats } from "../../api/types";
import { Card, CardHeader, DataTable, ErrorState, SelectField, Skeleton, StatCard, StatGrid, TextField } from "../../components/ui";
import { formatDate, todayISO } from "../../lib/format";
import {
  ALERT_SEVERITY,
  CONSULTATION_KIND_LABELS,
  REFERRAL_DECISION_LABELS,
  TELE_PRIORITY,
  TELE_STATUS,
} from "../../lib/labels";
import { useStructures } from "../shared/lookups";
import { HorizontalBars } from "../../components/charts";

function daysAgo(days: number) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date.toISOString().slice(0, 10);
}

function Breakdown({ title, data, labels }: { title: string; data: Record<string, number>; labels: Record<string, string> }) {
  const entries = Object.entries(data)
    .sort((a, b) => b[1] - a[1])
    .map(([key, value]) => ({ key, label: labels[key] ?? key, value }));
  return (
    <div>
      <h3 className="ui-section-title">{title}</h3>
      <HorizontalBars data={entries} emptyText="Aucune donnée sur la période." />
    </div>
  );
}

const labelMap = <T extends string>(map: Record<T, { label: string }>) =>
  Object.fromEntries(Object.entries(map).map(([key, value]) => [key, (value as { label: string }).label]));

export function StatsPanel({ allowStructureFilter = false }: { allowStructureFilter?: boolean }) {
  const [from, setFrom] = useState(daysAgo(30));
  const [to, setTo] = useState(todayISO());
  const [structure, setStructure] = useState("");
  const { structures } = useStructures();
  const stats = useQuery<DashboardStats>(
    () => api.dashboard.stats({ from, to, structure: allowStructureFilter && structure ? structure : undefined }),
    [from, to, structure],
  );
  const data = stats.data;
  const structureNames = Object.fromEntries(structures.map((item) => [item.id, item.name]));

  return (
    <div className="space-y-5">
      <Card>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <TextField label="Du" type="date" value={from} max={to} onChange={(event) => event.target.value && setFrom(event.target.value)} />
          <TextField label="Au" type="date" value={to} min={from} max={todayISO()} onChange={(event) => event.target.value && setTo(event.target.value)} />
          {allowStructureFilter && (
            <SelectField
              label="Structure"
              value={structure}
              onChange={(event) => setStructure(event.target.value)}
              placeholder="Toutes les structures"
              options={structures.map((item) => [item.id, item.name])}
            />
          )}
        </div>
      </Card>

      {stats.error ? (
        <ErrorState error={stats.error} onRetry={stats.reload} title="Statistiques indisponibles" />
      ) : !data ? (
        <Card>
          <Skeleton lines={4} />
        </Card>
      ) : (
        <>
          <StatGrid>
            <StatCard label="Consultations validées" value={data.consultations.validated} icon="clipboard" />
            <StatCard
              label="Alertes ouvertes"
              value={data.alerts.open}
              hint={`${data.alerts.total} signalée(s) sur la période`}
              icon="alert"
              tone={data.alerts.open ? "danger" : "success"}
            />
            <StatCard
              label="Téléexpertises soumises"
              value={data.teleexpertise.submitted}
              hint={
                data.teleexpertise.average_response_hours !== null
                  ? `Délai moyen de réponse : ${data.teleexpertise.average_response_hours} h`
                  : `${data.teleexpertise.answered} avec avis rendu`
              }
              icon="stethoscope"
              tone="accent"
            />
            <StatCard label="Orientations décidées" value={data.referrals.total} icon="route" tone="info" />
          </StatGrid>
          <Card>
            <CardHeader
              title="Répartition de l'activité"
              subtitle={`Du ${formatDate(data.period.from)} au ${formatDate(data.period.to)}${
                data.structure_id ? ` · ${structureNames[data.structure_id] ?? "structure"}` : allowStructureFilter ? " · toutes structures" : ""
              }`}
              icon="chart"
            />
            <div className="grid gap-8 md:grid-cols-2 xl:grid-cols-3">
              <Breakdown title="Consultations par type" data={data.consultations.by_kind} labels={CONSULTATION_KIND_LABELS} />
              <Breakdown title="Alertes par gravité" data={data.alerts.by_severity} labels={labelMap(ALERT_SEVERITY)} />
              <Breakdown title="Téléexpertise par statut" data={data.teleexpertise.by_status} labels={labelMap(TELE_STATUS)} />
              <Breakdown title="Téléexpertise par urgence" data={data.teleexpertise.by_priority} labels={labelMap(TELE_PRIORITY)} />
              <Breakdown title="Orientations par décision" data={data.referrals.by_decision} labels={REFERRAL_DECISION_LABELS} />
              {data.usage.by_structure && (
                <Breakdown title="Consultations par structure" data={data.usage.by_structure} labels={structureNames} />
              )}
            </div>
          </Card>
          {data.usage.by_user.length > 0 && (
            <Card>
              <CardHeader title="Activité par professionnel" subtitle="Consultations validées sur la période" icon="users" />
              <DataTable
                caption="Activité par professionnel"
                rows={data.usage.by_user}
                rowKey={(row) => row.user_id}
                initialSort={{ key: "count", direction: "desc" }}
                columns={[
                  { key: "name", header: "Professionnel", primary: true, sortValue: (row) => row.name, cell: (row) => <span className="font-medium">{row.name || "Compte non identifié"}</span> },
                  { key: "count", header: "Consultations", align: "right", sortValue: (row) => row.consultations, cell: (row) => <span className="font-semibold tabular">{row.consultations}</span> },
                ]}
              />
            </Card>
          )}
        </>
      )}
    </div>
  );
}
