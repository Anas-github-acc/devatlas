/* Honest placeholder for nav destinations that do not exist yet
 * (redesign round 2 sidebar). A sidebar link must never pretend to
 * work: each page says plainly what it will be and which batch
 * builds it, and links back to the Overview where the data already
 * lives. */
import { Link } from "react-router-dom";
import { buttonPrimary } from "../components/ui.tsx";

const COPY = {
  projects: {
    title: "Projects",
    body: "The full projects list — search, filter and per-project detail with the response-time graph — lands in Batch 6. Every project already lives on the Overview, with live status, uptime and sparklines.",
    batch: "Batch 6",
  },
  incidents: {
    title: "Incidents",
    body: "Incidents open automatically when a project goes down and close when it recovers — with a banner, history and a daily summary. That is Batch 4, the next build after this Overview.",
    batch: "Batch 4",
  },
} as const;

export default function Soon({ kind }: { kind: keyof typeof COPY }) {
  const copy = COPY[kind];
  return (
    <div className="glass mx-auto max-w-xl rounded-xl p-8 text-center">
      <p className="text-xs font-medium tracking-wide text-accent-text uppercase">
        Coming in {copy.batch}
      </p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
        {copy.title}
      </h1>
      <p className="mt-2 text-sm text-muted">{copy.body}</p>
      <Link to="/" className={`mt-6 inline-block ${buttonPrimary}`}>
        Back to Overview
      </Link>
    </div>
  );
}
