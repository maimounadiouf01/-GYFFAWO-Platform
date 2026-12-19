/**
 * Session de l'utilisateur : restauration au démarrage (cookie de renouvellement),
 * connexion, déconnexion, expiration. Le jeton d'accès reste dans api/client.ts (mémoire).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "../api/endpoints";
import * as client from "../api/client";
import type { User } from "../api/types";

interface AuthValue {
  user: User | null;
  restoring: boolean;
  notice: string;
  login: (email: string, password: string) => Promise<User>;
  logout: (message?: string) => Promise<void>;
  setUser: (user: User) => void;
  clearNotice: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);

/** Actions à exécuter à chaque fin de session (ex. verrouillage du coffre hors ligne). */
const logoutHooks = new Set<() => void | Promise<void>>();
export function onSessionEnd(hook: () => void | Promise<void>) {
  logoutHooks.add(hook);
  return () => {
    logoutHooks.delete(hook);
  };
}

async function runLogoutHooks() {
  for (const hook of logoutHooks) {
    try {
      await hook();
    } catch {
      /* un hook ne doit pas bloquer la déconnexion */
    }
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    client.setSessionExpiredHandler(() => {
      void runLogoutHooks();
      setUserState(null);
      setNotice("Votre session a expiré. Reconnectez-vous pour continuer.");
    });
    (async () => {
      const renewed = await client.renewAccessToken();
      if (!renewed) return null;
      try {
        return await api.auth.me();
      } catch {
        client.clearSession();
        return null;
      }
    })()
      .then((restored) => {
        if (active && restored) setUserState(restored);
      })
      .finally(() => {
        if (active) setRestoring(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const logged = await client.login(email, password);
    setNotice("");
    setUserState(logged);
    return logged;
  }, []);

  const logout = useCallback(async (message?: string) => {
    await runLogoutHooks();
    try {
      await client.logout();
      setNotice(message ?? "");
    } catch {
      setNotice(message ?? "Déconnexion effectuée sur cet appareil. Le serveur n'a pas pu être joint.");
    } finally {
      client.clearSession();
      setUserState(null);
    }
  }, []);

  const value = useMemo<AuthValue>(
    () => ({
      user,
      restoring,
      notice,
      login,
      logout,
      setUser: setUserState,
      clearNotice: () => setNotice(""),
    }),
    [user, restoring, notice, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth doit être utilisé dans <AuthProvider>.");
  return value;
}

/** Utilisateur connecté (les écrans protégés sont toujours rendus avec une session). */
export function useUser(): User {
  const { user } = useAuth();
  if (!user) throw new Error("Aucune session active.");
  return user;
}
