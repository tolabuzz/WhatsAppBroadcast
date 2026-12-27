import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAccount } from "../context/AccountContext";
import { Button } from "../components/ui/Button";
import { Input } from "../components/ui/Input";
import { LEGACY_EMAIL_KEY } from "../lib/apiClient";

type Mode = "signin" | "signup" | "activate";

function PasswordField({ label, id, value, onChange, isNew }: { label: string; id: string; value: string; onChange: (v: string) => void; isNew: boolean }) {
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-ink mb-1.5">{label}</label>
      <div className="relative">
        <input id={id} name={id} type={visible ? "text" : "password"} value={value}
          onChange={e => onChange(e.target.value)} autoComplete={isNew ? "new-password" : "current-password"}
          required minLength={isNew ? 12 : undefined} maxLength={128}
          className="w-full rounded-xl border border-black/10 bg-white px-3.5 py-2.5 pr-20 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-brand-light transition-shadow" />
        <button type="button" aria-controls={id} aria-label={(visible ? "Hide " : "Show ") + label.toLowerCase()}
          onClick={() => setVisible(v => !v)}
          className="absolute inset-y-0 right-2 min-w-14 px-2 text-sm font-medium text-brand-dark rounded-lg focus-visible:outline-2 focus-visible:outline-brand">
          {visible ? "Hide" : "Show"}
        </button>
      </div>
    </div>
  );
}

function AuthForm({ mode }: { mode: Mode }) {
  const { authenticate, email: signedIn, initializing } = useAccount();
  const navigate = useNavigate();
  const isNew = mode !== "signin";
  const [email, setEmail] = useState(() => mode === "signup" ? "" : localStorage.getItem(LEGACY_EMAIL_KEY) ?? "");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    if (isNew && password !== confirm) { setError("Passwords do not match."); return; }
    setLoading(true);
    try {
      await authenticate(mode, { email: email.trim(), password, ...(mode === "signup" ? { name } : {}), ...(mode === "activate" ? { code: code.trim() } : {}) });
      navigate("/", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't reach the server. Please try again.");
    } finally { setLoading(false); }
  }

  if (initializing) return <div className="min-h-screen flex items-center justify-center text-sm text-ink-muted" role="status">Checking your session…</div>;
  if (signedIn) return <Navigate to="/" replace />;
  const title = mode === "signup" ? "Create your account" : mode === "activate" ? "Activate your existing account" : "Welcome back";
  const subtitle = mode === "activate" ? "Set a password using your existing email and one-time activation code. Your data stays in the same account." : mode === "signup" ? "Create your Broadcast account." : "Sign in to your Broadcast account.";

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-8 bg-surface-muted">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-brand-dark flex items-center justify-center text-white font-bold text-xl mb-3">B</div>
          <h1 className="text-xl font-bold text-ink text-center">{title}</h1>
          <p className="text-sm text-ink-muted text-center mt-1 max-w-xs">{subtitle}</p>
        </div>
        <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-black/5 p-5 flex flex-col gap-4">
          {mode === "signup" && <Input label="Full name" autoComplete="name" value={name} onChange={e => setName(e.target.value)} required maxLength={100} />}
          <Input label="Email address" type="email" autoComplete="email" placeholder="you@example.com" value={email}
            onChange={e => setEmail(e.target.value)} required maxLength={254} autoCapitalize="none" />
          {mode === "activate" && <Input label="One-time activation code" autoComplete="off" spellCheck={false} autoCapitalize="none" required
            value={code} onChange={e => setCode(e.target.value)} maxLength={80} />}
          <PasswordField label="Password" id="password" value={password} onChange={setPassword} isNew={isNew} />
          {isNew && <>
            <PasswordField label="Confirm password" id="confirm-password" value={confirm} onChange={setConfirm} isNew />
            <p className="text-xs text-ink-muted -mt-2">Use at least 12 characters.</p>
          </>}
          {error && <div role="alert" className="text-sm text-danger">{error}</div>}
          <Button type="submit" fullWidth size="lg" disabled={loading}>
            {loading ? "Please wait…" : mode === "signup" ? "Create account" : mode === "activate" ? "Set password and sign in" : "Sign in"}
          </Button>
          {mode === "signin" ? <>
            <p className="text-sm text-ink-muted text-center">New to Broadcast? <Link to="/signup" className="font-semibold text-brand-dark hover:underline">Create an account</Link></p>
            <p className="text-xs text-ink-muted text-center">Used Broadcast before passwords were introduced? <Link to="/activate" className="font-semibold text-brand-dark hover:underline">Activate your existing account</Link></p>
          </> : <p className="text-sm text-ink-muted text-center">Already have a password? <Link to="/login" className="font-semibold text-brand-dark hover:underline">Sign in</Link></p>}
        </form>
      </div>
    </div>
  );
}

export function Login() { return <AuthForm mode="signin" />; }
export function Signup() { return <AuthForm mode="signup" />; }
export function Activate() { return <AuthForm mode="activate" />; }
