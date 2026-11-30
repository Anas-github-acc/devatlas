import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { ApiError, authApi } from "../lib/client.ts";
import { useAuth } from "../lib/auth.tsx";
import { ErrorBox, Field, NoteBox, buttonPrimary, inputClass } from "../components/ui.tsx";

export default function Login() {
  const { login, verifyTotp } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [preToken, setPreToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showForgot, setShowForgot] = useState(false);
  const [forgotMsg, setForgotMsg] = useState<string | null>(null);

  const submitLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await login(email, password);
      if (res.totp_required) {
        setPreToken(res.pre_token ?? null);
      } else {
        navigate("/");
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  };

  const submitTotp = async (e: FormEvent) => {
    e.preventDefault();
    if (!preToken) return;
    setError(null);
    setBusy(true);
    try {
      await verifyTotp(preToken, code);
      navigate("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Wrong code");
    } finally {
      setBusy(false);
    }
  };

  const submitForgot = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setForgotMsg(null);
    setBusy(true);
    try {
      const res = await authApi.forgotPassword(email);
      setForgotMsg(res.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Request failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-navy px-4">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="w-full max-w-md rounded-lg border border-line bg-raised p-8"
      >
        <div className="mb-6 flex items-center gap-3">
          <img src="/logo.svg" alt="DevAtlas logo" className="h-10 w-10" />
          <div>
            <h1 className="text-xl font-semibold text-ink">DevAtlas</h1>
            <p className="text-sm text-muted">All your projects, one view</p>
          </div>
        </div>

        {preToken ? (
          <form onSubmit={submitTotp} className="flex flex-col gap-4">
            <h2 className="text-base font-medium text-ink">
              Two-factor authentication
            </h2>
            <p className="text-sm text-muted">
              Enter the 6-digit code from your authenticator app, or a
              backup code.
            </p>
            <ErrorBox message={error} />
            <Field label="Authenticator code">
              <input
                className={inputClass}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123456"
                required
              />
            </Field>
            <button type="submit" disabled={busy} className={buttonPrimary}>
              {busy ? "Verifying…" : "Verify and sign in"}
            </button>
            <button
              type="button"
              className="text-sm text-muted hover:text-ink"
              onClick={() => {
                setPreToken(null);
                setCode("");
                setError(null);
              }}
            >
              Back to sign-in
            </button>
          </form>
        ) : showForgot ? (
          <form onSubmit={submitForgot} className="flex flex-col gap-4">
            <h2 className="text-base font-medium text-ink">
              Reset your password
            </h2>
            <p className="text-sm text-muted">
              Enter the email you signed up with. If an account exists, a
              reset link will be sent.
            </p>
            <ErrorBox message={error} />
            <NoteBox message={forgotMsg} />
            <Field label="Email">
              <input
                className={inputClass}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
              />
            </Field>
            <button type="submit" disabled={busy} className={buttonPrimary}>
              {busy ? "Sending…" : "Send reset link"}
            </button>
            <button
              type="button"
              className="text-sm text-muted hover:text-ink"
              onClick={() => {
                setShowForgot(false);
                setForgotMsg(null);
                setError(null);
              }}
            >
              Back to sign-in
            </button>
          </form>
        ) : (
          <form onSubmit={submitLogin} className="flex flex-col gap-4">
            <h2 className="text-base font-medium text-ink">Sign in</h2>
            <ErrorBox message={error} />
            <Field label="Email">
              <input
                className={inputClass}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                required
              />
            </Field>
            <Field label="Password">
              <input
                className={inputClass}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Your password"
                autoComplete="current-password"
                required
              />
            </Field>
            <button type="submit" disabled={busy} className={buttonPrimary}>
              {busy ? "Signing in…" : "Sign in"}
            </button>
            <div className="flex items-center justify-between text-sm">
              <button
                type="button"
                className="text-accent-text hover:underline"
                onClick={() => setShowForgot(true)}
              >
                Forgot password?
              </button>
              <Link to="/auth/register" className="text-accent-text hover:underline">
                Create an account
              </Link>
            </div>
          </form>
        )}
      </motion.div>
    </div>
  );
}
