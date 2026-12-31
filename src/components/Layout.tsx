import { useState, type FormEvent } from "react";
import { apiFetch } from "../lib/apiClient";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { Home, Users, Folder, MessageSquare, Send, LogOut } from "./ui/icons";
import { useAccount } from "../context/AccountContext";

const NAV_ITEMS = [
  { to: "/", label: "Home", icon: Home, end: true },
  { to: "/broadcasts", label: "Broadcasts", icon: Send, end: false },
  { to: "/contacts", label: "Contacts", icon: Users, end: false },
  { to: "/groups", label: "Groups", icon: Folder, end: false },
  { to: "/templates", label: "Templates", icon: MessageSquare, end: false },
];


function PasswordDialog({ onClose }: { onClose: () => void }) {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    const fields = new FormData(form);
    const currentPassword = String(fields.get("current") ?? "");
    const newPassword = String(fields.get("new") ?? "");
    const confirm = String(fields.get("confirm") ?? "");
    setError("");
    if (newPassword !== confirm) { setError("New passwords do not match."); return; }
    if (currentPassword === newPassword) { setError("Choose a different password."); return; }
    setBusy(true);
    try {
      await apiFetch("/account/init", { method: "POST", body: JSON.stringify({ action: "change-password", currentPassword, newPassword }) });
      form.reset(); setVisible(false); setSuccess(true);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to change password. Please try again."); }
    finally { setBusy(false); }
  }
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" role="presentation">
      <section aria-labelledby="change-password-title" role="dialog" aria-modal="true" className="bg-white rounded-2xl p-5 w-full max-w-sm max-h-[90dvh] overflow-auto shadow-xl">
        <h2 id="change-password-title" className="font-bold text-lg text-ink mb-4">Change password</h2>
        {success ? <div className="space-y-4"><p role="status" className="text-brand-dark text-sm">Password changed successfully.</p><button type="button" onClick={onClose} className="w-full rounded-xl bg-brand-dark text-white py-3 font-semibold">Done</button></div> :
          <form onSubmit={submit} className="space-y-4">
            {[["current", "Current password", "current-password"], ["new", "New password", "new-password"], ["confirm", "Confirm new password", "new-password"]].map(([name, label, autoComplete]) => (
              <label key={name} className="block text-sm font-medium text-ink">
                {label}
                <input name={name} type={visible ? "text" : "password"} autoComplete={autoComplete} required maxLength={128} disabled={busy} className="block w-full mt-1.5 rounded-xl border border-black/10 bg-white px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-brand-light" />
              </label>
            ))}
            <label className="flex items-center gap-2 text-sm text-ink-muted"><input type="checkbox" checked={visible} onChange={e => setVisible(e.target.checked)} /> Show passwords</label>
            {error && <p role="alert" className="text-danger text-sm">{error}</p>}
            <div className="flex gap-2">
              <button type="submit" disabled={busy} className="flex-1 rounded-xl bg-brand-dark text-white py-3 font-semibold disabled:opacity-50">{busy ? "Saving…" : "Save password"}</button>
              <button type="button" onClick={onClose} disabled={busy} className="rounded-xl border border-black/10 px-4 py-3 text-ink-muted font-semibold">Cancel</button>
            </div>
          </form>}
      </section>
    </div>
  );
}

export function Layout() {
  const { email, logout } = useAccount();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);

  async function handleLogout() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await logout();
      navigate("/login", { replace: true });
    } catch {
      window.alert("Unable to sign out. Please try again.");
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div className="min-h-full flex flex-col sm:flex-row">
      <aside className="hidden sm:flex sm:w-60 sm:flex-col sm:sticky sm:top-0 sm:h-dvh sm:border-r sm:border-black/5 sm:bg-white sm:py-6 sm:px-4 sm:gap-1">
        <div className="flex items-center gap-2 px-2 mb-6">
          <div className="w-9 h-9 rounded-xl bg-brand-dark flex items-center justify-center text-white font-bold">
            B
          </div>
          <span className="font-semibold text-ink text-lg">Broadcast</span>
        </div>
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                isActive ? "bg-brand-pale text-brand-dark" : "text-ink-muted hover:bg-black/5"
              }`
            }
          >
            <item.icon size={19} />
            {item.label}
          </NavLink>
        ))}

        <button type="button" onClick={() => setPasswordOpen(true)} className="mt-auto text-left text-sm font-medium text-brand-dark rounded-lg px-3 py-2.5 hover:bg-brand-pale">Change password</button>
        <div className="flex items-center gap-2 px-2 pt-4 border-t border-black/5">
          <span className="text-xs text-ink-muted truncate flex-1" title={email ?? ""}>
            {email}
          </span>
          <button
            onClick={handleLogout}
            type="button"
            disabled={signingOut}
            className="flex items-center gap-1.5 px-2 py-2 rounded-lg hover:bg-black/5 text-ink-muted text-xs font-medium shrink-0 disabled:opacity-50"
            aria-label="Sign out"
          >
            <LogOut size={16} />
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="sm:hidden safe-top bg-white border-b border-black/5">
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <span className="block text-sm font-semibold text-ink">Broadcast</span>
              <span className="block text-xs text-ink-muted truncate">{email}</span>
              <button type="button" onClick={() => setPasswordOpen(true)} className="block mt-1 text-xs font-semibold text-brand-dark">Change password</button>
            </div>
            <button type="button" onClick={handleLogout} disabled={signingOut}
              className="flex items-center gap-2 shrink-0 min-h-11 rounded-xl border border-black/10 bg-white px-3 text-sm font-semibold text-brand-dark hover:bg-brand-pale disabled:opacity-50"
              aria-label="Sign out">
              <LogOut size={18} />
              {signingOut ? "Signing out…" : "Sign out"}
            </button>
          </div>
        </header>
        <main className="flex-1 pb-28 sm:pb-0">
          <Outlet />
        </main>

        <nav className="sm:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-black/5 safe-bottom">
          <div className="flex items-stretch">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex-1 flex flex-col items-center justify-center gap-0.5 py-2.5 text-[11px] font-medium ${
                    isActive ? "text-brand-dark" : "text-ink-muted"
                  }`
                }
              >
                <item.icon size={22} />
                {item.label}
              </NavLink>
            ))}
          </div>
        </nav>
      </div>
      {passwordOpen && <PasswordDialog onClose={() => setPasswordOpen(false)} />}
    </div>
  );
}
