/**
 * Rendez-vous (`/appointments/`).
 * - Patiente : demande un créneau à une structure active, annule ses demandes.
 * - Sage-femme / infirmier·ère : fixe un rendez-vous (patiente du périmètre), confirme
 *   (éventuellement sur un autre créneau, avec note), refuse, annule avec motif,
 *   marque honoré / absence.
 * Liste filtrable (recherche, statut, période, structure, « mes rendez-vous »), tri
 * serveur, indicateurs, vue calendrier (jour / semaine / mois), fiche détaillée avec
 * historique des statuts. Actualisation automatique quand l'onglet est visible.
 */
import { useMemo, useState, type FormEvent } from "react";
import { api } from "../../api/endpoints";
import { useAction, useDebounced, usePolling, useQuery } from "../../api/hooks";
import type { Appointment, AppointmentStatus, Patient } from "../../api/types";
import { useUser } from "../../auth/AuthContext";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  DescriptionList,
  EmptyState,
  ErrorState,
  FilterBar,
  FormActions,
  FormError,
  FormGrid,
  Modal,
  Notice,
  PageHeader,
  Pagination,
  SearchInput,
  SelectField,
  Skeleton,
  StatCard,
  StatGrid,
  Tabs,
  TextArea,
  TextField,
  useToast,
} from "../../components/ui";
import { dayKey, formatDateLong, formatDateTime, formatTime, fromDateTimeLocal, toDateTimeLocal } from "../../lib/format";
import { newId } from "../../lib/id";
import { APPOINTMENT_STATUS, ROLE_LABELS, optionsOf } from "../../lib/labels";
import { isPatient } from "../../lib/roles";
import { useStructures } from "../shared/lookups";
import { PatientPicker } from "../shared/PatientPicker";

const TAGS = ["appointments"];
const REFRESH_MS = 60_000;
const slotOf = (item: Appointment) => item.scheduled_start ?? item.requested_start;

function minDateTime() {
  const soon = new Date(Date.now() + 5 * 60 * 1000);
  return toDateTimeLocal(soon);
}

function RequestModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const user = useUser();
  const { structures, error: structuresError } = useStructures();
  const [id] = useState(newId);
  const action = useAction((body: { structure: string; requested_start: string; reason: string }) => api.appointments.request({ id, ...body }), {
    invalidates: TAGS,
    onSuccess: () => {
      toast("Demande envoyée à la structure.", "success");
      onClose();
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void action.run({
      structure: String(data.get("structure") ?? ""),
      requested_start: fromDateTimeLocal(String(data.get("requested_start") ?? "")) ?? "",
      reason: String(data.get("reason") ?? "").trim(),
    });
  }
  const defaultStructure = structures.find((item) => item.name === user.structure_name)?.id ?? "";
  return (
    <Modal open onClose={onClose} title="Demander un rendez-vous" description="La structure confirme le créneau ou vous en propose un autre.">
      <form onSubmit={submit} noValidate className="space-y-5">
        <FormGrid cols={1}>
          <SelectField
            label="Structure de santé"
            name="structure"
            required
            placeholder="Choisir une structure"
            defaultValue={defaultStructure}
            key={defaultStructure}
            options={structures.map((item) => [item.id, `${item.name}${item.district ? ` · ${item.district}` : ""}`])}
            error={action.fieldErrors.structure ?? structuresError}
          />
          <TextField label="Créneau souhaité" name="requested_start" type="datetime-local" required min={minDateTime()} error={action.fieldErrors.requested_start} />
          <TextArea label="Motif" name="reason" maxLength={300} optional error={action.fieldErrors.reason} />
        </FormGrid>
        <FormError message={action.error} />
        <FormActions>
          <Button onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" loading={action.busy}>
            Envoyer la demande
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

/** Soignant : fixe un rendez-vous ; `initialPatient` pré-sélectionne la patiente (depuis son dossier). */
export function ScheduleModal({ onClose, initialPatient = null }: { onClose: () => void; initialPatient?: Patient | null }) {
  const toast = useToast();
  const [patient, setPatient] = useState<Patient | null>(initialPatient);
  const [id] = useState(newId);
  const action = useAction((body: { patient: string; scheduled_start: string; reason: string }) => api.appointments.schedule({ id, ...body }), {
    invalidates: TAGS,
    onSuccess: () => {
      toast("Rendez-vous fixé. La patiente est notifiée si elle a un compte.", "success");
      onClose();
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void action.run({
      patient: patient?.id ?? "",
      scheduled_start: fromDateTimeLocal(String(data.get("scheduled_start") ?? "")) ?? "",
      reason: String(data.get("reason") ?? "").trim(),
    });
  }
  return (
    <Modal open onClose={onClose} title="Fixer un rendez-vous">
      <form onSubmit={submit} noValidate className="space-y-5">
        <FormGrid cols={1}>
          <PatientPicker value={patient} onChange={setPatient} required error={action.fieldErrors.patient} />
          <TextField label="Date et heure" name="scheduled_start" type="datetime-local" required error={action.fieldErrors.scheduled_start} />
          <TextArea label="Motif" name="reason" maxLength={300} optional error={action.fieldErrors.reason} />
        </FormGrid>
        <FormError message={action.error} />
        <FormActions>
          <Button onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" loading={action.busy} disabled={!patient}>
            Fixer le rendez-vous
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

function DecisionModal({ appointment, mode, onClose }: { appointment: Appointment; mode: "confirm" | "decline"; onClose: () => void }) {
  const toast = useToast();
  const action = useAction(
    (values: { scheduled_start?: string; response_note: string }) =>
      mode === "confirm" ? api.appointments.confirm(appointment.id, values) : api.appointments.decline(appointment.id, values.response_note),
    {
      invalidates: TAGS,
      onSuccess: () => {
        toast(mode === "confirm" ? "Rendez-vous confirmé." : "Demande refusée.", "success");
        onClose();
      },
    },
  );
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const slot = fromDateTimeLocal(String(data.get("scheduled_start") ?? ""));
    void action.run({ scheduled_start: slot ?? undefined, response_note: String(data.get("response_note") ?? "").trim() });
  }
  return (
    <Modal open onClose={onClose} title={mode === "confirm" ? "Confirmer le rendez-vous" : "Refuser la demande"} description={`Créneau demandé : ${formatDateLong(appointment.requested_start)} à ${formatTime(appointment.requested_start)}`}>
      <form onSubmit={submit} noValidate className="space-y-5">
        <FormGrid cols={1}>
          {mode === "confirm" && (
            <TextField
              label="Créneau retenu"
              name="scheduled_start"
              type="datetime-local"
              defaultValue={toDateTimeLocal(appointment.scheduled_start ?? appointment.requested_start)}
              hint="Modifiez pour proposer un autre créneau."
              error={action.fieldErrors.scheduled_start}
            />
          )}
          <TextArea label="Note pour la patiente" name="response_note" maxLength={500} optional error={action.fieldErrors.response_note} />
        </FormGrid>
        <FormError message={action.error} />
        <FormActions>
          <Button onClick={onClose}>Retour</Button>
          <Button type="submit" variant={mode === "confirm" ? "primary" : "danger"} loading={action.busy}>
            {mode === "confirm" ? "Confirmer" : "Refuser"}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

const ACTION_LABELS: Record<string, string> = {
  create: "Création",
  confirm: "Confirmation",
  decline: "Refus",
  cancel: "Annulation",
  complete: "Rendez-vous honoré",
  no_show: "Absence constatée",
  update: "Modification",
};

function StatusBadge({ status }: { status: AppointmentStatus }) {
  return <Badge tone={APPOINTMENT_STATUS[status].tone}>{APPOINTMENT_STATUS[status].label}</Badge>;
}

function CancelModal({ appointment, staff, onClose, onDone }: { appointment: Appointment; staff: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const action = useAction((reason: string) => api.appointments.cancel(appointment.id, reason), {
    invalidates: TAGS,
    onSuccess: () => {
      toast("Rendez-vous annulé.", "success");
      onDone();
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void action.run(String(new FormData(event.currentTarget).get("reason") ?? "").trim());
  }
  return (
    <Modal open onClose={onClose} title="Annuler le rendez-vous" description={`${appointment.reference} · ${formatDateLong(slotOf(appointment))} à ${formatTime(slotOf(appointment))}`} size="sm">
      <form onSubmit={submit} noValidate className="space-y-5">
        <TextArea
          label="Motif d'annulation"
          name="reason"
          maxLength={500}
          required={staff}
          optional={!staff}
          hint={staff ? "Communiqué à la patiente si elle dispose d'un compte." : undefined}
          error={action.fieldErrors.reason}
        />
        <FormError message={action.error} />
        <FormActions>
          <Button onClick={onClose}>Retour</Button>
          <Button type="submit" variant="danger" loading={action.busy}>
            Annuler le rendez-vous
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

function AppointmentDetail({ appointment, staff, onClose }: { appointment: Appointment; staff: boolean; onClose: () => void }) {
  const toast = useToast();
  const [deciding, setDeciding] = useState<"confirm" | "decline" | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const current = useQuery(() => api.appointments.get(appointment.id), [appointment.id], { tags: TAGS });
  const history = useQuery(() => api.appointments.history(appointment.id), [appointment.id], { tags: TAGS });
  const item = current.data ?? appointment;
  const [confirming, setConfirming] = useState<"complete" | "noShow" | null>(null);
  const move = useAction((name: "complete" | "noShow") => api.appointments[name](item.id), {
    invalidates: TAGS,
    onSuccess: () => {
      setConfirming(null);
      toast("Rendez-vous mis à jour.", "success");
    },
  });
  const open = item.status === "requested" || item.status === "confirmed";

  if (deciding) return <DecisionModal appointment={item} mode={deciding} onClose={() => setDeciding(null)} />;
  if (confirming)
    return (
      <ConfirmDialog
        open
        title={confirming === "complete" ? "Marquer le rendez-vous comme honoré ?" : "Constater l'absence de la patiente ?"}
        message={`${item.patient_name ?? "Patiente"} · ${formatDateLong(slotOf(item))} à ${formatTime(slotOf(item))}. Ce changement de statut est définitif et tracé.`}
        confirmLabel={confirming === "complete" ? "Marquer honoré" : "Constater l'absence"}
        busy={move.busy}
        error={move.error}
        onConfirm={() => void move.run(confirming)}
        onClose={() => {
          move.reset();
          setConfirming(null);
        }}
      />
    );
  if (cancelling) return <CancelModal appointment={item} staff={staff} onClose={() => setCancelling(false)} onDone={() => setCancelling(false)} />;

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={
        <span className="inline-flex flex-wrap items-center gap-2">
          Rendez-vous <span className="font-mono text-base text-ink-soft">{item.reference}</span>
        </span>
      }
      description={`${formatDateLong(slotOf(item))} à ${formatTime(slotOf(item))}`}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={item.status} />
          {item.status === "requested" && <span className="text-sm text-ink-muted">Créneau souhaité, en attente de confirmation.</span>}
        </div>
        <DescriptionList
          items={[
            { label: "Patiente", value: item.patient_name ?? "—", empty: !item.patient_name },
            {
              label: "N° de dossier",
              value: item.patient_record_number ?? "Compte non relié à un dossier",
              empty: !item.patient_record_number,
            },
            { label: "Structure", value: item.structure_name },
            { label: "Professionnel responsable", value: item.handled_by_name ?? "Non attribué", empty: !item.handled_by_name },
            { label: "Créneau demandé", value: formatDateTime(item.requested_start) },
            { label: "Créneau retenu", value: item.scheduled_start ? formatDateTime(item.scheduled_start) : "—", empty: !item.scheduled_start },
            { label: "Motif", value: item.reason || "—", empty: !item.reason },
            {
              label: "Demandé par",
              value: item.requested_by_name ? `${item.requested_by_name} (${ROLE_LABELS[item.requested_by_role]})` : "—",
            },
            ...(item.response_note ? [{ label: "Note / motif", value: item.response_note }] : []),
            { label: "Créé le", value: formatDateTime(item.created_at) },
          ]}
        />
        <section aria-labelledby="appt-history">
          <h3 id="appt-history" className="mb-2 text-base font-semibold">
            Historique des statuts
          </h3>
          {history.error ? (
            <p className="text-base text-danger-600">{history.error.message}</p>
          ) : !history.data ? (
            <Skeleton lines={2} />
          ) : history.data.length === 0 ? (
            <p className="text-base text-ink-muted">Aucun changement enregistré.</p>
          ) : (
            <ol className="space-y-3 border-l border-line pl-4">
              {history.data.map((entry, index) => (
                <li key={`${entry.occurred_at}-${index}`} className="relative">
                  <span className="absolute top-1.5 -left-[21px] h-2.5 w-2.5 rounded-full border-2 border-surface bg-brand-500" aria-hidden="true" />
                  <p className="text-base font-medium">
                    {ACTION_LABELS[entry.action] ?? entry.action}
                    {entry.to_status && entry.to_status in APPOINTMENT_STATUS && (
                      <span className="ml-2">
                        <StatusBadge status={entry.to_status as AppointmentStatus} />
                      </span>
                    )}
                  </p>
                  <p className="text-sm text-ink-muted">
                    {formatDateTime(entry.occurred_at)}
                    {entry.actor_name && ` · ${entry.actor_name}`}
                    {entry.actor_role && ` (${ROLE_LABELS[entry.actor_role]})`}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </section>
        <FormError message={move.error} />
        <FormActions>
          {staff && item.status === "requested" && (
            <>
              <Button onClick={() => setDeciding("decline")}>Refuser</Button>
              <Button variant="primary" onClick={() => setDeciding("confirm")}>
                Confirmer
              </Button>
            </>
          )}
          {staff && item.status === "confirmed" && (
            <>
              <Button variant="ghost" onClick={() => setConfirming("noShow")}>
                Absence
              </Button>
              <Button onClick={() => setDeciding("confirm")}>Changer le créneau</Button>
              <Button variant="subtle" icon="check" onClick={() => setConfirming("complete")}>
                Honoré
              </Button>
            </>
          )}
          {open && (
            <Button variant="danger" icon="x" onClick={() => setCancelling(true)}>
              Annuler le rendez-vous
            </Button>
          )}
          {!open && <Button onClick={onClose}>Fermer</Button>}
        </FormActions>
      </div>
    </Modal>
  );
}

// --- Calendrier ------------------------------------------------------------

type CalendarMode = "day" | "week" | "month";

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}
function addDays(date: Date, days: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}
function startOfWeek(date: Date) {
  const day = (date.getDay() + 6) % 7; // lundi = 0
  return addDays(startOfDay(date), -day);
}
function rangeOf(mode: CalendarMode, anchor: Date): [Date, Date] {
  if (mode === "day") return [startOfDay(anchor), startOfDay(anchor)];
  if (mode === "week") {
    const start = startOfWeek(anchor);
    return [start, addDays(start, 6)];
  }
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
  return [startOfWeek(first), addDays(startOfWeek(last), 6)];
}
function shift(mode: CalendarMode, anchor: Date, direction: 1 | -1) {
  if (mode === "day") return addDays(anchor, direction);
  if (mode === "week") return addDays(anchor, 7 * direction);
  return new Date(anchor.getFullYear(), anchor.getMonth() + direction, 1);
}
const WEEKDAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

function CalendarItem({ item, staff, onOpen, compact }: { item: Appointment; staff: boolean; onOpen: (item: Appointment) => void; compact?: boolean }) {
  const label = staff ? (item.patient_name ?? "Patiente") : item.structure_name;
  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      className={`ui-cal-item ui-tone-${APPOINTMENT_STATUS[item.status].tone}`}
      title={`${formatTime(slotOf(item))} · ${label} · ${APPOINTMENT_STATUS[item.status].label}`}
    >
      <span className="tabular font-semibold">{formatTime(slotOf(item))}</span>
      {!compact && <span className="truncate">{label}</span>}
      <span className="sr-only">
        {compact ? label : ""} — {APPOINTMENT_STATUS[item.status].label}
      </span>
    </button>
  );
}

function CalendarView({ staff, filters, onOpen }: { staff: boolean; filters: Record<string, string | undefined>; onOpen: (item: Appointment) => void }) {
  const [mode, setMode] = useState<CalendarMode>("week");
  const [anchor, setAnchor] = useState(() => new Date());
  const [from, to] = rangeOf(mode, anchor);
  const query = useQuery(
    () => api.appointments.list({ ...filters, from: dayKey(from), to: dayKey(to), ordering: "date", page_size: 100 }),
    [mode, dayKey(from), JSON.stringify(filters)],
    { tags: TAGS },
  );
  usePolling(query.reload, REFRESH_MS);
  const byDay = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    for (const item of query.data?.results ?? []) {
      const key = dayKey(slotOf(item));
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    return map;
  }, [query.data]);
  const days: Date[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  const today = dayKey(new Date());
  const title =
    mode === "month"
      ? anchor.toLocaleDateString("fr-FR", { month: "long", year: "numeric" })
      : mode === "week"
        ? `Semaine du ${formatDateLong(from)}`
        : formatDateLong(anchor);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
        <div className="flex items-center gap-1.5">
          <Button size="sm" icon="chevronLeft" aria-label="Période précédente" onClick={() => setAnchor(shift(mode, anchor, -1))} />
          <Button size="sm" onClick={() => setAnchor(new Date())}>
            Aujourd'hui
          </Button>
          <Button size="sm" icon="chevronRight" aria-label="Période suivante" onClick={() => setAnchor(shift(mode, anchor, 1))} />
          <h2 className="ml-2 text-md font-semibold first-letter:uppercase">{title}</h2>
        </div>
        <Tabs<CalendarMode>
          label="Affichage du calendrier"
          value={mode}
          onChange={setMode}
          tabs={[
            { value: "day", label: "Jour" },
            { value: "week", label: "Semaine" },
            { value: "month", label: "Mois" },
          ]}
        />
      </div>
      {query.error ? (
        <ErrorState error={query.error} onRetry={query.reload} />
      ) : !query.data ? (
        <div className="p-5">
          <Skeleton lines={5} />
        </div>
      ) : (
        <>
          {query.data.count > query.data.results.length && (
            <p className="border-b border-line bg-warning-50 px-5 py-2 text-sm text-warning-600">
              {query.data.count} rendez-vous sur la période : seuls les {query.data.results.length} premiers sont affichés. Affinez les filtres ou passez en vue liste.
            </p>
          )}
          {mode === "day" ? (
            (byDay.get(dayKey(anchor)) ?? []).length === 0 ? (
              <EmptyState icon="calendar" title="Aucun rendez-vous ce jour" />
            ) : (
              <ul className="divide-y divide-line">
                {(byDay.get(dayKey(anchor)) ?? []).map((item) => (
                  <li key={item.id}>
                    <button type="button" onClick={() => onOpen(item)} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-left hover:bg-surface-soft">
                      <span className="w-14 text-lg font-semibold tabular">{formatTime(slotOf(item))}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{staff ? (item.patient_name ?? "Patiente") : item.structure_name}</span>
                        <span className="block text-sm text-ink-muted">
                          {[item.patient_record_number, item.reason, item.handled_by_name].filter(Boolean).join(" · ") || item.reference}
                        </span>
                      </span>
                      <StatusBadge status={item.status} />
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <div className={mode === "month" ? "ui-cal ui-cal-month" : "ui-cal ui-cal-week"}>
              {WEEKDAYS.map((name) => (
                <div key={name} className="ui-cal-head" aria-hidden="true">
                  {name}
                </div>
              ))}
              {days.map((day) => {
                const key = dayKey(day);
                const list = byDay.get(key) ?? [];
                const outside = mode === "month" && day.getMonth() !== anchor.getMonth();
                const visible = mode === "month" ? list.slice(0, 3) : list;
                return (
                  <section key={key} className={`ui-cal-day${outside ? " ui-cal-outside" : ""}${key === today ? " ui-cal-today" : ""}`} aria-label={formatDateLong(day)}>
                    <button
                      type="button"
                      className="ui-cal-date"
                      onClick={() => {
                        setAnchor(day);
                        setMode("day");
                      }}
                      aria-label={`Voir le ${formatDateLong(day)}${list.length ? `, ${list.length} rendez-vous` : ""}`}
                    >
                      <span className="md:hidden">{WEEKDAYS[(day.getDay() + 6) % 7]} </span>
                      {day.getDate()}
                    </button>
                    <div className="space-y-1">
                      {visible.map((item) => (
                        <CalendarItem key={item.id} item={item} staff={staff} onOpen={onOpen} compact={mode === "month"} />
                      ))}
                      {list.length > visible.length && <p className="px-1 text-2xs text-ink-muted">+ {list.length - visible.length} autre(s)</p>}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// --- Page ------------------------------------------------------------------

export function AppointmentsPage() {
  const user = useUser();
  const patientMode = isPatient(user.role);
  const staff = !patientMode;
  const { structures } = useStructures();
  const [display, setDisplay] = useState<"list" | "calendar">("list");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [structure, setStructure] = useState("");
  const [mine, setMine] = useState(false);
  const [ordering, setOrdering] = useState<"date" | "-date" | "status" | "-created_at">("-date");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<Appointment | null>(null);
  const term = useDebounced(search.trim());

  const filters = {
    search: term || undefined,
    status: status || undefined,
    structure: structure || undefined,
    handled_by: mine ? user.id : undefined,
  };
  const query = useQuery(
    () => api.appointments.list({ ...filters, from: from || undefined, to: to || undefined, ordering, page, page_size: 25 }),
    [JSON.stringify(filters), from, to, ordering, page],
    { tags: TAGS, enabled: display === "list" },
  );
  const stats = useQuery(() => api.appointments.stats(), [], { tags: TAGS, enabled: staff });
  usePolling(() => {
    if (display === "list") query.reload();
    if (staff) stats.reload();
  }, REFRESH_MS);
  const resetPage = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    setPage(1);
  };
  const activeFilters = [term, status, from, to, structure, mine ? "1" : ""].filter(Boolean).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title={patientMode ? "Mes rendez-vous" : "Rendez-vous"}
        description={patientMode ? "Vos demandes et rendez-vous confirmés." : `Agenda de ${user.structure_name ?? "votre structure"}.`}
        actions={
          <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
            {patientMode ? "Demander un rendez-vous" : "Fixer un rendez-vous"}
          </Button>
        }
      />
      {patientMode && !user.patient_id && (
        <Notice tone="info">Votre compte n'est pas encore relié à votre dossier : la structure verra votre demande sans accès à votre dossier.</Notice>
      )}
      {staff && (
        <StatGrid>
          <StatCard label="Aujourd'hui" value={stats.data?.today ?? "—"} icon="calendarCheck" tone="brand" hint="Demandés ou confirmés" />
          <StatCard label="En attente" value={stats.data?.requested ?? "—"} icon="clock" tone="info" hint="Demandes à traiter" />
          <StatCard label="Confirmés à venir" value={stats.data?.confirmed_upcoming ?? "—"} icon="check" tone="sage" />
          <StatCard label="Annulés" value={stats.data?.cancelled ?? "—"} icon="ban" tone="muted" hint="Depuis l'ouverture" />
        </StatGrid>
      )}
      <Card padded={false}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <Tabs<"list" | "calendar">
            label="Mode d'affichage"
            value={display}
            onChange={setDisplay}
            tabs={[
              { value: "list", label: "Liste", icon: "list" },
              { value: "calendar", label: "Calendrier", icon: "calendar" },
            ]}
          />
          {display === "list" && (
            <div className="w-full sm:w-56">
              <SelectField
                label="Trier par"
                value={ordering}
                onChange={(event) => resetPage(setOrdering)(event.target.value as typeof ordering)}
                options={[
                  ["-date", "Date (plus récente d'abord)"],
                  ["date", "Date (plus proche d'abord)"],
                  ["status", "Statut"],
                  ["-created_at", "Dernières créations"],
                ]}
              />
            </div>
          )}
        </div>
        <FilterBar active={activeFilters}>
          <div className="ui-filters-grow">
            <SearchInput
              value={search}
              onChange={resetPage(setSearch)}
              label="Rechercher un rendez-vous"
              placeholder={staff ? "N° de dossier, nom, motif ou référence RDV-…" : "Motif ou référence RDV-…"}
            />
          </div>
          <SelectField label="Statut" value={status} onChange={(event) => resetPage(setStatus)(event.target.value)} placeholder="Tous" options={optionsOf(Object.fromEntries(Object.entries(APPOINTMENT_STATUS).map(([key, value]) => [key, value.label])))} />
          {display === "list" && (
            <>
              <TextField label="Du" type="date" value={from} onChange={(event) => resetPage(setFrom)(event.target.value)} />
              <TextField label="Au" type="date" value={to} min={from || undefined} onChange={(event) => resetPage(setTo)(event.target.value)} />
            </>
          )}
          {patientMode && structures.length > 1 && (
            <SelectField label="Structure" value={structure} onChange={(event) => resetPage(setStructure)(event.target.value)} placeholder="Toutes" options={structures.map((item) => [item.id, item.name])} />
          )}
          {staff && (
            <SelectField
              label="Professionnel"
              value={mine ? "mine" : ""}
              onChange={(event) => resetPage(setMine)(event.target.value === "mine")}
              options={[
                ["", "Tous"],
                ["mine", "Mes rendez-vous"],
              ]}
            />
          )}
        </FilterBar>
        {display === "calendar" ? (
          <CalendarView staff={staff} filters={filters} onOpen={setSelected} />
        ) : query.error ? (
          <ErrorState error={query.error} onRetry={query.reload} />
        ) : !query.data ? (
          <div className="p-5">
            <Skeleton lines={5} />
          </div>
        ) : query.data.results.length === 0 ? (
          <EmptyState icon="calendar" title={activeFilters ? "Aucun rendez-vous ne correspond aux filtres" : "Aucun rendez-vous"} />
        ) : (
          <>
            <DataTable<Appointment>
              caption="Rendez-vous"
              rows={query.data.results}
              rowKey={(item) => item.id}
              onRowClick={setSelected}
              rowLabel={(item) => `Ouvrir le rendez-vous ${item.reference}`}
              columns={[
                {
                  key: "when",
                  header: "Date et heure",
                  primary: true,
                  cell: (item) => (
                    <span className="block">
                      <span className="block font-medium whitespace-nowrap">{formatDateLong(slotOf(item))}</span>
                      <span className="block text-sm text-ink-muted tabular">
                        {formatTime(slotOf(item))}
                        {item.status === "requested" && " · souhaité"}
                      </span>
                    </span>
                  ),
                },
                { key: "ref", header: "Référence", hideBelow: "xl", cell: (item) => <span className="font-mono text-sm whitespace-nowrap">{item.reference}</span> },
                ...(staff
                  ? [
                      {
                        key: "record",
                        header: "N° de dossier",
                        isEmpty: (item: Appointment) => !item.patient_record_number,
                        cell: (item: Appointment) =>
                          item.patient_record_number ? <span className="font-mono text-sm whitespace-nowrap">{item.patient_record_number}</span> : <span className="text-ink-muted">—</span>,
                      },
                      {
                        key: "patient",
                        header: "Patiente",
                        cell: (item: Appointment) => (
                          <span>
                            {item.patient_name ?? "—"}
                            {!item.patient && <span className="block text-xs text-ink-muted">Compte non relié au dossier</span>}
                          </span>
                        ),
                      },
                    ]
                  : []),
                { key: "structure", header: "Structure", hideBelow: staff ? "xl" : undefined, cell: (item) => item.structure_name },
                {
                  key: "pro",
                  header: "Professionnel",
                  hideBelow: "lg",
                  isEmpty: (item) => !item.handled_by_name,
                  cell: (item) => item.handled_by_name ?? <span className="text-ink-muted">Non attribué</span>,
                },
                {
                  key: "reason",
                  header: "Motif",
                  hideBelow: "xl",
                  isEmpty: (item) => !item.reason,
                  cell: (item) => <span className="line-clamp-2 max-w-[24ch]">{item.reason || "—"}</span>,
                },
                { key: "status", header: "Statut", cell: (item) => <StatusBadge status={item.status} /> },
              ]}
            />
            <Pagination page={page} count={query.data.count} pageSize={25} hasNext={Boolean(query.data.next)} hasPrevious={Boolean(query.data.previous)} onChange={setPage} />
          </>
        )}
      </Card>
      {selected && <AppointmentDetail appointment={selected} staff={staff} onClose={() => setSelected(null)} />}
      {creating && (patientMode ? <RequestModal onClose={() => setCreating(false)} /> : <ScheduleModal onClose={() => setCreating(false)} />)}
    </div>
  );
}
