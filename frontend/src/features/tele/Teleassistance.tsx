/**
 * Téléassistance : séance vidéo en direct entre le soignant demandeur et le spécialiste en
 * charge, via JaaS (Jitsi as a Service, 8x8).
 *
 * - Le spécialiste en charge planifie, replanifie ou annule la séance (`/session/`).
 * - Chaque participant obtient un jeton d'entrée de courte durée (`/session/join/`) : il est
 *   gardé en mémoire le temps de la séance, jamais stocké sur l'appareil.
 * - La séance n'est ni enregistrée ni diffusée (désactivé dans le jeton par le serveur).
 * - Si la vidéo n'est pas configurée sur le serveur, l'interface le dit : aucun lien simulé.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../../api/endpoints";
import { useAction, useQuery } from "../../api/hooks";
import type { SessionJoin, TeleRequest } from "../../api/types";
import { Icon } from "../../components/Icon";
import { Badge, Button, Card, CardHeader, ConfirmDialog, FormActions, FormError, Modal, Notice, Skeleton, TextField, useToast } from "../../components/ui";
import { formatDateLong, formatTime, fromDateTimeLocal, toDateTimeLocal } from "../../lib/format";
import { useOffline } from "../../offline/OfflineContext";

const ACTIVE = ["accepted", "info_requested", "answered"];
const JAAS_ORIGIN = "https://8x8.vc/";

interface JitsiApi {
  addListener: (event: string, handler: () => void) => void;
  dispose: () => void;
}
type JitsiConstructor = new (domain: string, options: Record<string, unknown>) => JitsiApi;
declare global {
  interface Window {
    JitsiMeetExternalAPI?: JitsiConstructor;
  }
}

const scripts = new Map<string, Promise<JitsiConstructor>>();

/** Charge une seule fois le script de l'API JaaS, uniquement depuis le domaine 8x8. */
function loadJitsi(src: string): Promise<JitsiConstructor> {
  if (!src.startsWith(JAAS_ORIGIN)) return Promise.reject(new Error("Origine du service vidéo non autorisée."));
  const cached = scripts.get(src);
  if (cached) return cached;
  const promise = new Promise<JitsiConstructor>((resolve, reject) => {
    if (window.JitsiMeetExternalAPI) return resolve(window.JitsiMeetExternalAPI);
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => (window.JitsiMeetExternalAPI ? resolve(window.JitsiMeetExternalAPI) : reject(new Error("Service vidéo indisponible.")));
    script.onerror = () => {
      scripts.delete(src);
      script.remove();
      reject(new Error("Le service vidéo est injoignable. Vérifiez la connexion puis réessayez."));
    };
    document.head.appendChild(script);
  });
  scripts.set(src, promise);
  return promise;
}

/** Salle vidéo plein écran. Le jeton reste en mémoire et disparaît à la fermeture. */
function VideoRoom({ session, title, onClose }: { session: SessionJoin; title: string; onClose: () => void }) {
  const container = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let api: JitsiApi | null = null;
    let cancelled = false;
    setError(null);
    loadJitsi(session.script_url)
      .then((Jitsi) => {
        if (cancelled || !container.current) return;
        api = new Jitsi(session.domain, {
          roomName: session.room_name,
          jwt: session.jwt,
          parentNode: container.current,
          width: "100%",
          height: "100%",
          lang: "fr",
          // Nom professionnel pré-rempli (également porté par le jeton signé).
          userInfo: { displayName: session.display_name },
          configOverwrite: {
            prejoinPageEnabled: true,
            prejoinConfig: { enabled: true },
            disableDeepLinking: true,
            fileRecordingsEnabled: false,
            liveStreamingEnabled: false,
            transcribingEnabled: false,
            disableInviteFunctions: true,
            // Titre affiché à la place du nom technique de la salle (réglage local, non transmis).
            localSubject: "Téléassistance GYFFAWO",
          },
          interfaceConfigOverwrite: { SHOW_PROMOTIONAL_CLOSE_PAGE: false },
        });
        api.addListener("readyToClose", () => closeRef.current());
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : "Service vidéo indisponible.");
      });
    return () => {
      cancelled = true;
      api?.dispose();
    };
  }, [session, attempt]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  return (
    <div role="dialog" aria-modal="true" aria-label={`Séance de téléassistance : ${title}`} className="fixed inset-0 z-[70] flex flex-col bg-[#22162e] text-white">
      <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <span className="flex min-w-0 items-center gap-2">
          <Icon name="video" size={18} />
          <span className="truncate text-base font-semibold">Téléassistance · {title}</span>
          <span className="hidden text-sm text-white/70 sm:inline">· Séance non enregistrée</span>
        </span>
        <Button size="sm" variant="danger" icon="x" onClick={onClose}>
          Quitter la séance
        </Button>
      </div>
      <div className="relative min-h-0 flex-1">
        {error ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
            <Icon name="wifiOff" size={28} />
            <p className="max-w-md text-base">{error}</p>
            <Button variant="primary" icon="refresh" onClick={() => setAttempt((value) => value + 1)}>
              Réessayer
            </Button>
          </div>
        ) : (
          <>
            {/* Visible tant que le service vidéo n'a pas affiché sa page. */}
            <p className="absolute inset-0 flex items-center justify-center gap-2 text-base text-white/80" aria-live="polite">
              <Icon name="video" size={18} />
              Connexion au service vidéo…
            </p>
            <div ref={container} className="relative h-full w-full" />
          </>
        )}
      </div>
    </div>
  );
}

function ScheduleModal({ request, onClose }: { request: TeleRequest; onClose: () => void }) {
  const toast = useToast();
  const [value, setValue] = useState(() => toDateTimeLocal(request.session_scheduled_at ?? new Date(Date.now() + 30 * 60_000)));
  const action = useAction((scheduledAt: string) => api.tele.scheduleSession(request.id, scheduledAt), {
    invalidates: ["tele", `tele:${request.id}`],
    onSuccess: () => {
      toast(request.session_scheduled_at ? "Séance replanifiée : le demandeur est prévenu." : "Séance planifiée : le demandeur est prévenu.", "success");
      onClose();
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const iso = fromDateTimeLocal(value);
    if (iso) void action.run(iso);
  }
  return (
    <Modal open onClose={onClose} title={request.session_scheduled_at ? "Replanifier la séance" : "Planifier la séance"} description="Séance vidéo avec le soignant demandeur, la patiente étant présente au centre de santé.">
      <form onSubmit={submit} noValidate className="space-y-5">
        <TextField
          label="Date et heure"
          type="datetime-local"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          min={toDateTimeLocal(new Date())}
          required
          error={action.fieldErrors.scheduled_at}
        />
        <FormError message={action.error} />
        <FormActions>
          <Button onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" icon="calendarCheck" loading={action.busy} disabled={!value}>
            {request.session_scheduled_at ? "Replanifier" : "Planifier"}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

/** Carte « Téléassistance » du détail d'une demande. */
export function TeleassistanceCard({ request, isAssigned, isRequester, title }: { request: TeleRequest; isAssigned: boolean; isRequester: boolean; title: string }) {
  const toast = useToast();
  const { online } = useOffline();
  const video = useQuery(() => api.tele.videoStatus(), [], { tags: ["video-status"] });
  const [now, setNow] = useState(() => Date.now());
  const [modal, setModal] = useState<"schedule" | "cancel" | null>(null);
  const [session, setSession] = useState<SessionJoin | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const join = useAction(() => api.tele.joinSession(request.id), { onSuccess: (data) => setSession(data) });
  const cancel = useAction(() => api.tele.cancelSession(request.id), {
    invalidates: ["tele", `tele:${request.id}`],
    onSuccess: () => {
      setModal(null);
      toast("Séance annulée : le demandeur est prévenu.", "success");
    },
  });

  const active = ACTIVE.includes(request.status);
  const participant = isAssigned || isRequester;
  if (request.mode !== "teleassistance" && !(isAssigned && active)) return null;

  const scheduled = request.session_scheduled_at ? new Date(request.session_scheduled_at) : null;
  const early = video.data?.join_early_minutes ?? 30;
  const opensAt = scheduled ? new Date(scheduled.getTime() - early * 60_000) : null;
  const open = Boolean(opensAt && now >= opensAt.getTime());
  const enabled = video.data?.enabled ?? false;

  return (
    <Card>
      <CardHeader
        title="Téléassistance"
        subtitle="Séance vidéo en direct avec le spécialiste"
        icon="video"
        actions={request.mode === "teleassistance" && scheduled && active ? <Badge tone={open ? "success" : "info"}>{open ? "Salle ouverte" : "Planifiée"}</Badge> : undefined}
      />
      {video.error ? (
        <Notice tone="warning">Disponibilité de la vidéo inconnue pour le moment.</Notice>
      ) : !video.data ? (
        <Skeleton lines={2} />
      ) : !enabled ? (
        <Notice tone="warning" icon="video">
          La vidéo n'est pas configurée sur ce serveur : la séance ne peut pas être lancée depuis la plateforme. Signalez-le à l'administrateur de la plateforme ; les échanges écrits restent disponibles.
        </Notice>
      ) : !active ? (
        <p className="text-base text-ink-muted">
          {["closed", "cancelled"].includes(request.status) ? "Demande terminée : plus aucune séance n'est possible." : "La séance pourra être planifiée par le spécialiste après la prise en charge."}
        </p>
      ) : (
        <div className="space-y-4">
          {scheduled ? (
            <div className="rounded-[var(--radius-card)] bg-brand-50 p-4">
              <p className="text-md font-semibold text-brand-900">
                {formatDateLong(scheduled)} à {formatTime(scheduled)}
              </p>
              <p className="text-sm text-brand-800/80">{open ? "La salle est ouverte." : `La salle ouvre à ${formatTime(opensAt)} (${early} min avant).`}</p>
            </div>
          ) : (
            <p className="text-base text-ink-muted">{isAssigned ? "Aucune séance planifiée. Planifiez-la pour prévenir le soignant demandeur." : "Le spécialiste n'a pas encore planifié la séance."}</p>
          )}
          <div className="flex flex-col gap-2">
            {participant && scheduled && (
              <Button variant="primary" icon="video" loading={join.busy} disabled={!open || !online} onClick={() => void join.run()}>
                Rejoindre la séance
              </Button>
            )}
            {isAssigned && (
              <Button icon="calendarCheck" onClick={() => setModal("schedule")}>
                {scheduled ? "Replanifier" : "Planifier la séance"}
              </Button>
            )}
            {isAssigned && scheduled && (
              <Button variant="ghost" icon="x" onClick={() => setModal("cancel")}>
                Annuler la séance
              </Button>
            )}
          </div>
          {!online && scheduled && <Notice tone="warning" icon="wifiOff">Hors connexion : la séance nécessite une connexion active.</Notice>}
          <FormError message={join.error} />
          <p className="text-sm text-ink-muted">Séance non enregistrée. Seuls le soignant demandeur et le spécialiste en charge peuvent y entrer.</p>
        </div>
      )}
      {modal === "schedule" && <ScheduleModal request={request} onClose={() => setModal(null)} />}
      <ConfirmDialog
        open={modal === "cancel"}
        title="Annuler la séance"
        message="Le soignant demandeur est prévenu. Une nouvelle salle sera créée si vous replanifiez."
        confirmLabel="Annuler la séance"
        tone="danger"
        busy={cancel.busy}
        error={cancel.error}
        onConfirm={() => void cancel.run()}
        onClose={() => setModal(null)}
      />
      {session && <VideoRoom session={session} title={title} onClose={() => setSession(null)} />}
    </Card>
  );
}
