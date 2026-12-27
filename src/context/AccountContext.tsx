import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { apiRequest, LEGACY_EMAIL_KEY, SESSION_EXPIRED_EVENT } from "../lib/apiClient";
import { queryClient } from "../lib/queryClient";

type AuthAction = "signin" | "signup" | "activate";
interface Credentials { email: string; password: string; name?: string; code?: string }
interface AccountContextValue {
  email: string | null;
  initializing: boolean;
  authenticate: (action: AuthAction, credentials: Credentials) => Promise<void>;
  logout: () => Promise<void>;
}

const AccountContext = createContext<AccountContextValue | null>(null);

export function AccountProvider({ children }: { children: ReactNode }) {
  const [email, setEmail] = useState<string | null>(null);
  const [initializing, setInitializing] = useState(true);

  useEffect(() => {
    let active = true;
    apiRequest<{ email: string }>("/account/init")
      .then(data => { if (active) setEmail(data.email); })
      .catch(() => { if (active) setEmail(null); })
      .finally(() => { if (active) setInitializing(false); });
    const expire = () => { queryClient.clear(); setEmail(null); };
    window.addEventListener(SESSION_EXPIRED_EVENT, expire);
    return () => { active = false; window.removeEventListener(SESSION_EXPIRED_EVENT, expire); };
  }, []);

  async function authenticate(action: AuthAction, credentials: Credentials) {
    const data = await apiRequest<{ email: string }>("/account/init", {
      method: "POST",
      body: JSON.stringify({ action, ...credentials }),
    });
    queryClient.clear();
    localStorage.setItem(LEGACY_EMAIL_KEY, data.email);
    setEmail(data.email);
  }

  async function logout() {
    await apiRequest<void>("/account/init", { method: "POST", body: JSON.stringify({ action: "logout" }) });
    queryClient.clear();
    setEmail(null);
  }

  return <AccountContext.Provider value={{ email, initializing, authenticate, logout }}>{children}</AccountContext.Provider>;
}

export function useAccount() {
  const ctx = useContext(AccountContext);
  if (!ctx) throw new Error("useAccount must be used within AccountProvider");
  return ctx;
}
