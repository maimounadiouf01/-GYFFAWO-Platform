/** Formulaire de téléversement (multipart) : titre, catégorie, fichier contrôlé (types et 10 Mo). */
import { useState, type FormEvent, type ReactNode } from "react";
import { Button, FormActions, FormError, FormGrid, Modal, SelectField, TextField } from "../../components/ui";
import { formatSize } from "../../lib/format";
import { DOCUMENT_CATEGORY_LABELS, optionsOf } from "../../lib/labels";

export const ACCEPTED_FILES = "application/pdf,image/png,image/jpeg,audio/webm,audio/ogg,audio/mpeg,audio/mp4,.m4a";
export const MAX_BYTES = 10 * 1024 * 1024;

export function UploadModal({
  title,
  onClose,
  onSubmit,
  busy,
  error,
  fieldErrors,
  children,
}: {
  title: string;
  onClose: () => void;
  onSubmit: (form: FormData) => void;
  busy: boolean;
  error: string;
  fieldErrors: Record<string, string[]>;
  children?: ReactNode;
}) {
  const [localError, setLocalError] = useState("");
  const [file, setFile] = useState<File | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!file) return setLocalError("Choisissez un fichier.");
    if (file.size > MAX_BYTES) return setLocalError(`Fichier trop volumineux (${formatSize(file.size)}, maximum 10 Mo).`);
    setLocalError("");
    onSubmit(form);
  }

  return (
    <Modal open onClose={onClose} title={title} description="PDF, image (PNG, JPEG) ou audio · 10 Mo maximum. Le type réel du fichier est vérifié par le serveur.">
      <form onSubmit={submit} noValidate className="space-y-5">
        <FormGrid>
          <TextField label="Titre" name="title" required maxLength={200} error={fieldErrors.title} className="sm:col-span-2" />
          <SelectField label="Catégorie" name="category" required options={optionsOf(DOCUMENT_CATEGORY_LABELS)} defaultValue="exam_result" error={fieldErrors.category} />
          <TextField
            label="Fichier"
            name="file"
            type="file"
            required
            accept={ACCEPTED_FILES}
            error={fieldErrors.file}
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </FormGrid>
        {children}
        <FormError message={localError || error} />
        <FormActions>
          <Button onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" icon="upload" loading={busy}>
            Téléverser
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}
