/**
 * Messagerie interne (`/messaging/conversations/`) : conversations privées 1:1.
 *
 * Le serveur décide qui peut écrire à qui (liste de contacts autorisés) et refuse
 * toute autre paire. Pas de canal temps réel serveur : la conversation ouverte est
 * actualisée toutes les 10 s et la liste toutes les 30 s, onglet visible uniquement.
 * Aucune donnée n'est conservée dans le stockage local du navigateur.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../../api/endpoints";
import { ApiError, errorMessage } from "../../api/client";
import { invalidate, useAction, useDebounced, usePolling, useQuery } from "../../api/hooks";
import type { Conversation, DirectMessage, MessagingContact } from "../../api/types";
import { Icon } from "../../components/Icon";
import { Avatar, Button, EmptyState, ErrorState, IconButton, Modal, SearchInput, Skeleton } from "../../components/ui";
import { dayKey, formatDateLong, formatRelative, formatTime } from "../../lib/format";
import { ROLE_LABELS } from "../../lib/labels";
import { useOffline } from "../../offline/OfflineContext";

const THREAD_MS = 10_000;
const LIST_MS = 30_000;

function splitName(name: string): [string, string] {
  const parts = name.trim().split(/\s+/);
  return [parts[0] ?? "", parts.slice(1).join(" ")];
}

function ContactLine({ contact }: { contact: MessagingContact }) {
  return (
    <span className="block truncate text-xs text-ink-muted">
      {ROLE_LABELS[contact.role]}
      {contact.structure_name && ` · ${contact.structure_name}`}
    </span>
  );
}

function NewConversationModal({ onClose, onOpened }: { onClose: () => void; onOpened: (conversation: Conversation) => void }) {
  const [search, setSearch] = useState("");
  const term = useDebounced(search.trim());
  const contacts = useQuery(() => api.messaging.contacts({ search: term || undefined }), [term]);
  const open = useAction((userId: string) => api.messaging.open(userId), { onSuccess: onOpened, invalidates: ["conversations"] });
  return (
    <Modal open onClose={onClose} title="Nouvelle conversation" description="Seuls les interlocuteurs autorisés pour votre profil sont proposés.">
      <div className="space-y-3">
        <SearchInput value={search} onChange={setSearch} label="Rechercher un interlocuteur" placeholder="Nom ou e-mail" />
        {open.error && <p className="text-base text-danger-600">{open.error}</p>}
        {contacts.error ? (
          <ErrorState error={contacts.error} onRetry={contacts.reload} />
        ) : !contacts.data ? (
          <Skeleton lines={4} />
        ) : contacts.data.results.length === 0 ? (
          <p className="py-4 text-center text-base text-ink-muted">Aucun interlocuteur disponible.</p>
        ) : (
          <ul className="max-h-[50vh] divide-y divide-line overflow-y-auto rounded-[var(--radius-control)] border border-line">
            {contacts.data.results.map((contact) => {
              const [first, last] = splitName(contact.name);
              return (
                <li key={contact.id}>
                  <button
                    type="button"
                    disabled={open.busy}
                    onClick={() => void open.run(contact.id)}
                    className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-surface-soft disabled:opacity-60"
                  >
                    <Avatar first={first} last={last} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{contact.name}</span>
                      <ContactLine contact={contact} />
                    </span>
                    <Icon name="chevronRight" size={16} className="text-ink-muted" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}

function ConversationList({
  conversations,
  activeId,
  onSelect,
}: {
  conversations: Conversation[];
  activeId?: string;
  onSelect: (conversation: Conversation) => void;
}) {
  return (
    <ul className="divide-y divide-line" aria-label="Conversations">
      {conversations.map((conversation) => {
        const contact = conversation.interlocutor;
        const [first, last] = splitName(contact.name);
        const active = conversation.id === activeId;
        return (
          <li key={conversation.id}>
            <button
              type="button"
              onClick={() => onSelect(conversation)}
              aria-current={active ? "true" : undefined}
              className={`flex w-full items-start gap-3 px-4 py-3 text-left transition ${active ? "bg-brand-50" : "hover:bg-surface-soft"}`}
            >
              <Avatar first={first} last={last} size="sm" tone={contact.role === "patiente" ? "accent" : "brand"} />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className={`truncate ${conversation.unread_count ? "font-semibold" : "font-medium"}`}>{contact.name}</span>
                  {conversation.last_message_at && <span className="shrink-0 text-2xs text-ink-muted">{formatRelative(conversation.last_message_at)}</span>}
                </span>
                <ContactLine contact={contact} />
                <span className="mt-0.5 flex items-center justify-between gap-2">
                  <span className={`truncate text-sm ${conversation.unread_count ? "text-ink" : "text-ink-muted"}`}>
                    {conversation.last_message === null ? "Aucun message" : `${conversation.last_message_is_mine ? "Vous : " : ""}${conversation.last_message}`}
                  </span>
                  {conversation.unread_count > 0 && (
                    <span className="min-w-5 shrink-0 rounded-full bg-accent-500 px-1.5 text-center text-2xs leading-5 font-bold text-white">
                      {conversation.unread_count}
                      <span className="sr-only"> message(s) non lu(s)</span>
                    </span>
                  )}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

interface PendingMessage {
  tempId: string;
  body: string;
  status: "sending" | "failed";
  error: string;
}

function mergeMessages(current: DirectMessage[], incoming: DirectMessage[]) {
  const map = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) map.set(message.id, message);
  return [...map.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

function Thread({ conversationId, onBack }: { conversationId: string; onBack: () => void }) {
  const conversation = useQuery(() => api.messaging.conversation(conversationId), [conversationId], { keepPrevious: false });
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const { online } = useOffline();
  const listRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const lastIncoming = useRef<string | null>(null);

  const markRead = useCallback(async () => {
    await api.messaging.read(conversationId).catch(() => undefined);
    invalidate("messages-unread", "conversations", "notifications");
  }, [conversationId]);

  const refresh = useCallback(async () => {
    try {
      const page = await api.messaging.messages(conversationId);
      setMessages((current) => mergeMessages(current, page.results));
      setHasMore((value) => value || page.has_more);
      setLoadError(null);
      setLoaded(true);
      const newestIncoming = [...page.results].reverse().find((message) => !message.is_mine);
      if (newestIncoming && newestIncoming.id !== lastIncoming.current) {
        // Premier chargement : la lecture est déjà signalée à l'ouverture.
        const first = lastIncoming.current === null;
        lastIncoming.current = newestIncoming.id;
        if (!first && document.visibilityState === "visible") void markRead();
      } else if (!newestIncoming && lastIncoming.current === null) {
        lastIncoming.current = "";
      }
    } catch (caught) {
      setLoadError(caught instanceof Error ? caught : new Error("Chargement impossible"));
      setLoaded(true);
    }
  }, [conversationId, markRead]);

  useEffect(() => {
    setMessages([]);
    setHasMore(false);
    setLoaded(false);
    setDraft("");
    setPending([]);
    lastIncoming.current = null;
    stickToBottom.current = true;
    void refresh();
    void markRead();
  }, [conversationId, refresh, markRead]);
  usePolling(() => void refresh(), THREAD_MS);

  useEffect(() => {
    const element = listRef.current;
    if (element && stickToBottom.current) element.scrollTop = element.scrollHeight;
  }, [messages, pending]);

  const loadOlder = useAction(async () => {
    const oldest = messages[0];
    if (!oldest) return;
    const element = listRef.current;
    const previousHeight = element?.scrollHeight ?? 0;
    const page = await api.messaging.messages(conversationId, { before: oldest.created_at });
    stickToBottom.current = false;
    setMessages((current) => mergeMessages(current, page.results));
    setHasMore(page.has_more);
    requestAnimationFrame(() => {
      if (element) element.scrollTop = element.scrollHeight - previousHeight;
    });
  });

  /**
   * Envoi : le message reste « en cours d'envoi » tant que le serveur n'a pas
   * confirmé. En cas d'échec, il est marqué « non envoyé » avec possibilité de
   * réessayer. Si la réponse est perdue (coupure réseau), on relit la conversation
   * avant de proposer un nouvel essai, pour ne pas créer de doublon.
   */
  async function deliver(item: PendingMessage) {
    stickToBottom.current = true;
    setPending((current) => [...current.filter((entry) => entry.tempId !== item.tempId), { ...item, status: "sending", error: "" }]);
    const attemptAt = Date.now();
    try {
      const message = await api.messaging.send(conversationId, item.body);
      setMessages((current) => mergeMessages(current, [message]));
      setPending((current) => current.filter((entry) => entry.tempId !== item.tempId));
      invalidate("conversations");
    } catch (caught) {
      const status = caught instanceof ApiError ? caught.status : 0;
      if (!status || status >= 500) {
        // Résultat incertain : vérifier si le serveur a tout de même enregistré le message.
        const page = await api.messaging.messages(conversationId).catch(() => null);
        if (page) {
          setMessages((current) => mergeMessages(current, page.results));
          const delivered = page.results.some(
            (message) => message.is_mine && message.body === item.body && new Date(message.created_at).getTime() >= attemptAt - 60_000,
          );
          if (delivered) {
            setPending((current) => current.filter((entry) => entry.tempId !== item.tempId));
            return;
          }
        }
      }
      setPending((current) =>
        current.map((entry) => (entry.tempId === item.tempId ? { ...entry, status: "failed", error: errorMessage(caught, "Message non envoyé.") } : entry)),
      );
    }
  }

  function submit(event?: FormEvent) {
    event?.preventDefault();
    const body = draft.trim();
    if (!body || !online) return;
    setDraft("");
    void deliver({ tempId: `tmp-${Date.now()}-${Math.random().toString(36).slice(2)}`, body, status: "sending", error: "" });
  }
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  const groups = useMemo(() => {
    const result: { day: string; label: string; items: DirectMessage[] }[] = [];
    for (const message of messages) {
      const key = dayKey(message.created_at);
      const last = result[result.length - 1];
      if (last && last.day === key) last.items.push(message);
      else result.push({ day: key, label: formatDateLong(message.created_at), items: [message] });
    }
    return result;
  }, [messages]);

  const contact = conversation.data?.interlocutor;
  const [first, last] = contact ? splitName(contact.name) : ["", ""];

  if (conversation.error) {
    return (
      <div className="p-5">
        <ErrorState error={conversation.error} title="Conversation inaccessible" />
        <Button className="mt-3 md:hidden" icon="arrowLeft" onClick={onBack}>
          Retour aux conversations
        </Button>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-3 border-b border-line px-3 py-3 sm:px-4">
        <IconButton icon="arrowLeft" label="Retour aux conversations" className="md:hidden" onClick={onBack} />
        {contact ? (
          <>
            <Avatar first={first} last={last} size="sm" tone={contact.role === "patiente" ? "accent" : "brand"} />
            <div className="min-w-0">
              <h2 className="truncate text-md font-semibold">{contact.name}</h2>
              <ContactLine contact={contact} />
            </div>
          </>
        ) : (
          <div className="h-9 w-48 animate-pulse rounded bg-canvas" />
        )}
      </header>
      <div
        ref={listRef}
        className="min-h-0 flex-1 overflow-y-auto bg-surface-soft px-3 py-4 sm:px-5"
        onScroll={(event) => {
          const element = event.currentTarget;
          stickToBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
        }}
        aria-live="polite"
        aria-relevant="additions"
      >
        {!loaded ? (
          <Skeleton lines={4} />
        ) : loadError && messages.length === 0 ? (
          <ErrorState error={loadError} onRetry={() => void refresh()} />
        ) : messages.length === 0 ? (
          <EmptyState icon="messages" title="Aucun message" description="Écrivez le premier message de cette conversation." />
        ) : (
          <>
            {hasMore && (
              <div className="mb-3 text-center">
                <Button size="sm" variant="ghost" loading={loadOlder.busy} onClick={() => void loadOlder.run()}>
                  Messages précédents
                </Button>
              </div>
            )}
            {groups.map((group) => (
              <section key={group.day} aria-label={group.label} className="space-y-2">
                <p className="sticky top-0 z-[1] mx-auto my-3 w-fit rounded-full bg-surface px-3 py-0.5 text-2xs font-medium text-ink-muted shadow-[var(--shadow-card)] first-letter:uppercase">
                  {group.label}
                </p>
                {group.items.map((message) => (
                  <div key={message.id} className={`flex ${message.is_mine ? "justify-end" : "justify-start"}`}>
                    <div className={`max-w-[85%] rounded-2xl px-3.5 py-2 sm:max-w-[70%] ${message.is_mine ? "rounded-br-md bg-brand-600 text-white" : "rounded-bl-md border border-line bg-surface"}`}>
                      <p className="text-base break-words whitespace-pre-wrap">{message.body}</p>
                      <p className={`mt-0.5 flex items-center justify-end gap-1 text-2xs ${message.is_mine ? "text-white/75" : "text-ink-muted"}`}>
                        <span className="tabular">{formatTime(message.created_at)}</span>
                        {message.is_mine && (
                          <span className="inline-flex items-center gap-0.5" title={message.read_by_recipient ? "Lu" : "Envoyé"}>
                            <Icon name={message.read_by_recipient ? "checkCheck" : "check"} size={13} />
                            <span className="sr-only">{message.read_by_recipient ? "Lu" : "Envoyé"}</span>
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                ))}
              </section>
            ))}
          </>
        )}
        {pending.length > 0 && (
          <div className="mt-2 space-y-2">
            {pending.map((item) => (
              <div key={item.tempId} className="flex flex-col items-end gap-1">
                <div className={`max-w-[85%] rounded-2xl rounded-br-md px-3.5 py-2 sm:max-w-[70%] ${item.status === "failed" ? "border border-danger-600/40 bg-danger-50 text-ink" : "bg-brand-600/70 text-white"}`}>
                  <p className="text-base break-words whitespace-pre-wrap">{item.body}</p>
                  <p className={`mt-0.5 flex items-center justify-end gap-1 text-2xs ${item.status === "failed" ? "text-danger-600" : "text-white/80"}`}>
                    <Icon name={item.status === "failed" ? "alert" : "clock"} size={13} />
                    {item.status === "failed" ? "Non envoyé" : "Envoi en cours…"}
                  </p>
                </div>
                {item.status === "failed" && (
                  <div className="flex items-center gap-2 text-sm">
                    <span className="text-danger-600">{item.error}</span>
                    <Button size="sm" variant="ghost" icon="refresh" disabled={!online} onClick={() => void deliver(item)}>
                      Réessayer
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setPending((current) => current.filter((entry) => entry.tempId !== item.tempId))}>
                      Abandonner
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      <form onSubmit={submit} className="border-t border-line bg-surface p-3 sm:px-4">
        {!online ? (
          <p className="mb-2 flex items-center gap-1.5 text-sm text-warning-600" role="status">
            <Icon name="wifiOff" size={15} /> Hors connexion : l'envoi reprendra quand la connexion sera rétablie. Les messages ne sont pas conservés sur l'appareil.
          </p>
        ) : (
          loadError &&
          messages.length > 0 && (
            <p className="mb-2 text-sm text-danger-600" role="alert">
              Actualisation impossible pour le moment. Nouvel essai automatique.
            </p>
          )
        )}
        <div className="flex items-end gap-2">
          <label htmlFor="message-body" className="sr-only">
            Votre message
          </label>
          <textarea
            id="message-body"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            rows={1}
            maxLength={4000}
            placeholder="Écrire un message…"
            className="ui-input ui-textarea max-h-40 min-h-[42px] flex-1 resize-none py-2.5"
          />
          <Button type="submit" variant="primary" icon="send" disabled={!draft.trim() || !online} aria-label="Envoyer le message">
            <span className="max-sm:sr-only">Envoyer</span>
          </Button>
        </div>
        <p className="mt-1.5 text-2xs text-ink-muted">Entrée pour envoyer · Maj + Entrée pour aller à la ligne. Conversation privée, visible des deux participants uniquement.</p>
      </form>
    </div>
  );
}

export function MessagingPage() {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const term = useDebounced(search.trim());
  const list = useQuery(() => api.messaging.conversations({ search: term || undefined }), [term], { tags: ["conversations"] });
  usePolling(list.reload, LIST_MS);
  const conversations = list.data?.results ?? [];
  const select = (conversation: Pick<Conversation, "id">) => navigate(`/messagerie/${conversation.id}`);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Messagerie</h1>
          <p className="text-base text-ink-muted">Échanges privés avec les interlocuteurs autorisés pour votre profil.</p>
        </div>
        <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
          Nouvelle conversation
        </Button>
      </div>
      <div className="ui-card grid h-[calc(100dvh-12.5rem)] min-h-[460px] overflow-hidden md:grid-cols-[minmax(260px,320px)_1fr]">
        <section className={`flex min-h-0 flex-col border-line md:border-r ${conversationId ? "max-md:hidden" : ""}`} aria-label="Liste des conversations">
          <div className="border-b border-line p-3">
            <SearchInput value={search} onChange={setSearch} label="Rechercher une conversation" placeholder="Rechercher un interlocuteur" />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {list.error ? (
              <div className="p-4">
                <ErrorState error={list.error} onRetry={list.reload} />
              </div>
            ) : !list.data ? (
              <div className="p-4">
                <Skeleton lines={5} />
              </div>
            ) : conversations.length === 0 ? (
              <EmptyState
                icon="messages"
                title={term ? "Aucune conversation trouvée" : "Aucune conversation"}
                description={term ? undefined : "Démarrez une conversation avec un interlocuteur autorisé."}
              />
            ) : (
              <ConversationList conversations={conversations} activeId={conversationId} onSelect={select} />
            )}
          </div>
        </section>
        <section className={`min-h-0 ${conversationId ? "" : "max-md:hidden"}`} aria-label="Conversation">
          {conversationId ? (
            <Thread key={conversationId} conversationId={conversationId} onBack={() => navigate("/messagerie")} />
          ) : (
            <div className="flex h-full items-center justify-center p-6">
              <EmptyState icon="messages" title="Sélectionnez une conversation" description="Ou démarrez-en une nouvelle." />
            </div>
          )}
        </section>
      </div>
      {creating && (
        <NewConversationModal
          onClose={() => setCreating(false)}
          onOpened={(conversation) => {
            setCreating(false);
            select(conversation);
          }}
        />
      )}
    </div>
  );
}
