import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import { ApiError, authApi } from "../lib/client.ts";
import { ErrorBox, Field, NoteBox, buttonPrimary, inputClass } from "../components/ui.tsx";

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
            <p className="text-sm text-muted">Reset your password</p>
          </div>
        </div>
        {!token ? (
          <ErrorBox message="This reset link is missing its token. Open the link from your email again." />
        ) : done ? (
          <>
            <NoteBox message={done} />
            <Link
              to="/auth/login"
              className="mt-4 inline-block text-sm text-accent-text hover:underline"
            >
              Back to sign-in
            </Link>
          </>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-4">
            <ErrorBox message={error} />
            <Field label="New password" hint="At least 8 characters.">
              <input
                className={inputClass}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                minLength={8}
                required
              />
            </Field>
            <Field label="Repeat new password">
              <input
                className={inputClass}
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                minLength={8}
                required
              />
            </Field>
            <button type="submit" disabled={busy} className={buttonPrimary}>
              {busy ? "Resetting…" : "Reset password"}
            </button>
          </form>
        )}
      </motion.div>
    </div>
  );
}
