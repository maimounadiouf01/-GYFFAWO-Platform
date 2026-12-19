/**
 * Rendez-vous (`/appointments/`).
 * - Patiente : demande un créneau à une structure active, annule ses demandes.
 * - Sage-femme / infirmier·ère : fixe un rendez-vous (patiente du périmètre), confirme
 *   (éventuellement sur un autre créneau, avec note), refuse, annule, marque honoré / absence.
 */
import { useState, type FormEvent } from "react";
import { api } from "../../api/endpoints";
import { useAction, useQuery } from "../../api/hooks";
import type { Appointment, AppointmentStatus, Patient } from "../../api/types";
import { useUser } from "../../auth/AuthContext";
import { Badge, Button, Card, EmptyState, ErrorState, FormActions, FormError, FormGrid, Modal, Notice, PageHeader, Pagination, SelectField, Skeleton, Tabs, TextArea, TextField, useToast } from "../../components/ui";
import { formatDateLong, formatTime, fromDateTimeLocal, fullName, toDateTimeLocal } from "../../lib/format";
import { newId } from "../../lib/id";
import { APPOINTMENT_STATUS } from "../../lib/labels";
import { isPatient } from "../../lib/roles";
import { useStructures, usePatients } from "../shared/lookups";
import { PatientPicker } from "../shared/PatientPicker";

type View = "upcoming" | AppointmentStatus | "all";
const TAGS = ["appointments"];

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

function ScheduleModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [patient, setPatient] = useState<Patient | null>(null);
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

function AppointmentRow({ item, patientName, staff }: { item: Appointment; patientName: string; staff: boolean }) {
  const toast = useToast();
  const [deciding, setDeciding] = useState<"confirm" | "decline" | null>(null);
  const move = useAction(
    (name: "cancel" | "complete" | "noShow") => api.appointments[name](item.id),
    { invalidates: TAGS, onSuccess: () => toast("Rendez-vous mis à jour.", "success") },
  );
  const when = item.scheduled_start ?? item.requested_start;
  const open = item.status === "requested" || item.status === "confirmed";
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
      <div className="flex min-w-0 flex-1 gap-4">
        <div className="w-14 shrink-0 text-center">
          <p className="text-[18px] font-semibold tabular">{formatTime(when)}</p>
        </div>
        <div className="min-w-0">
          <p className="font-semibold">
            {staff ? patientName : item.structure_name} <Badge tone={APPOINTMENT_STATUS[item.status].tone}>{APPOINTMENT_STATUS[item.status].label}</Badge>
          </p>
          {item.reason && <p className="text-[13.5px]">{item.reason}</p>}
          {item.status === "requested" && <p className="text-[12.5px] text-ink-muted">Créneau souhaité, en attente de confirmation.</p>}
          {item.scheduled_start && item.scheduled_start !== item.requested_start && (
            <p className="text-[12.5px] text-ink-muted">Demandé initialement : {formatDateLong(item.requested_start)} {formatTime(item.requested_start)}</p>
          )}
          {item.response_note && <p className="text-[13px] text-ink-soft">Note : {item.response_note}</p>}
          {move.error && <p className="text-[12.5px] text-danger-600">{move.error}</p>}
        </div>
      </div>
      <div className="flex flex-wrap gap-1">
        {staff && item.status === "requested" && (
          <>
            <Button size="sm" variant="primary" onClick={() => setDeciding("confirm")}>
              Confirmer
            </Button>
            <Button size="sm" onClick={() => setDeciding("decline")}>
              Refuser
            </Button>
          </>
        )}
        {staff && item.status === "confirmed" && (
          <>
            <Button size="sm" onClick={() => setDeciding("confirm")}>
              Changer le créneau
            </Button>
            <Button size="sm" variant="subtle" icon="check" loading={move.busy} onClick={() => void move.run("complete")}>
              Honoré
            </Button>
            <Button size="sm" variant="ghost" loading={move.busy} onClick={() => void move.run("noShow")}>
              Absence
            </Button>
          </>
        )}
        {open && (
          <Button size="sm" variant="ghost" icon="x" loading={move.busy} onClick={() => void move.run("cancel")}>
            Annuler
          </Button>
        )}
      </div>
      {deciding && <DecisionModal appointment={item} mode={deciding} onClose={() => setDeciding(null)} />}
    </li>
  );
}

export function AppointmentsPage() {
  const user = useUser();
  const patientMode = isPatient(user.role);
  const [view, setView] = useState<View>("upcoming");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const query = useQuery(
    () =>
      api.appointments.list({
        upcoming: view === "upcoming" ? "true" : undefined,
        status: view !== "upcoming" && view !== "all" ? view : undefined,
        page,
        page_size: 25,
      }),
    [view, page],
    { tags: TAGS },
  );
  const names = usePatients(patientMode ? [] : (query.data?.results.map((item) => item.patient) ?? []));
  const items = [...(query.data?.results ?? [])].sort((a, b) => {
    const order = new Date(a.scheduled_start ?? a.requested_start).getTime() - new Date(b.scheduled_start ?? b.requested_start).getTime();
    return view === "upcoming" || view === "requested" ? order : -order;
  });
  const groups = new Map<string, Appointment[]>();
  for (const item of items) {
    const key = formatDateLong(item.scheduled_start ?? item.requested_start);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }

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
      <Tabs
        label="Filtrer les rendez-vous"
        value={view}
        onChange={(value) => {
          setView(value);
          setPage(1);
        }}
        tabs={[
          { value: "upcoming", label: "À venir" },
          { value: "requested", label: "Demandes" },
          { value: "confirmed", label: "Confirmés" },
          { value: "completed", label: "Honorés" },
          { value: "all", label: "Tous" },
        ]}
      />
      <Card padded={false}>
        {query.error ? (
          <ErrorState error={query.error} onRetry={query.reload} />
        ) : !query.data ? (
          <div className="p-5">
            <Skeleton lines={5} />
          </div>
        ) : items.length === 0 ? (
          <EmptyState icon="calendar" title="Aucun rendez-vous" />
        ) : (
          <>
            {[...groups.entries()].map(([day, list]) => (
              <section key={day}>
                <h2 className="border-b border-line bg-surface-soft px-5 py-2 text-[13px] font-semibold capitalize text-ink-soft">{day}</h2>
                <ul className="divide-y divide-line">
                  {list.map((item) => (
                    <AppointmentRow
                      key={item.id}
                      item={item}
                      staff={!patientMode}
                      patientName={(item.patient && fullName(names[item.patient] ?? undefined)) || "Patiente (compte non relié au dossier)"}
                    />
                  ))}
                </ul>
              </section>
            ))}
            <Pagination page={page} count={query.data.count} pageSize={25} hasNext={Boolean(query.data.next)} hasPrevious={Boolean(query.data.previous)} onChange={setPage} />
          </>
        )}
      </Card>
      {creating && (patientMode ? <RequestModal onClose={() => setCreating(false)} /> : <ScheduleModal onClose={() => setCreating(false)} />)}
    </div>
  );
}
