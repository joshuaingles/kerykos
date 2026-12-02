import { useCallback } from 'react';
import { useSessionsStore } from '@/store/sessions';
import type { SessionRow } from '@/store/sessions';
import type { GatewayAPI } from '@/services/gateway-api';
import { addArchived, removeArchived } from '@/services/archive-index';

export type SessionActionsApi = Pick<
  GatewayAPI,
  'createSession' | 'renameSession' | 'deleteSession' | 'forkSession' | 'pinSession' | 'setSessionArchived'
>;

/**
 * Sessions CRUD (KR-7). The api comes from the composition root
 * (useGatewayAPISafe) — never constructed inline (NFR-6). Null api (unpaired
 * / unknown gateway) surfaces as a thrown error on action invocation, exactly
 * like the previous store-helper path.
 */
export function useSessionActions(gatewayId: string, api: SessionActionsApi | null) {
  const upsertSessions = useSessionsStore((s) => s.upsertSessions);
  const removeSession = useSessionsStore((s) => s.removeSession);
  const updateWatermark = useSessionsStore((s) => s.updateWatermark);
  const wipeGateway = useSessionsStore((s) => s.wipeGateway);

  const requireApi = useCallback((): SessionActionsApi => {
    if (!api) throw new Error(`Gateway ${gatewayId} not found`);
    return api;
  }, [api, gatewayId]);

  const createSession = useCallback(async (title?: string) => {
    const session = await requireApi().createSession(title);
    upsertSessions(gatewayId, [session]);
    updateWatermark(gatewayId, session.last_active);
    return session;
  }, [requireApi, upsertSessions, updateWatermark, gatewayId]);

  const renameSession = useCallback(async (sessionId: string, title: string) => {
    // Optimistic update: update local immediately, reconcile on next sync
    const existing = useSessionsStore.getState().getSessionById(gatewayId, sessionId);
    if (existing) {
      upsertSessions(gatewayId, [{ ...existing, title }]);
    }
    await requireApi().renameSession(sessionId, title);
  }, [requireApi, upsertSessions, gatewayId]);

  const deleteSession = useCallback(async (sessionId: string) => {
    await requireApi().deleteSession(sessionId);
    removeSession(gatewayId, sessionId);
  }, [requireApi, removeSession, gatewayId]);

  const forkSession = useCallback(async (sessionId: string) => {
    const forked = await requireApi().forkSession(sessionId);
    upsertSessions(gatewayId, [forked]);
    updateWatermark(gatewayId, forked.last_active);
    return forked;
  }, [requireApi, upsertSessions, updateWatermark, gatewayId]);

  /**
   * PR-3: optimistic pin/unpin — local reorder immediately, server PATCH
   * reconciles; on failure the previous row is restored and the error
   * rethrown for the caller to toast.
   */
  const togglePin = useCallback(async (sessionId: string, pinned: boolean) => {
    const previous = useSessionsStore.getState().getSessionById(gatewayId, sessionId);
    // Optimistic: scoped update before the PATCH (last-write-wins on
    // last_active still applies — merged like every other upsert).
    if (previous) {
      const optimistic: SessionRow = { ...previous, pinned };
      upsertSessions(gatewayId, [optimistic]);
    }
    try {
      const updated = await requireApi().pinSession(sessionId, pinned);
      upsertSessions(gatewayId, [updated]);
    } catch (err) {
      // Rollback to the pre-toggle row so the list stays honest.
      if (previous) upsertSessions(gatewayId, [previous]);
      throw err;
    }
  }, [requireApi, upsertSessions, gatewayId]);

  // KR-9 companion: archive/unarchive — optimistic like pin, rollback on
  // failure. Archived rows drop out of the main list (getVisibleSessions
  // filters on showArchived) and reappear under the Archived: on toggle.
  const toggleArchive = useCallback(async (sessionId: string, archived: boolean) => {
    const previous = useSessionsStore.getState().getSessionById(gatewayId, sessionId);
    if (previous) {
      const optimistic: SessionRow = { ...previous, archived };
      upsertSessions(gatewayId, [optimistic]);
    }
    try {
      const updated = await requireApi().setSessionArchived(sessionId, archived);
      upsertSessions(gatewayId, [updated]);
      // Persisted archive index: the store is memory-only and the wire never
      // returns archived rows — without this the archived view dies on relaunch.
      if (archived) {
        addArchived(gatewayId, {
          id: updated.id,
          title: updated.title ?? '',
          model: updated.model ?? '',
          source: updated.source ?? '',
          last_active: updated.last_active ?? previous?.last_active ?? 0,
        });
      } else {
        removeArchived(gatewayId, sessionId);
      }
    } catch (err) {
      // Rollback to the pre-toggle row so the list stays honest.
      if (previous) upsertSessions(gatewayId, [previous]);
      throw err;
    }
  }, [requireApi, upsertSessions, gatewayId]);

  return { createSession, renameSession, deleteSession, forkSession, togglePin, toggleArchive, wipeGateway };
}
