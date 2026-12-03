"""Batch 4 backfill: derive incidents from existing check history.

Replays every project's checks in time order through the same
incidents.evaluate() the live poller uses, so history and live
behaviour can never disagree. Idempotent per project: a project
that already has incident rows is skipped (rerunning after live
incidents exist must not duplicate them).

Usage (backend dir):  python -m scripts.backfill_incidents
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import incidents  # noqa: E402
from app.db import SessionLocal  # noqa: E402
from app.models import Check, Incident, Project  # noqa: E402


def main() -> None:
    with SessionLocal() as db:
        projects = db.query(Project).order_by(Project.id).all()
        total = 0
        for project in projects:
            if project.local_only:
                # Round 5 doctrine: a local-only project's old failed
                # checks are noise, not outages. Never derive
                # incidents from them.
                print(f"project {project.id} ({project.slug}): "
                      "skip, local-only")
                continue
            existing = (db.query(Incident)
                        .filter_by(project_id=project.id).count())
            if existing:
                print(f"project {project.id} ({project.slug}): "
                      f"skip, {existing} incident(s) already present")
                continue
            checks = (db.query(Check)
                      .filter_by(project_id=project.id)
                      .order_by(Check.checked_at.asc(), Check.id.asc())
                      .all())
            made = 0
            for check in checks:
                before = (db.query(Incident)
                          .filter_by(project_id=project.id).count())
                incidents.evaluate(db, project, check)
                db.flush()
                after = (db.query(Incident)
                         .filter_by(project_id=project.id).count())
                made += after - before
            db.commit()
            total += made
            print(f"project {project.id} ({project.slug}): "
                  f"{len(checks)} checks replayed, {made} incident(s)")
        print(f"done: {total} incident(s) derived")


if __name__ == "__main__":
    main()
