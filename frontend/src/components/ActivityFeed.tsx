/* Recent-activity feed (Overview redesign, Fama style) — the latest
 * check event per project, newest first, straight from the overview
 * payload (Batch 2 poller data). No invented events: a project with
 * no checks simply has no row. Rows reveal blur-to-sharp, staggered
 * (FleetFlow reel style); transform/opacity/blur only. With
 * prefers-reduced-motion the rows appear instantly. */
import { motion, useReducedMotion } from "framer-motion";
import type { ProjectStatus } from "../lib/client.ts";
import {
  displayStatus,
  formatRelative,
  formatResponseMs,
} from "../lib/status.ts";

const feedContainer = {
  hidden: {},
  show: { transition: { staggerChildren: 0.06 } },
};

const feedRow = {
  hidden: { opacity: 0, filter: "blur(6px)", y: 6 },
  show: { opacity: 1, filter: "blur(0px)", y: 0 },
};

export default function ActivityFeed({ items }: { items: ProjectStatus[] }) {
  const reduce = useReducedMotion();
  const events = items
    .filter((ps) => ps.latest_check !== null)
    .sort((a, b) => {
      const atA = a.latest_check?.checked_at ?? "";
      const atB = b.latest_check?.checked_at ?? "";
      return atB.localeCompare(atA);
    })
    .slice(0, 8);

  return (
    <section aria-label="Recent activity" className="glass rounded-xl p-5">
      <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
        Recent activity
      </h2>
      <p className="mt-0.5 text-xs text-muted">
        Latest checks across your atlas
      </p>
      {events.length === 0 ? (
        <p className="mt-4 text-sm text-muted">No checks yet</p>
      ) : (
        <motion.ul
          variants={feedContainer}
          initial={reduce ? false : "hidden"}
          animate="show"
          className="mt-4 space-y-3"
        >
          {events.map((ps) => {
            const meta = displayStatus(ps);
            const latest = ps.latest_check!;
            return (
              <motion.li
                key={ps.project.id}
                variants={feedRow}
                transition={{ duration: 0.3, ease: "easeOut" }}
                className="flex items-start gap-3"
              >
                <span
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${meta.dot}`}
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-ink">
                    {ps.project.name}
                  </p>
                  {/* Data line in mono — status, response and time are
                      measurements, not prose. */}
                  <p className="font-mono text-xs text-muted">
                    {meta.label} · {formatResponseMs(latest.response_ms)} ·{" "}
                    {formatRelative(latest.checked_at)}
                  </p>
                  {latest.note ? (
                    <p
                      className="truncate text-xs text-muted"
                      title={latest.note}
                    >
                      {latest.note}
                    </p>
                  ) : null}
                </div>
              </motion.li>
            );
          })}
        </motion.ul>
      )}
    </section>
  );
}
