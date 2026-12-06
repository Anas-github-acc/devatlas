import { useEffect, useState, type FormEvent } from "react";
import { motion } from "framer-motion";
import { QRCodeSVG } from "qrcode.react";
import { ApiError, authApi } from "../lib/client.ts";
import { useAuth } from "../lib/auth.tsx";
import { ErrorBox, Field, NoteBox, buttonPrimary, buttonSecondary, inputClass } from "../components/ui.tsx";
import LocalAgentSection from "../components/settings/LocalAgentSection.tsx";
import MonitoringSection from "../components/settings/MonitoringSection.tsx";

export default function Settings() {
  const { user, logout } = useAuth();
  const [totpEnabled, setTotpEnabled] = useState<boolean | null>(null);

  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const [pwErr, setPwErr] = useState<string | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  const [setupPw, setSetupPw] = useState("");
  const [setup, setSetup] = useState<{ provisioning_uri: string; secret: string } | null>(null);
  const [enableCode, setEnableCode] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [totpErr, setTotpErr] = useState<string | null>(null);
  const [totpMsg, setTotpMsg] = useState<string | null>(null);
  const [totpBusy, setTotpBusy] = useState(false);

  useEffect(() => {
    authApi
      .totpStatus()
      .then((s) => setTotpEnabled(s.totp_enabled))
      .catch(() => setTotpEnabled(false));
  }, []);

  const changePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwErr(null);
    setPwMsg(null);
    setPwBusy(true);
    try {
      const res = await authApi.changePassword(currentPw, newPw);
      setPwMsg(res.message);
      setCurrentPw("");
      setNewPw("");
    } catch (err) {
      setPwErr(err instanceof ApiError ? err.message : "Could not change password");
    } finally {
      setPwBusy(false);
    }
  };

  const startSetup = async (e: FormEvent) => {
    e.preventDefault();
    setTotpErr(null);
    setTotpBusy(true);
    try {
      setSetup(await authApi.totpSetup(setupPw));
    } catch (err) {
      setTotpErr(err instanceof ApiError ? err.message : "Could not start 2FA setup");
    } finally {
      setTotpBusy(false);
    }
  };

  const enableTotp = async (e: FormEvent) => {
    e.preventDefault();
    setTotpErr(null);
    setTotpBusy(true);
    try {
      const res = await authApi.totpEnable(enableCode);
      setBackupCodes(res.backup_codes);
      setTotpEnabled(true);
      setSetup(null);
      setSetupPw("");
      setEnableCode("");
      setTotpMsg("Two-factor authentication is on. Save the backup codes below — each works once.");
    } catch (err) {
      setTotpErr(err instanceof ApiError ? err.message : "Wrong code");
    } finally {
      setTotpBusy(false);
    }
  };

  const disableTotp = async (e: FormEvent) => {
    e.preventDefault();
    setTotpErr(null);
    setTotpBusy(true);
    try {
      await authApi.totpDisable(setupPw);
      setTotpEnabled(false);
      setSetupPw("");
      setTotpMsg("Two-factor authentication is off.");
    } catch (err) {
      setTotpErr(err instanceof ApiError ? err.message : "Could not disable 2FA");
    } finally {
      setTotpBusy(false);
    }
  };

  const regenerateCodes = async (e: FormEvent) => {
    e.preventDefault();
    setTotpErr(null);
    setTotpBusy(true);
    try {
      const res = await authApi.totpRegenerateCodes(setupPw);
      setBackupCodes(res.backup_codes);
      setSetupPw("");
      setTotpMsg("New backup codes generated — the old ones no longer work.");
    } catch (err) {
      setTotpErr(err instanceof ApiError ? err.message : "Could not generate codes");
    } finally {
      setTotpBusy(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="max-w-2xl"
    >
      <h1 className="mb-6 text-2xl font-semibold tracking-tight text-ink">
        Settings
      </h1>
      <p className="mb-6 text-sm text-muted">
        Signed in as <span className="text-ink">{user?.email}</span>
      </p>

      <section className="mb-6 rounded-lg border border-line bg-raised p-6">
        <h2 className="mb-4 text-base font-medium text-ink">Change password</h2>
        <form onSubmit={changePassword} className="flex flex-col gap-4">
          <ErrorBox message={pwErr} />
          <NoteBox message={pwMsg} />
          <Field label="Current password">
            <input
              className={inputClass}
              type="password"
              value={currentPw}
              onChange={(e) => setCurrentPw(e.target.value)}
              autoComplete="current-password"
              required
            />
          </Field>
          <Field label="New password" hint="At least 8 characters. Changing your password signs you out everywhere else.">
            <input
              className={inputClass}
              type="password"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              autoComplete="new-password"
              minLength={8}
              required
            />
          </Field>
          <div>
            <button type="submit" disabled={pwBusy} className={buttonPrimary}>
              {pwBusy ? "Changing…" : "Change password"}
            </button>
          </div>
        </form>
      </section>

      {/* Local agent (Batch 7) */}
      <LocalAgentSection />

      {/* Monitoring / flap-damping (Batch 8) */}
      <MonitoringSection />

      <section className="mb-6 rounded-lg border border-line bg-raised p-6">
        <h2 className="mb-2 text-base font-medium text-ink">
          Two-factor authentication
        </h2>
        <p className="mb-4 text-sm text-muted">
          {totpEnabled === null
            ? "Loading…"
            : totpEnabled
              ? "2FA is on — sign-in needs a code from your authenticator app."
              : "2FA is off. With an authenticator app, a stolen password alone cannot sign in as you."}
        </p>
        <ErrorBox message={totpErr} />
        <NoteBox message={totpMsg} />

        {backupCodes ? (
          <div className="mt-4">
            <p className="mb-2 text-sm font-medium text-ink">Backup codes — save these now</p>
            <ul className="grid grid-cols-2 gap-2 font-mono text-sm">
              {backupCodes.map((c) => (
                <li key={c} className="rounded border border-line bg-navy px-3 py-2">{c}</li>
              ))}
            </ul>
            <button
              type="button"
              className={`mt-4 ${buttonSecondary}`}
              onClick={() => setBackupCodes(null)}
            >
              I saved them
            </button>
          </div>
        ) : setup ? (
          <form onSubmit={enableTotp} className="mt-4 flex flex-col gap-4">
            <div className="flex flex-col items-start gap-4 sm:flex-row">
              <div className="rounded-md bg-white p-3">
                <QRCodeSVG value={setup.provisioning_uri} size={160} />
              </div>
              <div className="text-sm">
                <p className="text-muted">
                  Scan the code with your authenticator app, or enter the
                  secret manually:
                </p>
                <p className="mt-2 break-all rounded border border-line bg-navy px-3 py-2 font-mono text-ink">
                  {setup.secret}
                </p>
              </div>
            </div>
            <Field label="Code from your authenticator app">
              <input
                className={inputClass}
                value={enableCode}
                onChange={(e) => setEnableCode(e.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123456"
                required
              />
            </Field>
            <div>
              <button type="submit" disabled={totpBusy} className={buttonPrimary}>
                {totpBusy ? "Enabling…" : "Enable 2FA"}
              </button>
            </div>
          </form>
        ) : totpEnabled ? (
          <div className="flex flex-col gap-4">
            <form onSubmit={regenerateCodes} className="flex flex-col gap-4">
              <Field label="Password (to generate new backup codes)">
                <input
                  className={inputClass}
                  type="password"
                  value={setupPw}
                  onChange={(e) => setSetupPw(e.target.value)}
                  autoComplete="current-password"
                  required
                />
              </Field>
              <div>
                <button type="submit" disabled={totpBusy} className={buttonSecondary}>
                  Generate new backup codes
                </button>
              </div>
            </form>
            <form onSubmit={disableTotp} className="flex flex-col gap-4 border-t border-line pt-4">
              <Field label="Password (to turn 2FA off)">
                <input
                  className={inputClass}
                  type="password"
                  value={setupPw}
                  onChange={(e) => setSetupPw(e.target.value)}
                  autoComplete="current-password"
                  required
                />
              </Field>
              <div>
                <button type="submit" disabled={totpBusy} className={buttonSecondary}>
                  Turn off 2FA
                </button>
              </div>
            </form>
          </div>
        ) : (
          <form onSubmit={startSetup} className="flex flex-col gap-4">
            <Field label="Password (to start 2FA setup)">
              <input
                className={inputClass}
                type="password"
                value={setupPw}
                onChange={(e) => setSetupPw(e.target.value)}
                autoComplete="current-password"
                required
              />
            </Field>
            <div>
              <button type="submit" disabled={totpBusy} className={buttonPrimary}>
                {totpBusy ? "Starting…" : "Set up 2FA"}
              </button>
            </div>
          </form>
        )}
      </section>

      <section className="rounded-lg border border-line bg-raised p-6">
        <h2 className="mb-2 text-base font-medium text-ink">Sessions</h2>
        <p className="mb-4 text-sm text-muted">
          Sign out on every device, including this one.
        </p>
        <button
          type="button"
          className={buttonSecondary}
          onClick={async () => {
            await authApi.logoutAll();
            await logout();
          }}
        >
          Sign out everywhere
        </button>
      </section>
    </motion.div>
  );
}
