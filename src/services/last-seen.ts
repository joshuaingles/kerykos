import { createMMKV } from 'react-native-mmkv';

/**
 * Per-session "last seen message_count" (KR-9 sibling, 2026-12-02).
 *
 * Powers the new-activity indicator: a session is "new" when the wire's
 * message_count exceeds the count stored here. Counts land here from two
 * places:
 *  - Chat open (reading a session = catching up on it)
 *  - Full-sync baseline seeding (a session never opened before starts
 *    SEEN at its current count — otherwise every old desktop session
 *    badges as unread on day one)
 *
 * The sessions store is memory-only; this index is MMKV-persisted so the
 * baseline survives relaunches.
 */
const mmkv = createMMKV({ id: 'kerykos-last-seen' });

type LastSeenMap = Record<string, number>; // sessionId -> message_count

function read(gatewayId: string): LastSeenMap {
  try {
    return JSON.parse(mmkv.getString(`seen_${gatewayId}`) ?? '{}') as LastSeenMap;
  } catch {
    return {};
  }
}

function write(gatewayId: string, map: LastSeenMap): void {
  mmkv.set(`seen_${gatewayId}`, JSON.stringify(map));
}

/** Current last-seen count, or undefined when the session was never seen. */
export function getLastSeen(gatewayId: string, sessionId: string): number | undefined {
  return read(gatewayId)[sessionId];
}

/** Record that the user has seen the session up to `count` messages. */
export function setLastSeen(gatewayId: string, sessionId: string, count: number): void {
  if (!Number.isFinite(count) || count < 0) return;
  const map = read(gatewayId);
  if (map[sessionId] === count) return; // avoid MMKV writes on every render
  map[sessionId] = count;
  write(gatewayId, map);
}

/** Baseline seeding: sessions never seen start SEEN at their current count. */
export function seedBaseline(
  gatewayId: string,
  sessions: { id: string; message_count: number }[],
): void {
  const map = read(gatewayId);
  let dirty = false;
  for (const s of sessions) {
    if (map[s.id] === undefined && Number.isFinite(s.message_count)) {
      map[s.id] = s.message_count;
      dirty = true;
    }
  }
  if (dirty) write(gatewayId, map);
}

/** True when the wire reports more messages than the stored last-seen. */
export function hasNewActivity(
  gatewayId: string,
  sessionId: string,
  wireCount: number,
): boolean {
  if (!Number.isFinite(wireCount)) return false;
  const seen = getLastSeen(gatewayId, sessionId);
  if (seen === undefined) return false; // never-seen rows are baseline-seeded at sync
  return wireCount > seen;
}

/** Test/diagnostic reset. */
export function clearLastSeen(gatewayId: string): void {
  mmkv.remove(`seen_${gatewayId}`);
}
