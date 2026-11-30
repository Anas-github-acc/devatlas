/* Shared form primitives — one look for every page. Solid colours,
 * normal type, no decoration. */
import type { ReactNode } from "react";

export const inputClass =
  "w-full rounded-md border border-line bg-navy px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none";

export const buttonPrimary =
  "rounded-md bg-accent px-4 py-2 text-sm font-medium text-navy hover:opacity-90 disabled:opacity-50";

export const buttonSecondary =
  "rounded-md border border-line bg-panel px-4 py-2 text-sm text-ink hover:bg-panel-2 disabled:opacity-50";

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
    <p className="rounded-md border border-line bg-panel px-3 py-2 text-sm text-muted">
      {message}
    </p>
  );
}
