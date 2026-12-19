/** Hors ligne : état du coffre chiffré et file des saisies en attente de synchronisation. */
import { Badge, Button, Card, CardHeader, EmptyState, Notice, PageHeader } from "../../components/ui";
import { formatDateTime, formatRelative } from "../../lib/format";
import { useOffline } from "../../offline/OfflineContext";

const STATE_LABEL = {
  pending: { label: "En attente d'envoi", tone: "info" as const },
  conflict: { label: "Conflit", tone: "warning" as const },
  rejected: { label: "Refusée par le serveur", tone: "danger" as const },
};

export function OfflinePage() {
  const offline = useOffline();
  const unlocked = offline.vaultStatus === "unlocked";

  return (
    <div className="space-y-5">
      <PageHeader
        title="Travail hors ligne"
        description="Saisies enregistrées sur cet appareil pendant une coupure de connexion, chiffrées et envoyées au serveur dès son retour."
        actions={
          unlocked && (
            <Button variant="primary" icon="refresh" loading={offline.syncing} disabled={!offline.online || offline.pendingCount === 0} onClick={() => void offline.sync()}>
              Synchroniser maintenant
            </Button>
          )
        }
      />
      <Card>
        <CardHeader title="Ce qui fonctionne hors ligne" icon="shield" />
        <ul className="list-disc space-y-1 pl-5 text-[14px]">
          <li>Création de patientes et de saisies cliniques (consultation, constantes, examens, prescriptions, consignes, profil, antécédents, grossesse, alertes, orientations).</li>
          <li>Consultation des listes et dossiers déjà ouverts sur l'appareil pendant que le coffre était déverrouillé (copie chiffrée).</li>
          <li>Non disponible hors ligne : modifications de fiches existantes, validation, documents, téléexpertise, rendez-vous, administration.</li>
        </ul>
        <p className="mt-3 text-[13px] text-ink-muted">
          Chiffrement AES-GCM avec une clé dérivée de votre code PIN (PBKDF2, 310 000 itérations) ; la clé n'est jamais enregistrée. Verrouillage automatique après 5 min
          d'inactivité ; effacement après 5 codes erronés ; effacement à la déconnexion si rien n'attend l'envoi.
        </p>
      </Card>

      {!unlocked ? (
        <Notice tone="info" icon="lock" title={offline.vaultStatus === "none" ? "Coffre non configuré" : "Coffre verrouillé"}>
          {offline.vaultStatus === "none"
            ? "Créez le coffre depuis le bouton « Hors ligne » en haut de l'écran pour pouvoir saisir sans connexion."
            : `Déverrouillez le coffre depuis le bouton en haut de l'écran pour voir les ${offline.pendingCount} saisie(s) en attente.`}
        </Notice>
      ) : (
        <Card>
          <CardHeader
            title="File de synchronisation"
            subtitle={offline.lastReport ? `Dernier envoi ${formatRelative(offline.lastReport.at)} : ${offline.lastReport.applied} envoyée(s), ${offline.lastReport.needsAttention} à vérifier.` : undefined}
            icon="refresh"
          />
          {offline.entries.length === 0 ? (
            <EmptyState compact icon="check" title="Aucune saisie en attente" />
          ) : (
            <ul className="ui-list">
              {offline.entries.map((entry) => (
                <li key={entry.op.op_id} className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {entry.label} <Badge tone={STATE_LABEL[entry.state].tone}>{STATE_LABEL[entry.state].label}</Badge>
                    </p>
                    <p className="text-[12.5px] text-ink-muted">
                      Saisie le {formatDateTime(entry.createdAt)} · {entry.attempts} tentative(s)
                    </p>
                    {entry.message && <p className="text-[13px] text-danger-600">{entry.message}</p>}
                  </div>
                  <div className="flex gap-1">
                    {entry.state !== "pending" && (
                      <Button size="sm" variant="subtle" icon="refresh" disabled={!offline.online} onClick={() => void offline.retry(entry)}>
                        Réessayer
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      icon="trash"
                      onClick={() => {
                        if (window.confirm("Abandonner définitivement cette saisie ? Elle ne sera pas envoyée au serveur.")) void offline.discard(entry);
                      }}
                    >
                      Abandonner
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
