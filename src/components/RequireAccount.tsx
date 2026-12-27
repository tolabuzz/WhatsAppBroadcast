import { Navigate, Outlet } from "react-router-dom";
import { useAccount } from "../context/AccountContext";

export function RequireAccount() {
  const { email, initializing } = useAccount();
  if (initializing) return <div className="min-h-screen flex items-center justify-center text-sm text-ink-muted" role="status">Checking your session…</div>;
  if (!email) return <Navigate to="/login" replace />;
  return <Outlet />;
}
