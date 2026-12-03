/** mergeMessages — tail-refresh semantics (dedupe by id, chronological sort,
 *  store-version-wins on collision so streaming bubbles survive). */
import { useChatStore, type ChatMessage } from '../chat';

const msg = (id: string, ts: number, content = id): ChatMessage => ({
  id,
  role: 'assistant',
  content,
  timestamp: ts,
  isStreaming: false,
});

describe('chat store mergeMessages', () => {
  beforeEach(() => {
    useChatStore.setState({ messagesBySession: new Map() });
  });

  it('appends only ids not already present, keeping chronological order', () => {
    const s = 'sess';
    useChatStore.getState().hydrateMessages(s, [msg('a', 2000), msg('b', 1000)]); // unsorted on purpose
    useChatStore.getState().mergeMessages(s, [
      msg('a', 2000),   // duplicate → dropped
      msg('c', 3000),   // new
      msg('b', 1000),   // duplicate → dropped
    ]);
    const rows = useChatStore.getState().getMessages(s);
    expect(rows.map((m) => m.id)).toEqual(['b', 'a', 'c']); // sorted by ts
  });

  it('store version wins on id collision (streaming bubble not clobbered)', () => {
    const s = 'sess';
    useChatStore.setState({ messagesBySession: new Map() });
    useChatStore.getState().hydrateMessages(s, [msg('live', 1000, 'partial…')]);
    useChatStore.getState().mergeMessages(s, [msg('live', 1000, 'full history text')]);
    const rows = useChatStore.getState().getMessages(s);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.content).toBe('partial…');
  });

  it('no-op when the tail has nothing new', () => {
    const s = 'sess';
    useChatStore.getState().hydrateMessages(s, [msg('a', 1000)]);
    const before = useChatStore.getState().getMessages(s);
    useChatStore.getState().mergeMessages(s, [msg('a', 1000)]);
    expect(useChatStore.getState().getMessages(s)).toBe(before); // same array ref
  });
});
