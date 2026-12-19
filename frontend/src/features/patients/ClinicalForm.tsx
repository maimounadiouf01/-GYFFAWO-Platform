/**
 * Formulaire déclaratif des entrées du dossier (création / modification).
 *
 * - Création : `id` UUID client ; pour les entités synchronisables, passage par
 *   `saveClinical` (file chiffrée si la connexion tombe).
 * - Modification : seuls les champs modifiés sont envoyés, avec la `version` lue
 *   (verrouillage optimiste ; un 409 affiche le message de conflit du serveur).
 */
import { useState, type FormEvent, type ReactNode } from "react";
import { invalidate, useAction } from "../../api/hooks";
import type { SyncEntity } from "../../api/types";
import { Button, Checkbox, FormActions, FormError, FormGrid, Modal, Notice, SelectField, TextArea, TextField, useToast } from "../../components/ui";
import { fromDateTimeLocal, numberOrNull, textOf, toDateTimeLocal } from "../../lib/format";
import { newId } from "../../lib/id";
import { useOffline } from "../../offline/OfflineContext";

export type FieldSpec =
  | { name: string; label: string; type: "text" | "textarea"; required?: boolean; hint?: string; full?: boolean; rows?: number }
  | { name: string; label: string; type: "date" | "datetime"; required?: boolean; hint?: string; max?: string }
  | { name: string; label: string; type: "number"; required?: boolean; hint?: string; step?: string; min?: number; max?: number }
  | {
      name: string;
      label: string;
      type: "select";
      options: [string, string][];
      required?: boolean;
      hint?: string;
      /** Valeur vide envoyée comme `null` (clé étrangère facultative). */
      nullable?: boolean;
      placeholder?: string;
    }
  | { name: string; label: string; type: "checkbox"; hint?: string };

type Values = Record<string, unknown>;

function readValues(form: HTMLFormElement, fields: FieldSpec[]): Values {
  const data = new FormData(form);
  const values: Values = {};
  for (const field of fields) {
    const raw = data.get(field.name);
    switch (field.type) {
      case "checkbox":
        values[field.name] = raw === "on";
        break;
      case "number":
        values[field.name] = numberOrNull(raw);
        break;
      case "date":
        values[field.name] = textOf(raw) || null;
        break;
      case "datetime":
        values[field.name] = fromDateTimeLocal(textOf(raw));
        break;
      case "select":
        values[field.name] = textOf(raw) || (field.nullable ? null : "");
        break;
      default:
        values[field.name] = textOf(raw);
    }
  }
  return values;
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if ((a === null || a === "") && (b === null || b === "" || b === undefined)) return true;
  if (typeof a === "number" && (typeof b === "string" || typeof b === "number")) return Number(b) === a;
  if (typeof a === "string" && typeof b === "string" && a.includes("T") && b.includes("T")) {
    return new Date(a).getTime() === new Date(b).getTime();
  }
  return false;
}

function initial(field: FieldSpec, item: Values | undefined, defaults: Values | undefined) {
  const value = item?.[field.name] ?? defaults?.[field.name];
  if (field.type === "datetime") return toDateTimeLocal((value as string) ?? new Date());
  if (field.type === "checkbox") return Boolean(value);
  return value === null || value === undefined ? "" : String(value);
}

export function ClinicalFormModal<T extends { id: string; version: number }>({
  title,
  description,
  fields,
  item,
  defaults,
  patientId,
  entity,
  label,
  create,
  update,
  tags,
  onClose,
  extra,
}: {
  title: string;
  description?: ReactNode;
  fields: FieldSpec[];
  item?: T;
  defaults?: Values;
  patientId: string;
  /** Entité du protocole de synchronisation (création hors ligne possible) ; absente = en ligne uniquement. */
  entity?: SyncEntity;
  label: string;
  create: (body: Values & { id: string; patient: string }) => Promise<unknown>;
  update: (item: T, changes: Values) => Promise<unknown>;
  tags: string[];
  onClose: () => void;
  extra?: ReactNode;
}) {
  const toast = useToast();
  const { saveClinical, online } = useOffline();
  const [id] = useState(newId);

  const action = useAction(async (values: Values) => {
    if (item) {
      const changes = Object.fromEntries(
        Object.entries(values).filter(([key, value]) => !same(value, (item as unknown as Values)[key])),
      );
      if (Object.keys(changes).length === 0) return "unchanged" as const;
      await update(item, changes);
      return "saved" as const;
    }
    const body = { ...values, id, patient: patientId };
    if (!entity) {
      await create(body);
      return "saved" as const;
    }
    const result = await saveClinical(entity, label, body, () => create(body));
    return result.queued ? ("queued" as const) : ("saved" as const);
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const outcome = await action.run(readValues(event.currentTarget, fields));
    if (!outcome) return;
    if (outcome === "saved") {
      invalidate(...tags, `record:${patientId}`);
      toast(item ? "Modification enregistrée." : "Enregistré dans le dossier.", "success");
    }
    if (outcome === "queued") toast("Saisie chiffrée sur l'appareil : envoi automatique au retour de la connexion.", "info");
    onClose();
  }

  const errors = action.fieldErrors;
  const toError = (name: string) => errors[name];

  return (
    <Modal open onClose={onClose} title={title} description={description} size="lg">
      <form onSubmit={submit} noValidate className="space-y-5">
        {!item && !online && entity && (
          <Notice tone="warning" icon="wifiOff">
            Hors connexion : la saisie sera chiffrée sur l'appareil (coffre déverrouillé requis), puis synchronisée.
          </Notice>
        )}
        {!online && (item || !entity) && (
          <Notice tone="danger" icon="wifiOff">
            Cette action nécessite une connexion au serveur.
          </Notice>
        )}
        <FormGrid>
          {fields.map((field) => {
            const value = initial(field, item as unknown as Values, defaults);
            const common = { name: field.name, label: field.label, hint: field.hint, error: toError(field.name) };
            switch (field.type) {
              case "textarea":
                return (
                  <TextArea key={field.name} {...common} required={field.required} optional={!field.required} rows={field.rows ?? 3} defaultValue={value as string} className="sm:col-span-2" />
                );
              case "text":
                return (
                  <TextField key={field.name} {...common} required={field.required} optional={!field.required} defaultValue={value as string} className={field.full ? "sm:col-span-2" : undefined} />
                );
              case "date":
                return <TextField key={field.name} {...common} type="date" required={field.required} optional={!field.required} max={field.max} defaultValue={value as string} />;
              case "datetime":
                return <TextField key={field.name} {...common} type="datetime-local" required={field.required} optional={!field.required} defaultValue={value as string} />;
              case "number":
                return (
                  <TextField key={field.name} {...common} type="number" inputMode="decimal" step={field.step ?? "1"} min={field.min} max={field.max} required={field.required} optional={!field.required} defaultValue={value as string} />
                );
              case "select":
                return (
                  <SelectField
                    key={field.name}
                    {...common}
                    options={field.options}
                    required={field.required}
                    optional={!field.required}
                    placeholder={field.required && value ? undefined : (field.placeholder ?? "—")}
                    defaultValue={value as string}
                  />
                );
              case "checkbox":
                return (
                  <div key={field.name} className="sm:col-span-2">
                    <Checkbox name={field.name} label={field.label} description={field.hint} defaultChecked={value as boolean} />
                  </div>
                );
            }
          })}
        </FormGrid>
        {extra}
        <FormError message={action.error} />
        <FormActions>
          <Button onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" loading={action.busy}>
            {item ? "Enregistrer" : "Ajouter"}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}
