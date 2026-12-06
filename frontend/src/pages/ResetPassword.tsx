/* Reset-password page — same emerald & gold auth shell as the login
 * page (login redesign, 2026-12-01), without the curtain: there is no
 * panel to mirror to here. Logic is unchanged from the old page. */
import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ApiError, authApi } from "../lib/client.ts";
import { FloatField } from "./AuthPage.tsx";
import "./Auth.css";

export default function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError("The two passwords do not match");
      return;
    }
    setBusy(true);
    try {
      const res = await authApi.resetPassword(token, password);
      setDone(res.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Reset failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page">
      <div className="border-shell narrow">
        <div className="auth-card-simple">
          <div className="auth-brand">
            <img
              src="/logo.svg"
              alt="DevAtlas logo"
              className="auth-brand-logo"
            />
            <span className="auth-brand-name">DevAtlas</span>
          </div>
          <h2 className="form-title">Reset your password</h2>
          {!token ? (
            <p className="auth-error" role="alert">
              This reset link is missing its token. Open the link from your
              email again.
            </p>
          ) : done ? (
            <>
              <p className="auth-note" role="status">
                {done}
              </p>
              <div className="switch-row">
                <Link to="/auth/login" className="switch-link">
                  Back to sign-in
                </Link>
              </div>
            </>
          ) : (
            <form onSubmit={submit} className="auth-form">
              {error ? (
                <p className="auth-error" role="alert">
                  {error}
                </p>
              ) : null}
              <FloatField
                id="reset-password"
                label="New password"
                type="password"
                value={password}
                onChange={setPassword}
                autoComplete="new-password"
                minLength={8}
                hint="At least 8 characters."
                required
              />
              <FloatField
                id="reset-confirm"
                label="Repeat new password"
                type="password"
                value={confirm}
                onChange={setConfirm}
                autoComplete="new-password"
                minLength={8}
                required
              />
              <button type="submit" disabled={busy} className="btn-submit">
                {busy ? "Resetting…" : "Reset password"}
              </button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
