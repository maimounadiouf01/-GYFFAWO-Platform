/**
 * Nouvelle demande (brouillon) : `POST /teleexpertise/requests/`.
 * Le backend génère le résumé clinique depuis le dossier ; il est relu et complété
 * (notes) sur la page de la demande avant soumission.
 * Spécialiste : choix nominatif (`GET /teleexpertise/requests/specialists/`) ou file commune
 * (aucun spécialiste désigné : tous les gynécologues du réseau sont notifiés).
 */
import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../../api/endpoints";
import { invalidate, useAction, useQuery } from "../../api/hooks";
import type { Patient, TelePriority, TeleMode } from "../../api/types";
import { Button, Card, FormActions, FormError, FormGrid, PageHeader, SelectField, TextArea, TextField } from "../../components/ui";
import { newId } from "../../lib/id";
import { TELE_MODE_LABELS, TELE_PRIORITY, optionsOf } from "../../lib/labels";
import { rememberPatient } from "../shared/lookups";
import { PatientPicker } from "../shared/PatientPicker";

export function TeleNewPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [patient, setPatient] = useState<Patient | null>(null);
  const [id] = useState(newId);
  const [specialist, setSpecialist] = useState("");
  const specialists = useQuery(() => api.tele.specialists(), []);

  useEffect(() => {
    const preset = params.get("patiente");
    if (!preset) return;
    api.patients.get(preset).then(
      (found) => {
        rememberPatient(found);
        setPatient(found);
      },
      () => {},
    );
  }, [params]);

  const action = useAction(
    (body: { mode: TeleMode; priority: TelePriority; reason: string; question: string }) =>
      api.tele.create({ id, patient: patient?.id ?? "", specialist: specialist || null, ...body }),
    {
      onSuccess: (created) => {
        invalidate("tele", `record:${created.patient}`);
        navigate(`/teleexpertise/${created.id}`, { replace: true });
      },
    },
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void action.run({
      mode: String(data.get("mode")) as TeleMode,
      priority: String(data.get("priority")) as TelePriority,
      reason: String(data.get("reason") ?? "").trim(),
      question: String(data.get("question") ?? "").trim(),
    });
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Nouvelle demande d'avis" back={{ to: "/teleexpertise", label: "Téléexpertise" }} description="Étape 1 sur 2 : la demande est créée en brouillon avec un résumé clinique généré depuis le dossier." />
      <Card>
        <form onSubmit={submit} noValidate className="space-y-5">
          <FormGrid>
            <div className="sm:col-span-2">
              <PatientPicker value={patient} onChange={setPatient} required error={action.fieldErrors.patient} />
            </div>
            <SelectField label="Mode" name="mode" required defaultValue="teleexpertise" options={optionsOf(TELE_MODE_LABELS)} error={action.fieldErrors.mode} hint="Téléassistance : échange en direct prévu avec le spécialiste." />
            <SelectField label="Urgence" name="priority" required defaultValue="routine" options={Object.entries(TELE_PRIORITY).map(([key, value]) => [key, value.label])} error={action.fieldErrors.priority} />
            <TextField label="Motif" name="reason" required maxLength={300} className="sm:col-span-2" error={action.fieldErrors.reason} />
            <TextArea label="Question posée au spécialiste" name="question" required rows={4} className="sm:col-span-2" error={action.fieldErrors.question} />
          </FormGrid>
          <SelectField
            label="Spécialiste sollicité"
            value={specialist}
            onChange={(event) => setSpecialist(event.target.value)}
            placeholder="File commune (tous les gynécologues du réseau)"
            options={(specialists.data ?? []).map((item) => [item.id, `Dr ${item.first_name} ${item.last_name}`] as [string, string])}
            error={action.fieldErrors.specialist}
            hint={
              specialists.error
                ? "Liste des spécialistes indisponible : la demande sera proposée en file commune."
                : specialist
                  ? "Seul ce spécialiste est notifié et peut prendre en charge la demande."
                  : "Tous les gynécologues du réseau sont notifiés ; le premier disponible la prend en charge."
            }
          />
          <FormError message={action.error} />
          <FormActions>
            <Button onClick={() => navigate(-1)}>Annuler</Button>
            <Button type="submit" variant="primary" loading={action.busy} disabled={!patient}>
              Créer le brouillon
            </Button>
          </FormActions>
        </form>
      </Card>
    </div>
  );
}
