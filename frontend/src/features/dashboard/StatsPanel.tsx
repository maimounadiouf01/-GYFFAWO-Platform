/** Statistiques agrégées (`GET /dashboard/stats/`) : aucun contenu individuel de patiente. */
import { useState } from "react";
import { api } from "../../api/endpoints";
import { useQuery } from "../../api/hooks";
import type { DashboardStats } from "../../api/types";
import { Card, CardHeader, ErrorState, SelectField, Skeleton, StatCard, TextField } from "../../components/ui";
import { formatDate, todayISO } from "../../lib/format";
import {
  ALERT_SEVERITY,
  CONSULTATION_KIND_LABELS,
  REFERRAL_DECISION_LABELS,
  TELE_PRIORITY,
  TELE_STATUS,
} from "../../lib/labels";
import { useStructures } from "../shared/lookups";

function daysAgo(days: number) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date.toISOString().slice(0, 10);
}

function Breakdown({ title, data, labels }: { title: string; data: Record<string, number>; labels: Record<string, string> }) {
  const entries = Object.entries(data).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((sum, [, value]) => sum + value, 0);
  return (
    <div>
      <h3 className="mb-3 text-[13px] font-semibold tracking-wide text-ink-muted uppercase">{title}</h3>
      {entries.length === 0 ? (
        <p className="text-[13.5px] text-ink-muted">Aucune donnée sur la période.</p>
      ) : (
        <ul className="space-y-2.5">
          {entries.map(([key, value]) => (
            <li key={key}>
              <div className="mb-1 flex justify-between text-[13.5px]">
                <span>{labels[key] ?? key}</span>
                <span className="font-semibold tabular">{value}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-canvas">
                <div className="h-full rounded-full bg-brand-500" style={{ width: `${total ? (value / total) * 100 : 0}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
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
        <div className="grid gap-4 sm:grid-cols-3">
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
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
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
          </div>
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
              <div className="ui-table-wrap">
                <table className="ui-table">
                  <thead>
                    <tr>
                      <th>Professionnel</th>
                      <th className="text-right">Consultations</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.usage.by_user.map((row) => (
                      <tr key={row.user_id}>
                        <td>{row.name || "Compte non identifié"}</td>
                        <td className="text-right font-semibold tabular">{row.consultations}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          <p className="text-[12.5px] text-ink-muted">
            La complétude des dossiers n'est pas encore calculée : les critères doivent être définis par l'équipe médicale.
          </p>
        </>
      )}
    </div>
  );
}
