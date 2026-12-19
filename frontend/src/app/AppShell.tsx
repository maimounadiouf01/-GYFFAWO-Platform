/** Coquille de l'application : navigation latérale, barre supérieure, contenu. */
import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { api } from "../api/endpoints";
import { invalidate, usePolling, useQuery } from "../api/hooks";
import type { Notification } from "../api/types";
import { useAuth, useUser } from "../auth/AuthContext";
import { Icon } from "../components/Icon";
import { Avatar, IconButton } from "../components/ui";
import { formatRelative } from "../lib/format";
import { ROLE_LABELS } from "../lib/labels";
import { notificationTarget } from "../lib/notifications";
import { navigationFor } from "./navigation";
import { ConnectionBanner, OfflineControl } from "./OfflineControl";

const POLL_MS = 30_000;

/** Nombre de notifications non lues (`GET /notifications/unread-count/`), rafraîchi périodiquement. */
function useUnreadCount() {
  const query = useQuery(() => api.notifications.unreadCount(), [], { tags: ["notifications"] });
  usePolling(query.reload, POLL_MS);
  return query.data?.unread ?? 0;
}

/** Messages reçus non lus (`GET /messaging/conversations/unread-count/`). */
function useUnreadMessages() {
  const query = useQuery(() => api.messaging.unreadCount(), [], { tags: ["messages-unread"] });
  usePolling(query.reload, POLL_MS);
  return query.data?.unread ?? 0;
}

function NotificationsMenu({ unread }: { unread: number }) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const user = useUser();
  const recent = useQuery(() => api.notifications.list({ page_size: 6 }), [], { enabled: open, tags: ["notifications"] });

  const openItem = async (item: Notification) => {
    if (!item.is_read) {
      await api.notifications.read(item.id).catch(() => {});
      invalidate("notifications");
    }
    setOpen(false);
    navigate(notificationTarget(item, user.role) ?? "/notifications");
  };

  return (
    <div className="relative">
      <button
        type="button"
        className="ui-icon-btn relative"
        aria-label={unread ? `Notifications, ${unread} non lue(s)` : "Notifications"}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="bell" size={19} />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] rounded-full bg-accent-500 px-1 text-center text-2xs leading-[18px] font-bold text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>
      {open && (
        <>
          <button type="button" className="fixed inset-0 z-40 cursor-default" aria-label="Fermer" onClick={() => setOpen(false)} />
          <div className="app-popover" role="dialog" aria-label="Notifications récentes">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <p className="font-semibold">Notifications</p>
              <span className="text-sm text-ink-muted">{unread} non lue(s)</span>
            </div>
            <div className="max-h-[360px] overflow-y-auto">
              {recent.loading ? (
                <p className="p-4 text-base text-ink-muted">Chargement…</p>
              ) : recent.error ? (
                <p className="p-4 text-base text-danger-600">{recent.error.message}</p>
              ) : !recent.data?.results.length ? (
                <p className="p-4 text-base text-ink-muted">Aucune notification.</p>
              ) : (
                recent.data.results.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void openItem(item)}
                    className="flex w-full gap-3 border-b border-line px-4 py-3 text-left last:border-0 hover:bg-surface-soft"
                  >
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${item.is_read ? "bg-line-strong" : "bg-accent-500"}`} />
                    <span className="min-w-0">
                      <span className={`block text-base ${item.is_read ? "text-ink-soft" : "font-semibold"}`}>{item.title}</span>
                      {item.body && <span className="block truncate text-sm text-ink-muted">{item.body}</span>}
                      <span className="block truncate text-xs text-ink-muted">
                        {[item.actor_name, item.record_number, formatRelative(item.created_at)].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                  </button>
                ))
              )}
            </div>
            <Link to="/notifications" onClick={() => setOpen(false)} className="block border-t border-line px-4 py-2.5 text-center text-base font-semibold text-brand-700 hover:bg-brand-50">
              Toutes les notifications
            </Link>
          </div>
        </>
      )}
    </div>
  );
}

function UserMenu() {
  const user = useUser();
  const { logout } = useAuth();
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button type="button" className="flex items-center gap-2.5 rounded-[10px] p-1 pr-2 hover:bg-canvas" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Avatar first={user.first_name} last={user.last_name} size="sm" />
        <span className="hidden text-left md:block">
          <span className="block text-base leading-tight font-semibold">
            {user.first_name} {user.last_name}
          </span>
          <span className="block text-xs text-ink-muted">{ROLE_LABELS[user.role]}</span>
        </span>
        <Icon name="chevronDown" size={15} className="hidden text-ink-muted md:block" />
      </button>
      {open && (
        <>
          <button type="button" className="fixed inset-0 z-40 cursor-default" aria-label="Fermer" onClick={() => setOpen(false)} />
          <div className="app-popover w-64 py-1">
            <div className="border-b border-line px-4 py-3">
              <p className="truncate font-semibold">
                {user.first_name} {user.last_name}
              </p>
              <p className="truncate text-sm text-ink-muted">{user.email}</p>
              {user.structure_name && <p className="mt-1 truncate text-sm text-ink-soft">{user.structure_name}</p>}
            </div>
            <Link to="/profil" onClick={() => setOpen(false)} className="flex items-center gap-2.5 px-4 py-2.5 text-base hover:bg-surface-soft">
              <Icon name="user" size={16} /> Mon profil
            </Link>
            <button type="button" onClick={() => void logout()} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-base text-danger-600 hover:bg-danger-50">
              <Icon name="logout" size={16} /> Se déconnecter
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const user = useUser();
  const { logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const unread = useUnreadCount();
  const unreadMessages = useUnreadMessages();
  const sections = navigationFor(user.role);

  useEffect(() => {
    setMenuOpen(false);
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  // Menu mobile : fermeture au clavier (Échap) et page figée derrière le tiroir.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [menuOpen]);

  return (
    <div className="app-shell">
      <a href="#contenu" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] focus:rounded focus:bg-surface focus:px-3 focus:py-2">
        Aller au contenu
      </a>
      <aside id="navigation-principale" className={`app-sidebar ${menuOpen ? "app-sidebar-open" : "app-sidebar-closed"}`} aria-label="Navigation principale">
        <div className="flex items-center pr-2">
          <Link to="/" className="app-brand min-w-0 flex-1">
            <span className="app-brand-mark">G</span>
            <span className="min-w-0">
              <span className="block text-md font-bold tracking-wide text-white">GYFFAWO</span>
              <span className="block truncate text-2xs text-white/50">Santé gynécologique connectée</span>
            </span>
          </Link>
          <button type="button" className="ui-icon-btn text-white/70 hover:bg-white/10 hover:text-white lg:hidden" aria-label="Fermer le menu" onClick={() => setMenuOpen(false)}>
            <Icon name="x" size={18} />
          </button>
        </div>
        <nav className="app-nav">
          {sections.map((section, index) => (
            <div key={section.title ?? index}>
              {section.title && <p className="app-nav-section">{section.title}</p>}
              <ul className="space-y-0.5">
                {section.items.map((item) => (
                  <li key={item.to}>
                    <NavLink to={item.to} end={item.end} className={({ isActive }) => `app-nav-link ${isActive ? "app-nav-link-active" : ""}`}>
                      <Icon name={item.icon} size={18} />
                      <span className="min-w-0 truncate">{item.label}</span>
                      {item.badge === "notifications" && unread > 0 && <span className="app-nav-count">{unread > 99 ? "99+" : unread}</span>}
                      {item.badge === "messages" && unreadMessages > 0 && (
                        <span className="app-nav-count">
                          {unreadMessages > 99 ? "99+" : unreadMessages}
                          <span className="sr-only"> message(s) non lu(s)</span>
                        </span>
                      )}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="app-sidebar-footer">
          <div className="mb-2 flex items-center gap-3 px-2">
            <Avatar first={user.first_name} last={user.last_name} size="sm" tone="neutral" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">
                {user.first_name} {user.last_name}
              </p>
              <p className="truncate text-xs text-white/50">{user.structure_name ?? ROLE_LABELS[user.role]}</p>
            </div>
          </div>
          <button type="button" onClick={() => void logout()} className="app-nav-link w-full">
            <Icon name="logout" size={18} /> Se déconnecter
          </button>
        </div>
      </aside>
      {menuOpen && <button type="button" className="app-backdrop" aria-label="Fermer le menu" onClick={() => setMenuOpen(false)} />}

      <div className="flex min-h-dvh min-w-0 flex-col">
        <header className="app-topbar">
          <IconButton icon="menu" label="Ouvrir le menu" className="lg:hidden" aria-expanded={menuOpen} aria-controls="navigation-principale" onClick={() => setMenuOpen(true)} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-ink-soft">{user.structure_name ?? ROLE_LABELS[user.role]}</p>
          </div>
          <OfflineControl />
          <NotificationsMenu unread={unread} />
          <UserMenu />
        </header>
        <ConnectionBanner />
        <main id="contenu" className="app-main flex-1">
          {children}
        </main>
        <footer className="border-t border-line px-4 py-4 text-center text-xs text-ink-muted sm:px-6">
          GYFFAWO · Les informations médicales sont confidentielles et réservées aux professionnels autorisés.
        </footer>
      </div>
    </div>
  );
}
