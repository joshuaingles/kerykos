import type { JobRecord } from './gateway-api';

/**
 * Phase 2b (PR-5) — Scheduled Jobs display formatting (read-only v1).
 */

/** Locale-aware human line for the job card. */
export function jobMetaLine(job: JobRecord): string {
  const kind = job.schedule?.kind ?? 'schedule';
  return `${kind} · ${job.enabled ? 'enabled' : 'paused'}`;
}

/** ISO with tz offset → local-time line; null → "no run scheduled". */
export function formatNextRunAt(iso: string | null): string {
  if (!iso) return 'no run scheduled';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
