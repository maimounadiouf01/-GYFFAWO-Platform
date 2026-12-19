/** Indicateur de connexion et gestion du coffre local (barre supérieure). */
import { useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../components/Icon";
import { Button, FormError, Modal, Notice, TextField } from "../components/ui";
import { formatRelative } from "../lib/format";
import { useOffline } from "../offline/OfflineContext";
import { MAX_PIN_FAILURES } from "../offline/vault";

export function ConnectionBanner() {
  const { online, supported, vaultStatus, pendingCount } = useOffline();
  if (online) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-warning-50 px-4 py-2.5 text-[13.5px] text-warning-600 sm:px-6" role="status">
      <Icon name="wifiOff" size={17} />
      <strong>Connexion indisponible.</strong>
      <span>
        {supported
          ? vaultStatus === "unlocked"
            ? "Les nouvelles saisies du dossier sont enregistrées chiffrées sur l'appareil et seront envoyées au retour du réseau."
            : "Déverrouillez le coffre hors ligne pour consulter les dossiers déjà ouverts et enregistrer des saisies."
          : "Les informations affichées peuvent ne pas être à jour. Réessayez dès le retour du réseau."}
      </span>
      {pendingCount > 0 && <span className="font-semibold">{pendingCount} saisie(s) en attente d'envoi.</span>}
    </div>
  );
}

export function OfflineControl() {
  const offline = useOffline();
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (!offline.supported) {
    return (
      <span
        className={`hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold sm:inline-flex ${offline.online ? "bg-success-50 text-success-600" : "bg-warning-50 text-warning-600"}`}
      >
        <Icon name={offline.online ? "wifi" : "wifiOff"} size={14} />
        {offline.online ? "En ligne" : "Hors ligne"}
      </span>
    );
  }

  const status = offline.vaultStatus;
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await action();
      setPin("");
      setConfirm("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Opération impossible.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-semibold transition ${
          offline.online ? "border-success-600/20 bg-success-50 text-success-600" : "border-warning-600/25 bg-warning-50 text-warning-600"
        }`}
        aria-label="Connexion et coffre hors ligne"
      >
        <Icon name={offline.online ? "wifi" : "wifiOff"} size={14} />
        <span className="hidden sm:inline">{offline.online ? "En ligne" : "Hors ligne"}</span>
        <Icon name={status === "unlocked" ? "unlock" : "lock"} size={13} />
        {offline.pendingCount > 0 && (
          <span className="rounded-full bg-warning-600 px-1.5 text-[10.5px] text-white">{offline.pendingCount}</span>
        )}
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Fonctionnement hors ligne"
        description="Coffre chiffré propre à cet appareil et à votre compte."
        size="sm"
      >
        <div className="space-y-4 text-[14px]">
          <Notice tone={offline.online ? "success" : "warning"} icon={offline.online ? "wifi" : "wifiOff"}>
            {offline.online ? "Connexion au serveur établie." : "Le serveur est injoignable."}
            {offline.lastReport && (
              <span className="block text-[12.5px]">
                Dernier envoi {formatRelative(offline.lastReport.at)} : {offline.lastReport.applied} enregistrée(s)
                {offline.lastReport.needsAttention ? `, ${offline.lastReport.needsAttention} à vérifier` : ""}.
              </span>
            )}
          </Notice>

          {status === "unavailable" && <Notice tone="danger">Le stockage local est indisponible sur ce navigateur.</Notice>}

          {status === "other_account" && (
            <div className="space-y-3">
              <Notice tone="warning" title="Coffre d'un autre compte">
                Cet appareil contient le coffre d'un autre compte ou d'une autre structure. Il doit être effacé avant d'en créer un
                nouveau. Les saisies non envoyées de ce coffre seront perdues.
              </Notice>
              <Button variant="danger" loading={busy} onClick={() => run(offline.wipe)}>
                Effacer le coffre de cet appareil
              </Button>
            </div>
          )}

          {(status === "none" || status === "locked") && (
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (status === "none") {
                  if (pin !== confirm) {
                    setError("Les deux codes PIN ne correspondent pas.");
                    return;
                  }
                  void run(() => offline.createVault(pin));
                } else void run(() => offline.unlock(pin));
              }}
            >
              <p className="text-ink-soft">
                {status === "none"
                  ? "Créez un code PIN local pour pouvoir saisir des données et consulter les dossiers déjà ouverts lorsque le réseau est coupé."
                  : "Saisissez votre code PIN local pour déverrouiller le coffre."}
              </p>
              <TextField
                label="Code PIN (6 à 12 chiffres)"
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={12}
                value={pin}
                onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
                required
              />
              {status === "none" && (
                <TextField
                  label="Confirmer le code PIN"
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={12}
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value.replace(/\D/g, ""))}
                  required
                />
              )}
              <FormError message={error} />
              <Button type="submit" variant="primary" loading={busy} disabled={pin.length < 6} className="w-full">
                {status === "none" ? "Créer le coffre" : "Déverrouiller"}
              </Button>
              <p className="text-[12.5px] text-ink-muted">
                Le PIN ne remplace pas votre mot de passe et n'est jamais envoyé au serveur. Après {MAX_PIN_FAILURES} erreurs, le
                coffre est effacé. Verrouillage automatique après 5 minutes d'inactivité.
              </p>
            </form>
          )}

          {status === "unlocked" && (
            <div className="space-y-3">
              <Notice tone="success" icon="unlock">
                Coffre déverrouillé. {offline.pendingCount} saisie(s) en attente d'envoi.
              </Notice>
              <div className="flex flex-wrap gap-2">
                <Button icon="refresh" loading={offline.syncing} disabled={!offline.online || offline.pendingCount === 0} onClick={() => void offline.sync()}>
                  Envoyer maintenant
                </Button>
                <Button icon="lock" variant="ghost" onClick={offline.lock}>
                  Verrouiller
                </Button>
              </div>
              <Link to="/hors-ligne" className="inline-flex items-center gap-1 text-[13.5px] font-semibold text-brand-700" onClick={() => setOpen(false)}>
                Voir les saisies hors ligne <Icon name="arrowRight" size={14} />
              </Link>
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
