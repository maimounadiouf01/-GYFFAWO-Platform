/**
 * Graphiques légers (CSS, sans dépendance) alimentés exclusivement par les données de l'API.
 * Chaque graphique expose ses valeurs en texte (accessibilité, lecture exacte).
 */
import type { Tone } from "../lib/labels";

const BAR_TONE: Record<string, string> = {
  brand: "bg-brand-500",
  accent: "bg-accent-500",
  info: "bg-info-600",
  warning: "bg-warning-600",
  danger: "bg-danger-600",
  success: "bg-success-600",
  neutral: "bg-ink-muted",
  muted: "bg-line-strong",
};

export interface BarDatum {
  key: string;
  label: string;
  value: number;
  tone?: Tone;
}

/** Barres horizontales triées : répartition d'un total. */
export function HorizontalBars({ data, emptyText = "Aucune donnée.", unit }: { data: BarDatum[]; emptyText?: string; unit?: string }) {
  const max = Math.max(0, ...data.map((item) => item.value));
  if (!data.length || max === 0) return <p className="text-[13.5px] text-ink-muted">{emptyText}</p>;
  return (
    <ul className="space-y-2.5">
      {data.map((item) => (
        <li key={item.key}>
          <div className="mb-1 flex justify-between gap-3 text-[13.5px]">
            <span className="truncate">{item.label}</span>
            <span className="shrink-0 font-semibold tabular">
              {item.value}
              {unit ? ` ${unit}` : ""}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-canvas">
            <div className={`h-full rounded-full ${BAR_TONE[item.tone ?? "brand"]}`} style={{ width: `${(item.value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export interface SeriesDef {
  key: string;
  label: string;
  tone: Tone;
}

/** Colonnes groupées par période (ex. activité mensuelle). */
export function ColumnChart({
  periods,
  series,
  values,
  height = 160,
}: {
  periods: { key: string; label: string }[];
  series: SeriesDef[];
  values: Record<string, Record<string, number>>;
  height?: number;
}) {
  const max = Math.max(1, ...periods.flatMap((period) => series.map((serie) => values[period.key]?.[serie.key] ?? 0)));
  return (
    <figure>
      <div className="flex items-end gap-3 border-b border-line pb-1" style={{ height }} role="img" aria-label="Évolution de l'activité par période">
        {periods.map((period) => (
          <div key={period.key} className="flex h-full min-w-0 flex-1 items-end justify-center gap-1">
            {series.map((serie) => {
              const value = values[period.key]?.[serie.key] ?? 0;
              return (
                <div key={serie.key} className="flex h-full w-full max-w-[22px] flex-col justify-end" title={`${period.label} · ${serie.label} : ${value}`}>
                  <span className="mb-0.5 text-center text-[10.5px] font-semibold text-ink-muted tabular">{value || ""}</span>
                  <div className={`w-full rounded-t-[4px] ${BAR_TONE[serie.tone]}`} style={{ height: `${(value / max) * 100}%`, minHeight: value ? 3 : 0 }} />
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-3">
        {periods.map((period) => (
          <span key={period.key} className="flex-1 truncate text-center text-[11.5px] text-ink-muted capitalize">
            {period.label}
          </span>
        ))}
      </div>
      <figcaption className="mt-3 flex flex-wrap gap-4 text-[12.5px] text-ink-soft">
        {series.map((serie) => (
          <span key={serie.key} className="inline-flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 rounded-[3px] ${BAR_TONE[serie.tone]}`} />
            {serie.label}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
