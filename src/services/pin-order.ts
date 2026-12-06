import { getSetting, setSetting } from './storage';
import type { SessionRow } from '@/store/sessions';

/**
 * Phase 2b (PR-3) — hand-picked pin order, persisted per gateway in MMKV
 * (`pin_order_<gatewayId>`), mirroring desktop's localStorage approach.
 * Applied on render: server-pinned rows first in hand-picked order, then
 * any pinned rows not yet in the order list (fresh install / sparse page)
 * in server-recency order — never blank.
 */

export function pinOrderKey(gatewayId: string): string {
  return `pin_order_${gatewayId}`;
}

/** Read the persisted hand-picked order for a gateway (may reference unknown ids). */
export function getPinOrder(gatewayId: string): string[] {
  return getSetting<string[]>(pinOrderKey(gatewayId), []);
}

/** Persist the hand-picked order for a gateway. */
export function setPinOrder(gatewayId: string, order: string[]): void {
  setSetting(pinOrderKey(gatewayId), order);
}

/** Prepend a newly pinned session id (pin-to-top semantics). */
export function prependPinOrder(gatewayId: string, sessionId: string): string[] {
  const order = getPinOrder(gatewayId).filter(id => id !== sessionId);
  const next = [sessionId, ...order];
  setPinOrder(gatewayId, next);
  return next;
}

/** Swap a pinned row one position in the hand-picked order. */
export function movePinOrder(gatewayId: string, sessionId: string, delta: -1 | 1): string[] {
  const order = [...getPinOrder(gatewayId)];
  const idx = order.indexOf(sessionId);
  if (idx === -1) return order;
  const target = idx + delta;
  if (target < 0 || target >= order.length) return order;
  [order[idx], order[target]] = [order[target]!, order[idx]!];
  setPinOrder(gatewayId, order);
  return order;
}

/** Remove an id when its pin is cleared. */
export function removeFromPinOrder(gatewayId: string, sessionId: string): string[] {
  const next = getPinOrder(gatewayId).filter(id => id !== sessionId);
  setPinOrder(gatewayId, next);
  return next;
}

/**
 * Apply the hand-picked order to a set of server-pinned rows: ordered ids
 * first (in list order), remaining pinned rows (not in the order list)
 * appended in server-recency order. Order entries without a matching row
 * are ignored — the render never blanks.
 */
export function orderPinnedRows(pinned: SessionRow[], order: string[]): SessionRow[] {
  if (order.length === 0) {
    return [...pinned].sort((a, b) => b.last_active - a.last_active);
  }
  const byId = new Map(pinned.map(s => [s.id, s]));
  const ordered: SessionRow[] = [];
  const seen = new Set<string>();
  for (const id of order) {
    const row = byId.get(id);
    if (row) {
      ordered.push(row);
      seen.add(id);
    }
  }
  const rest = pinned
    .filter(s => !seen.has(s.id))
    .sort((a, b) => b.last_active - a.last_active);
  return [...ordered, ...rest];
}

// === Phase 2b (PR-4) — collapsible messaging-group open state, per gateway ===

export function messagingOpenKey(gatewayId: string): string {
  return `messaging_open_${gatewayId}`;
}

export function getMessagingOpen(gatewayId: string): Record<string, boolean> {
  return getSetting<Record<string, boolean>>(messagingOpenKey(gatewayId), {});
}

export function setMessagingOpen(gatewayId: string, source: string, open: boolean): void {
  const next = { ...getMessagingOpen(gatewayId), [source]: open };
  setSetting(messagingOpenKey(gatewayId), next);
}
