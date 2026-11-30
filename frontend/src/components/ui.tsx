/* Shared form primitives — one look for every page. Solid colours,
 * normal type, no decoration. Round 3: ONE primary action per view.
 * Round 4: the primary button is the indigo fill #5E6AD2 (white text
 * ~4.7:1); its hover is deepened indigo #4F58B8 (~5.4:1) — the Linear
 * hover token #828FFF is bright indigo text on dark, not a fill, since
 * white text on it would be ~3.4:1. The secondary is a ghost, not a
 * second filled button. Both carry a visible focus ring. */
import type { ReactNode } from "react";

export const inputClass =
  "w-full rounded-md border border-line bg-navy px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent-bright focus:outline-none";

export const buttonPrimary =
  "rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-ink hover:bg-accent-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-bright disabled:opacity-50";

export const buttonSecondary =
  "rounded-md border border-line bg-white/[0.03] px-4 py-2 text-sm font-medium text-ink hover:bg-white/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-bright disabled:opacity-50";

export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-ink">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

export function ErrorBox({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p className="rounded-md border border-red-900 bg-red-950 px-3 py-2 text-sm text-red-200">
      {message}
    </p>
  );
}

export function NoteBox({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p className="rounded-md border border-line bg-raised px-3 py-2 text-sm text-muted">
      {message}
    </p>
  );
}
