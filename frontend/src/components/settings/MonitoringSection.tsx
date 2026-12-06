import { useCallback, useEffect, useState } from "react";
import {
  ApiError,
  monitoringApi,
  type MonitoringSettings,
} from "../../lib/client.ts";
import { ErrorBox, Field, NoteBox, inputClass } from "../ui.tsx";

/* Batch 8 — flap-damping settings.
 *
 * Opt-in hysteresis: with damping on, a status group (ok / slow /
 * down) must persist for N consecutive checks before badges,
 * overview buckets and Activity transitions treat it as real.
 * A service answering 1.9 s / 2.1 s / 1.9 s around the 2 s slow
 * threshold stops flip-flopping. Incidents are unaffected (they
 * were already run-based). Default off — nothing changes until
 * Khalid flips it.
 */

export default function MonitoringSection() {
  const [settings, setSettings] = useState<MonitoringSettings | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setSettings(await monitoringApi.get());
    } catch (e) {
      setErr(
        e instanceof ApiError ? e.message : "Could not load monitoring settings",
      );
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (next: MonitoringSettings) => {
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      const saved = await monitoringApi.put(next);
      setSettings(saved);
      setMsg(
        saved.flap_damping_enabled
          ? `Flap-damping on — a status must hold for ${saved.flap_confirm_checks} consecutive checks before it counts.`
          : "Flap-damping off — badges follow the latest check, as before.",
      );
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not save settings");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mb-6 rounded-lg border border-line bg-raised p-6">
      <h2 className="mb-2 text-base font-medium text-ink">Monitoring</h2>
      <p className="mb-4 text-sm text-muted">
        A service answering right at the slow threshold (1.9 s, then
        2.1 s, then 1.9 s) flips its badge every check and fills
        Activity with noise. Flap-damping requires a status to hold
        for several consecutive checks before DevAtlas treats it as
        real. Incidents already work this way and are unaffected.
      </p>
      <ErrorBox message={err} />
      <NoteBox message={msg} />
      {settings === null ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : (
        <div className="flex flex-col gap-4">
          <label className="flex cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[#5e6ad2]"
              checked={settings.flap_damping_enabled}
              disabled={busy}
              onChange={(e) =>
                void save({ ...settings, flap_damping_enabled: e.target.checked })
              }
            />
            <span className="text-sm text-ink">
              Flap-damping{" "}
              <span className="text-muted">
                — badges, buckets and Activity follow the confirmed status
              </span>
            </span>
          </label>
          <div className="max-w-xs">
            <Field
              label="Confirm after (consecutive checks)"
              hint="2 is a good default. At a 2-minute interval, 3 means ~6 minutes before a flip counts."
            >
              <select
                className={inputClass}
                value={settings.flap_confirm_checks}
                disabled={busy || !settings.flap_damping_enabled}
                onChange={(e) =>
                  void save({
                    ...settings,
                    flap_confirm_checks: Number(e.target.value),
                  })
                }
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n} check{n === 1 ? "" : "s"}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <p className="text-sm text-muted">
            {settings.flap_damping_enabled
              ? `Currently on: a group must persist ${settings.flap_confirm_checks} checks. The latest measured response still shows on every card — only the status label waits for confirmation.`
              : "Currently off: the latest check decides every badge, exactly as before Batch 8."}
          </p>
        </div>
      )}
    </section>
  );
}
