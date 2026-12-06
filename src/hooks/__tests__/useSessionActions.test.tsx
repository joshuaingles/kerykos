/**
 * Phase 2b — togglePin (PR-3): optimistic set → PATCH → rollback + rethrow
 * on failure. The api object is a hand-rolled mock (no fetch).
 */
import { renderHook, act } from '@testing-library/react-native';
import { useSessionActions, type SessionActionsApi } from '../useSessionActions';
import { useSessionsStore, deriveSessionRow } from '@/store/sessions';
import { makeSession, resetMMKV } from '@/test/helpers';
import type { SessionResponse } from '@/services/gateway-api';

const GW = 'gw1';

function makeApi(): SessionActionsApi & { pinSession: jest.Mock } {
  return {
    createSession: jest.fn(),
    renameSession: jest.fn(),
    deleteSession: jest.fn(),
    forkSession: jest.fn(),
    pinSession: jest.fn(),
    setSessionArchived: jest.fn(),
  };
}

function seedRow(id: string, pinned = false): void {
  const row = deriveSessionRow(makeSession({ id, pinned }));
  useSessionsStore.setState({
    sessions: new Map([[GW, new Map([[id, row]])]]),
    lastSyncWatermark: new Map([[GW, row.last_active]]),
    loading: false,
    error: null,
    showArchived: false,
  });
}

describe('useSessionActions.togglePin (Phase 2b — PR-3 optimistic-then-honest)', () => {
  beforeEach(() => {
    resetMMKV();
    useSessionsStore.setState({
      sessions: new Map(),
      lastSyncWatermark: new Map(),
      loading: false,
      error: null,
      showArchived: false,
    });
  });

  it('optimistic set: store row shows pinned=true before PATCH resolves', async () => {
    seedRow('s1');
    let resolvePin!: (v: SessionResponse) => void;
    const api = makeApi();
    api.pinSession.mockImplementation(() => new Promise<SessionResponse>((res) => { resolvePin = res; }));

    const { result } = await renderHook(() => useSessionActions(GW, api));

    let pending!: Promise<unknown>;
    await act(async () => { pending = result.current.togglePin('s1', true); });

    const optimistic = useSessionsStore.getState().getSessionById(GW, 's1');
    expect(optimistic!.pinned).toBe(true);
    expect(api.pinSession).toHaveBeenCalledWith('s1', true);

    await act(async () => {
      resolvePin(deriveSessionRow(makeSession({ id: 's1', pinned: true })));
      await pending;
    });

    expect(useSessionsStore.getState().getSessionById(GW, 's1')!.pinned).toBe(true);
  });

  it('PATCH success upserts the server row', async () => {
    seedRow('s1');
    const api = makeApi();
    api.pinSession.mockResolvedValue(deriveSessionRow(makeSession({ id: 's1', pinned: true, title: 'Server Says' })));

    const { result } = await renderHook(() => useSessionActions(GW, api));
    await act(async () => { await result.current.togglePin('s1', true); });

    const row = useSessionsStore.getState().getSessionById(GW, 's1');
    expect(row!.pinned).toBe(true);
    expect(row!.title).toBe('Server Says');
  });

  it('PATCH failure rolls back to the previous row and rethrows', async () => {
    seedRow('s1');
    let rejectPin!: (e: unknown) => void;
    const api = makeApi();
    api.pinSession.mockImplementation(() => new Promise<SessionResponse>((_res, rej) => { rejectPin = rej; }));

    const { result } = await renderHook(() => useSessionActions(GW, api));

    let pending!: Promise<unknown>;
    await act(async () => { pending = result.current.togglePin('s1', true); });
    expect(useSessionsStore.getState().getSessionById(GW, 's1')!.pinned).toBe(true);

    await act(async () => {
      rejectPin(new Error('gateway rejected'));
      await expect(pending).rejects.toThrow('gateway rejected');
    });

    expect(useSessionsStore.getState().getSessionById(GW, 's1')!.pinned).toBe(false);
  });

  it('unpin clears the flag after PATCH resolves', async () => {
    seedRow('s1', true);
    const api = makeApi();
    api.pinSession.mockResolvedValue(deriveSessionRow(makeSession({ id: 's1', pinned: false })));

    const { result } = await renderHook(() => useSessionActions(GW, api));
    await act(async () => { await result.current.togglePin('s1', false); });

    expect(useSessionsStore.getState().getSessionById(GW, 's1')!.pinned).toBe(false);
  });
});
