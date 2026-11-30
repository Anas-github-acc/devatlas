import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { ApiError, authApi } from "../lib/client.ts";
import { useAuth } from "../lib/auth.tsx";
import { ErrorBox, Field, NoteBox, buttonPrimary, inputClass } from "../components/ui.tsx";

export default function Register() {
  const { register, verifyEmail } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"form" | "verify">("form");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submitRegister = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const msg = await register(email, password);
      setMessage(msg);
      setStep("verify");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Registration failed");
    } finally {
      setBusy(false);
    }
  };

  const submitCode = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await verifyEmail(email, code);
      navigate("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Wrong code");
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError(null);
    try {
      const res = await authApi.resendCode(email);
      setMessage(res.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not resend");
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

        {step === "form" ? (
          <form onSubmit={submitRegister} className="flex flex-col gap-4">
            <h2 className="text-base font-medium text-ink">Create an account</h2>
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
            <Field
              label="Password"
              hint="At least 8 characters."
            >
              <input
                className={inputClass}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Choose a password"
                autoComplete="new-password"
                minLength={8}
                required
              />
            </Field>
            <button type="submit" disabled={busy} className={buttonPrimary}>
              {busy ? "Creating…" : "Create account"}
            </button>
            <p className="text-sm text-muted">
              Already have an account?{" "}
              <Link to="/auth/login" className="text-accent-text hover:underline">
                Sign in
              </Link>
            </p>
          </form>
        ) : (
          <form onSubmit={submitCode} className="flex flex-col gap-4">
            <h2 className="text-base font-medium text-ink">
              Verify your email
            </h2>
            <NoteBox message={message} />
            <p className="text-sm text-muted">
              A 6-digit code was sent to <strong className="text-ink">{email}</strong>.
              Enter it below to finish creating your account.
            </p>
            <ErrorBox message={error} />
            <Field label="Verification code">
              <input
                className={inputClass}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123456"
                maxLength={6}
                required
              />
            </Field>
            <button type="submit" disabled={busy} className={buttonPrimary}>
              {busy ? "Verifying…" : "Verify and continue"}
            </button>
            <button
              type="button"
              className="text-sm text-muted hover:text-ink"
              onClick={resend}
            >
              Send a new code
            </button>
          </form>
        )}
      </motion.div>
    </div>
  );
}
