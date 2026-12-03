import { createMMKV } from 'react-native-mmkv';

/**
 * Persisted archive index (KR-9 companion, 2026-12-02).
 *
 * The sessions store is memory-only (rebuilt by fullSync on every app start),
 * and the :8642 listing EXCLUDES archived sessions in every param variant
 * (wire-verified 2026-12-02). Without this index, a phone-archived session
 * vanishes from the app the moment the process dies — the "Archived: on"
 * toggle could only ever show what happened to still be in memory.
 *
 * Scope: sessions archived FROM THE PHONE. Desktop-archived sessions are
 * never visible to the :8642 wire at all (gateway gap — see
 * gateway-feature-gaps.md Gap 1 sibling note).
 */
const mmkv = createMMKV({ id: 'kerykos-archive-index' });

export interface ArchivedSessionStub {
  id: string;
  title: string;
  model: string;
  source: string;
  last_active: number;
}

type Index = Record<string, ArchivedSessionStub>; // keyed by session id

function read(gatewayId: string): Index {
  try {
    return JSON.parse(mmkv.getString(`arch_${gatewayId}`) ?? '{}') as Index;
  } catch {
    return {};
  }
}

function write(gatewayId: string, index: Index): void {
  mmkv.set(`arch_${gatewayId}`, JSON.stringify(index));
}

export function getArchiveIndex(gatewayId: string): ArchivedSessionStub[] {
  return Object.values(read(gatewayId));
}

export function getArchivedIds(gatewayId: string): Set<string> {
  return new Set(Object.keys(read(gatewayId)));
}

export function addArchived(
  gatewayId: string,
  stub: ArchivedSessionStub,
): void {
  const index = read(gatewayId);
  index[stub.id] = stub;
  write(gatewayId, index);
}

export function removeArchived(gatewayId: string, id: string): void {
  const index = read(gatewayId);
  delete index[id];
  write(gatewayId, index);
}

/** Test/diagnostic reset. */
export function clearArchiveIndex(gatewayId: string): void {
  mmkv.remove(`arch_${gatewayId}`);
}
