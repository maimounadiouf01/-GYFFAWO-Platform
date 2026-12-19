/** Historique des versions (`GET …/history/`) et annulation tracée (`POST …/void/`). */
import { useState } from "react";
import { useAction, useQuery } from "../../api/hooks";
import type { Revision } from "../../api/types";
import { Button, ConfirmDialog, EmptyState, ErrorState, IconButton, Modal, Skeleton } from "../../components/ui";
import { formatDateTime } from "../../lib/format";

const HIDDEN_FIELDS = new Set(["id", "patient", "version", "created_at", "updated_at", "recorded_by", "recorded_by_id", "extra"]);

function display(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Oui" : "Non";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export function HistoryButton({ load, title }: { load: () => Promise<Revision[]>; title: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton icon="history" label="Historique des modifications" onClick={() => setOpen(true)} />
      {open && <HistoryModal load={load} title={title} onClose={() => setOpen(false)} />}
    </>
  );
}

function HistoryModal({ load, title, onClose }: { load: () => Promise<Revision[]>; title: string; onClose: () => void }) {
  const history = useQuery(load, []);
  return (
    <Modal open onClose={onClose} title={`Historique · ${title}`} description="État de la fiche avant chaque modification." size="lg">
      {history.error ? (
        <ErrorState error={history.error} onRetry={history.reload} />
      ) : !history.data ? (
        <Skeleton />
      ) : history.data.length === 0 ? (
        <EmptyState compact icon="history" title="Aucune modification" description="La fiche n'a pas été modifiée depuis sa création." />
      ) : (
        <ol className="ui-timeline">
          {history.data.map((revision) => (
            <li key={revision.id}>
              <p className="text-[13px] font-semibold">
                Version {revision.version} · {revision.change} · {formatDateTime(revision.changed_at)}
              </p>
              <dl className="mt-2 grid gap-x-4 gap-y-1 text-[13px] sm:grid-cols-2">
                {Object.entries(revision.snapshot)
                  .filter(([key]) => !HIDDEN_FIELDS.has(key))
                  .map(([key, value]) => (
                    <div key={key} className="flex gap-2">
                      <dt className="shrink-0 text-ink-muted">{key}</dt>
                      <dd className="min-w-0 break-words">{display(value)}</dd>
                    </div>
                  ))}
              </dl>
            </li>
          ))}
        </ol>
      )}
    </Modal>
  );
}

/** Bouton « Annuler (saisie erronée) » : exige un motif d'au moins 5 caractères. */
export function VoidButton({
  onVoid,
  invalidates,
  what,
}: {
  onVoid: (reason: string) => Promise<unknown>;
  invalidates: string[];
  what: string;
}) {
  const [open, setOpen] = useState(false);
  const action = useAction(onVoid, { invalidates, onSuccess: () => setOpen(false) });
  return (
    <>
      <Button size="sm" variant="ghost" icon="ban" onClick={() => setOpen(true)}>
        Annuler
      </Button>
      <ConfirmDialog
        open={open}
        title={`Annuler ${what}`}
        message="La saisie reste conservée et tracée, marquée « saisie erronée ». Elle n'est jamais supprimée."
        confirmLabel="Marquer comme erronée"
        tone="danger"
        reasonLabel="Motif de l'annulation"
        reasonMinLength={5}
        busy={action.busy}
        error={action.error}
        onConfirm={(reason) => void action.run(reason)}
        onClose={() => {
          action.reset();
          setOpen(false);
        }}
      />
    </>
  );
}
