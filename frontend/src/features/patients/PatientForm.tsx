/** Création (`POST /patients/`, file hors ligne possible) et modification (`PATCH`, version) d'une patiente. */
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../../api/endpoints";
import { invalidate, useAction } from "../../api/hooks";
import type { Patient } from "../../api/types";
import { Button, FormActions, FormError, FormGrid, Modal, Notice, TextField, useToast } from "../../components/ui";
import { dateOrNull, textOf, todayISO } from "../../lib/format";
import { newId } from "../../lib/id";
import { useOffline } from "../../offline/OfflineContext";
import { rememberPatient } from "../shared/lookups";

// N° de dossier absent : il est attribué par le serveur (CODE-PAT-000001), jamais saisi.
const FIELDS = [
  "first_name",
  "last_name",
  "birth_date",
  "phone",
  "locality",
  "emergency_contact_name",
  "emergency_contact_phone",
] as const;

function readForm(form: HTMLFormElement) {
  const data = new FormData(form);
  return {
    first_name: textOf(data.get("first_name")),
    last_name: textOf(data.get("last_name")),
    birth_date: dateOrNull(data.get("birth_date")),
    phone: textOf(data.get("phone")),
    locality: textOf(data.get("locality")),
    emergency_contact_name: textOf(data.get("emergency_contact_name")),
    emergency_contact_phone: textOf(data.get("emergency_contact_phone")),
  };
}

export function PatientFormModal({ patient, onClose }: { patient?: Patient; onClose: () => void }) {
  const toast = useToast();
  const navigate = useNavigate();
  const { saveClinical, online } = useOffline();
  const [id] = useState(() => patient?.id ?? newId());

  const action = useAction(async (values: ReturnType<typeof readForm>) => {
    if (patient) {
      const changed = Object.fromEntries(FIELDS.filter((key) => values[key] !== patient[key]).map((key) => [key, values[key]]));
      if (Object.keys(changed).length === 0) return { kind: "unchanged" as const };
      const updated = await api.patients.update(patient, changed);
      return { kind: "saved" as const, patient: updated };
    }
    const body = { id, ...values };
    const result = await saveClinical("patient", `Nouvelle patiente ${values.first_name} ${values.last_name}`, body, () =>
      api.patients.create(body),
    );
    return result.queued ? { kind: "queued" as const } : { kind: "saved" as const, patient: result.data };
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = await action.run(readForm(event.currentTarget));
    if (!result) return;
    if (result.kind === "queued") {
      toast("Patiente enregistrée sur l'appareil (chiffrée). Elle sera envoyée au retour de la connexion.", "info");
      onClose();
      return;
    }
    if (result.kind === "saved") {
      rememberPatient(result.patient);
      invalidate("patients", `patient:${result.patient.id}`);
      toast(patient ? "Fiche mise à jour." : "Patiente créée.", "success");
      onClose();
      if (!patient) navigate(`/patientes/${result.patient.id}`);
      return;
    }
    onClose();
  }

  const errors = action.fieldErrors;
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={patient ? "Modifier la fiche d'identité" : "Nouvelle patiente"}
      description={
        patient
          ? `Dossier n° ${patient.record_number}`
          : "Création du dossier dans votre structure. Le numéro de dossier est attribué automatiquement à l'enregistrement."
      }
    >
      <form onSubmit={submit} noValidate className="space-y-5">
        {!patient && !online && (
          <Notice tone="warning" title="Hors connexion">
            La fiche sera enregistrée chiffrée sur l'appareil puis envoyée automatiquement (coffre hors ligne requis). Le
            numéro de dossier sera attribué par le serveur lors de la synchronisation.
          </Notice>
        )}
        <FormGrid>
          <TextField label="Date de naissance" name="birth_date" type="date" max={todayISO()} defaultValue={patient?.birth_date ?? ""} error={errors.birth_date} optional />
          <TextField label="Prénom" name="first_name" required autoComplete="off" defaultValue={patient?.first_name} error={errors.first_name} />
          <TextField label="Nom" name="last_name" required autoComplete="off" defaultValue={patient?.last_name} error={errors.last_name} />
          <TextField label="Téléphone" name="phone" type="tel" defaultValue={patient?.phone} error={errors.phone} optional />
          <TextField label="Localité" name="locality" defaultValue={patient?.locality} error={errors.locality} optional />
          <TextField label="Personne à prévenir" name="emergency_contact_name" defaultValue={patient?.emergency_contact_name} error={errors.emergency_contact_name} optional />
          <TextField label="Téléphone de la personne à prévenir" name="emergency_contact_phone" type="tel" defaultValue={patient?.emergency_contact_phone} error={errors.emergency_contact_phone} optional />
        </FormGrid>
        <FormError message={action.error} />
        <FormActions>
          <Button onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" loading={action.busy}>
            {patient ? "Enregistrer" : "Créer le dossier"}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}
