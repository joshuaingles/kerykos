/**
 * §3.1 ChatComposer — desktop-modeled state machine (2026-11-30 pass).
 *
 * Row 1 = context pills (model read-only; reasoning hidden until a wire
 * source exists; queued count). Row 2 = attach + input + primary that
 * morphs: Send (idle) / Stop (running) / Queue (running, halt unsupported),
 * with Steer/Queue ghosts for typed text mid-run. Draft persistence is
 * KR-16 (MMKV backend, debounced 500ms); images KR-17 (idle only).
 */
import { fireEvent, act } from '@testing-library/react-native';
import { renderThemeProvider, resetMMKV } from '@/test/helpers';
import { ChatComposer } from '@/components/ChatComposer';
import { pickImageForChat as pickImageForChatModule } from '@/services/image-picker';
import { promptQueue } from '@/services/prompt-queue';
import { saveDraft, loadDraft } from '@/services/drafts';

// The composer consumes pickImageForChat(image-picker) — a module mock keeps
// the native expo-media machinery out of the render tree (§0 mock table).
jest.mock('@/services/image-picker', () => ({
  pickImageForChat: jest.fn(),
  formatImageContent: jest.fn(),
}));

const pickImageForChat = pickImageForChatModule as unknown as jest.Mock;

const SESSION = 'sess_1';
const DATA_URL = `data:image/png;base64,${'Q'.repeat(40)}`;

interface ComposerCtrls {
  activeRun?: boolean;
  steerSupported?: boolean;
  modelSupportsVision?: boolean | null;
  model?: string | null;
}

type Screen = Awaited<ReturnType<typeof renderThemeProvider>>;

/** The controlled TextInput value — read straight off the host element. */
function inputValue(screen: Screen): string | null | undefined {
  const input = screen.getByPlaceholderText(/Message|Steer the run|Run active/) as unknown as {
    props: { value?: string | null };
  };
  return input.props.value;
}

describe('§3.1 ChatComposer (desktop-modeled morphing primary)', () => {
  let onSend: jest.Mock;
  let onSteer: jest.Mock;
  let onHalt: jest.Mock;
  let onSendImage: jest.Mock;

  beforeEach(() => {
    resetMMKV(); // drafts store clears with all fake MMKV instances
    promptQueue.clear(SESSION);
    onSend = jest.fn();
    onSteer = jest.fn();
    onHalt = jest.fn();
    onSendImage = jest.fn();
  });

  afterEach(() => {
    promptQueue.clear(SESSION);
  });

  const compose = (ctrls: ComposerCtrls = {}): Promise<Screen> =>
    renderThemeProvider(
      <ChatComposer
        sessionId={SESSION}
        activeRun={ctrls.activeRun ?? false}
        steerSupported={ctrls.steerSupported}
        modelSupportsVision={ctrls.modelSupportsVision}
        model={ctrls.model}
        onSend={onSend}
        onSteer={onSteer}
        onHalt={onHalt}
        onSendImage={onSendImage}
      />,
    );

  describe('idle', () => {
    it('empty + no image → primary disabled; press is swallowed', async () => {
      const screen = await compose();

      const send = screen.getByLabelText('Send message');
      await act(async () => {
        await fireEvent.press(send);
      }); // disabled Pressable must swallow the press

      expect(onSend).not.toHaveBeenCalled();
      expect(onSteer).not.toHaveBeenCalled();
      expect(onHalt).not.toHaveBeenCalled();
      expect(onSendImage).not.toHaveBeenCalled();
    });

    it('send → onSend(trimmed), composer cleared (§3.1 test 1)', async () => {
      const screen = await compose();

      await fireEvent.changeText(screen.getByPlaceholderText('Message…'), '  hello world  ');
      await fireEvent.press(screen.getByLabelText('Send message'));

      expect(onSend).toHaveBeenCalledTimes(1);
      expect(onSend).toHaveBeenCalledWith('hello world');
      expect(onSteer).not.toHaveBeenCalled();
      expect(onHalt).not.toHaveBeenCalled();
      expect(onSendImage).not.toHaveBeenCalled();
      expect(inputValue(screen)).toBe('');
    });

    it('send clears the persisted draft (clearDraft on send)', async () => {
      saveDraft(SESSION, 'draft-into-mm');
      const screen = await compose();
      expect(inputValue(screen)).toBe('draft-into-mm'); // restore path live

      await fireEvent.press(screen.getByLabelText('Send message'));
      expect(inputValue(screen)).toBe('');
      expect(loadDraft(SESSION)).toBeNull();
    });
  });

  describe('context pills (row 1, read-only)', () => {
    it('model prop renders a pill with the model name', async () => {
      const screen = await compose({ model: 'glm-5.3-flash' });
      expect(screen.getByText('glm-5.3-flash')).toBeTruthy();
    });

    it('no model → no pill; reasoning pill hidden (no wire source yet)', async () => {
      const screen = await compose({ model: null });
      expect(screen.queryByText(/glm/)).toBeNull();
      expect(screen.queryByText(/thinking:/)).toBeNull();
    });

    it('queued badge shows count via the real promptQueue', async () => {
      const screen = await compose({ activeRun: true });

      promptQueue.enqueue(SESSION, 'first');
      promptQueue.enqueue(SESSION, 'second');
      expect(await screen.findByText('2 queued')).toBeTruthy();

      // Queues for other sessions must not affect this badge
      promptQueue.enqueue('other_session', 'noise');
      await act(async () => {});
      expect(screen.queryByText('3 queued')).toBeNull();
      expect(screen.getByText('2 queued')).toBeTruthy();
    });
  });

  describe('mid-run (KR-14 / KR-16 / halt)', () => {
    it('running + steer → primary is Stop; press → onHalt (new halt path)', async () => {
      const screen = await compose({ activeRun: true, steerSupported: true });

      const stop = screen.getByLabelText('Stop the run');
      await fireEvent.press(stop);

      expect(onHalt).toHaveBeenCalledTimes(1);
      expect(onSend).not.toHaveBeenCalled();
      expect(onSteer).not.toHaveBeenCalled();
    });

    it('running + steer + text → Steer ghost press → onSteer, cleared', async () => {
      const screen = await compose({ activeRun: true, steerSupported: true });

      // Ghosts appear only once text is typed (desktop behavior)
      expect(screen.queryByText('Steer')).toBeNull();
      await fireEvent.changeText(screen.getByPlaceholderText('Steer the run, or queue…'), 'go faster');
      expect(screen.getByText('Steer')).toBeTruthy();

      await fireEvent.press(screen.getByText('Steer'));
      expect(onSteer).toHaveBeenCalledWith('go faster');
      expect(onSend).not.toHaveBeenCalled();
      expect(inputValue(screen)).toBe('');
    });

    it('running + steer + text → Queue ghost enqueues (§3.1 test 5 path)', async () => {
      const screen = await compose({ activeRun: true, steerSupported: true });

      await fireEvent.changeText(screen.getByPlaceholderText('Steer the run, or queue…'), 'queue me instead');
      expect(screen.getByText('Queue')).toBeTruthy();

      await fireEvent.press(screen.getByText('Queue'));

      // §3.1: assert via the real queue — this is a distinct path from steer
      expect(promptQueue.count(SESSION)).toBe(1);
      expect(promptQueue.hasQueued(SESSION)).toBe(true);
      expect(promptQueue.dequeue(SESSION)!.content).toBe('queue me instead');
      expect(onSteer).not.toHaveBeenCalled();
      expect(inputValue(screen)).toBe('');
    });

    it('running + !steerSupported (NFR-4) → primary is Queue; press → enqueues', async () => {
      const screen = await compose({ activeRun: true, steerSupported: false });

      expect(screen.getByLabelText('Queue message')).toBeTruthy();
      expect(screen.getByPlaceholderText('Run active — messages will be queued')).toBeTruthy();
      // No Steer ghost when the gateway can't steer
      expect(screen.queryByText('Steer')).toBeNull();

      await fireEvent.changeText(screen.getByPlaceholderText('Run active — messages will be queued'), 'retry that');
      await fireEvent.press(screen.getByLabelText('Queue message'));

      // The composer owns queueing via the real promptQueue store
      expect(promptQueue.count(SESSION)).toBe(1);
      expect(promptQueue.dequeue(SESSION)!.content).toBe('retry that');
      expect(onSteer).not.toHaveBeenCalled();
      expect(onSend).not.toHaveBeenCalled();
      expect(onHalt).not.toHaveBeenCalled();
    });
  });

  describe('KR-17 image path', () => {
    /** Press the attach button and let the (mocked) picker resolve. */
    const attachImage = async (screen: Screen): Promise<Screen> => {
      pickImageForChat.mockResolvedValueOnce(DATA_URL);
      await act(async () => {
        await fireEvent.press(screen.getByLabelText('Attach image'));
      });
      return screen;
    };

    it('pendingImage + idle → onSendImage(text, dataUrl) (§3.1 test 6)', async () => {
      const screen = await compose();
      await attachImage(screen);

      // Pending image chip is visible with a remove affordance
      expect(screen.getByLabelText('Remove image')).toBeTruthy();

      await fireEvent.changeText(screen.getByPlaceholderText('Message…'), 'check this out');
      await fireEvent.press(screen.getByLabelText('Send message'));

      expect(onSendImage).toHaveBeenCalledTimes(1);
      expect(onSendImage).toHaveBeenCalledWith('check this out', DATA_URL);
      expect(onSend).not.toHaveBeenCalled();
      // Composer cleared after the image send
      expect(screen.queryByLabelText('Remove image')).toBeNull();
      expect(inputValue(screen)).toBe('');
    });

    it('pick canceled → no pending chip', async () => {
      const screen = await compose();
      pickImageForChat.mockResolvedValueOnce(null);

      await act(async () => {
        await fireEvent.press(screen.getByLabelText('Attach image'));
      });

      expect(screen.queryByLabelText('Remove image')).toBeNull();
    });

    it('pendingImage + activeRun + !steer → queued text, image dropped (§3.1 test 7)', async () => {
      const screen = await compose({ activeRun: true, steerSupported: false });
      await attachImage(screen);

      await fireEvent.changeText(screen.getByPlaceholderText('Run active — messages will be queued'), 'queued with photo');
      await fireEvent.press(screen.getByLabelText('Queue message'));

      // KR-17 mid-run rule: images are never sent mid-run — the text is
      // queued instead and the pending image is dropped.
      expect(promptQueue.count(SESSION)).toBe(1);
      expect(promptQueue.dequeue(SESSION)!.content).toBe('queued with photo');
      expect(onSendImage).not.toHaveBeenCalled();
      expect(screen.queryByLabelText('Remove image')).toBeNull();
      expect(inputValue(screen)).toBe('');
    });

    it('pendingImage + non-vision model → hint text rendered (§3.1 test 8)', async () => {
      const screen = await compose({ modelSupportsVision: false });
      await attachImage(screen);

      expect(screen.getByText(/can't see images/)).toBeTruthy();
    });

    it('pendingImage + vision-unknown model → no hint', async () => {
      const screen = await compose({ modelSupportsVision: null });
      await attachImage(screen);

      expect(screen.queryByText(/can't see images/)).toBeNull();
    });

    it('remove clears pending image; empty composer then inert (§3.1 test 9)', async () => {
      const screen = await compose();
      await attachImage(screen);
      expect(screen.getByLabelText('Remove image')).toBeTruthy();

      await fireEvent.press(screen.getByLabelText('Remove image'));
      expect(screen.queryByLabelText('Remove image')).toBeNull();

      // Without text the send press is inert; no image send fires
      await act(async () => {
        await fireEvent.press(screen.getByLabelText('Send message'));
      });
      expect(onSendImage).not.toHaveBeenCalled();
      expect(onSend).not.toHaveBeenCalled();
    });
  });

  describe('draft persistence (KR-16)', () => {
    it('draft restored on mount (§3.1 test 10)', async () => {
      saveDraft(SESSION, 'persisted draft');
      const screen = await compose();

      expect(inputValue(screen)).toBe('persisted draft');
      // Still typable afterwards
      await fireEvent.changeText(screen.getByPlaceholderText('Message…'), 'x');
      expect(inputValue(screen)).toBe('x');
    });

    it('whitespace-only draft is not restored', async () => {
      saveDraft(SESSION, '   '); // whitespace-only → the draft was removed
      const screen = await compose();

      expect(loadDraft(SESSION)).toBeNull();
      expect(inputValue(screen)).toBe('');
    });

    it('typing persists draft debounced — save only after the 500ms flush (§3.1 test 11)', async () => {
      jest.useFakeTimers();
      const screen = await compose();

      await act(async () => {
        await fireEvent.changeText(screen.getByPlaceholderText('Message…'), 'typed text');
      });
      // Only immediate microtasks — the debounce timer has NOT fired yet
      await act(async () => {});
      expect(loadDraft(SESSION)).toBeNull();

      await act(async () => {
        jest.advanceTimersByTime(500);
      });
      expect(loadDraft(SESSION)).toBe('typed text');
      jest.useRealTimers();
    });

    it('unmount before flush does not persist a draft', async () => {
      jest.useFakeTimers();
      const screen = await compose();

      await act(async () => {
        await fireEvent.changeText(screen.getByPlaceholderText('Message…'), 'never saved');
      });
      await screen.unmount(); // clears the pending debounce timer
      await act(async () => {});
      jest.advanceTimersByTime(10_000);
      expect(loadDraft(SESSION)).toBeNull();
      jest.useRealTimers();
    });
  });
});
