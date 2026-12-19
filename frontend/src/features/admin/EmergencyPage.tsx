/**
 * Accès d'urgence (« bris de glace ») du super-administrateur.
 * Correctif d'audit : l'ancienne page cherchait la patiente dans `/patients/`, liste vide
 * pour un super-admin sans accès actif : aucun premier accès n'était possible. L'accès
 * s'ouvre désormais avec l'identifiant (UUID) du dossier, communiqué par l'équipe soignante.
 */
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api/endpoints";
import { useAction, useQuery } from "../../api/hooks";
import { Badge, Button, Card, CardHeader, Checkbox, ConfirmDialog, EmptyState, ErrorState, FormActions, FormError, FormGrid, Notice, PageHeader, Pagination, Skeleton, TextArea, TextField, useToast } from "../../components/ui";
import { formatDateTime, formatTime } from "../../lib/format";
import { isUuid } from "../../lib/id";

const MIN_JUSTIFICATION = 30;
const MAX_MINUTES = 60;

export function EmergencyPage() {
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [patientId, setPatientId] = useState("");
  const [justification, setJustification] = useState("");
  const [minutes, setMinutes] = useState(30);
  const [acknowledged, setAcknowledged] = useState(false);
  const [revoking, setRevoking] = useState<string | null>(null);
  const grants = useQuery(() => api.emergency.list(page), [page], { tags: ["emergency"] });

  const open = useAction(() => api.emergency.open({ patient_id: patientId.trim(), justification: justification.trim(), duration_minutes: minutes }), {
    invalidates: ["emergency", "patients"],
    onSuccess: (grant) => {
      toast(`Accès ouvert jusqu'à ${formatTime(grant.expires_at)}.`, "success");
      setPatientId("");
      setJustification("");
      setAcknowledged(false);
    },
  });
  const revoke = useAction((id: string) => api.emergency.revoke(id), {
    invalidates: ["emergency", "patients"],
    onSuccess: () => {
      setRevoking(null);
      toast("Accès révoqué.", "success");
    },
  });

  const validUuid = isUuid(patientId);
  const canSubmit = validUuid && justification.trim().length >= MIN_JUSTIFICATION && minutes >= 1 && minutes <= MAX_MINUTES && acknowledged;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (canSubmit) void open.run();
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Accès d'urgence" description="Ouverture exceptionnelle, temporaire et tracée d'un dossier médical, en lecture seule." />
      <Notice tone="warning" icon="shieldAlert" title="Usage exceptionnel">
        L'accès est limité à {MAX_MINUTES} minutes, nominatif et consigné au journal d'audit avec sa justification. Chaque lecture du dossier est également tracée.
      </Notice>
      <div className="grid gap-5 xl:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader title="Ouvrir un accès" icon="key" />
          <form onSubmit={submit} noValidate className="space-y-5">
            <FormGrid cols={1}>
              <TextField
                label="Identifiant du dossier (UUID)"
                value={patientId}
                onChange={(event) => setPatientId(event.target.value)}
                placeholder="xxxxxxxx-xxxx-4xxx-xxxx-xxxxxxxxxxxx"
                required
                spellCheck={false}
                autoComplete="off"
                hint="Communiqué par la structure de la patiente."
                error={patientId && !validUuid ? "Identifiant invalide." : open.fieldErrors.patient_id}
              />
              <TextArea
                label="Justification"
                value={justification}
                onChange={(event) => setJustification(event.target.value)}
                rows={4}
                required
                hint={`${justification.trim().length} / ${MIN_JUSTIFICATION} caractères minimum.`}
                error={open.fieldErrors.justification}
              />
              <TextField
                label="Durée (minutes)"
                type="number"
                min={1}
                max={MAX_MINUTES}
                value={minutes}
                onChange={(event) => setMinutes(Number(event.target.value))}
                required
                error={open.fieldErrors.duration_minutes}
              />
              <Checkbox checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} label="Je confirme que cet accès est nécessaire et j'ai conscience qu'il est tracé et contrôlé." />
            </FormGrid>
            <FormError message={open.error} />
            <FormActions>
              <Button type="submit" variant="danger" icon="key" disabled={!canSubmit} loading={open.busy}>
                Ouvrir l'accès
              </Button>
            </FormActions>
          </form>
        </Card>
        <Card>
          <CardHeader title="Mes accès" icon="history" />
          {grants.error ? (
            <ErrorState error={grants.error} onRetry={grants.reload} />
          ) : !grants.data ? (
            <Skeleton />
          ) : grants.data.results.length === 0 ? (
            <EmptyState compact icon="shield" title="Aucun accès d'urgence" />
          ) : (
            <>
              <ul className="ui-list">
                {grants.data.results.map((grant) => (
                  <li key={grant.id}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-[12.5px]">{grant.patient_id}</p>
                        <p className="text-[13.5px]">{grant.justification}</p>
                        <p className="text-[12.5px] text-ink-muted">
                          Ouvert le {formatDateTime(grant.created_at)} · {grant.revoked_at ? `révoqué le ${formatDateTime(grant.revoked_at)}` : `expire le ${formatDateTime(grant.expires_at)}`}
                        </p>
                      </div>
                      {grant.is_active ? <Badge tone="danger">Actif</Badge> : <Badge tone="muted">Terminé</Badge>}
                    </div>
                    {grant.is_active && (
                      <div className="mt-2 flex gap-2">
                        <Link to={`/patientes/${grant.patient_id}`} className="ui-btn ui-btn-primary ui-btn-sm">
                          Consulter le dossier
                        </Link>
                        <Button size="sm" variant="ghost" onClick={() => setRevoking(grant.id)}>
                          Révoquer
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              <Pagination page={page} count={grants.data.count} pageSize={25} hasNext={Boolean(grants.data.next)} hasPrevious={Boolean(grants.data.previous)} onChange={setPage} />
            </>
          )}
        </Card>
      </div>
      <ConfirmDialog
        open={revoking !== null}
        title="Révoquer l'accès"
        message="Le dossier ne sera plus accessible immédiatement."
        confirmLabel="Révoquer"
        tone="danger"
        busy={revoke.busy}
        error={revoke.error}
        onConfirm={() => revoking && void revoke.run(revoking)}
        onClose={() => setRevoking(null)}
      />
    </div>
  );
}
