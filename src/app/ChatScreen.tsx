import {
  Alert,
  Animated,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ImageStyle,
  type TextStyle,
} from 'react-native';
// Keyboard handling: RN's KeyboardAvoidingView is a no-op on Android 15+
// edge-to-edge (adjustResize ignored; the IME overlays the window). The
// keyboard-controller's KAV consumes the IME insets on both platforms.
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlashList } from '@shopify/flash-list';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import Markdown from 'react-native-markdown-display';
import { useTheme } from '@/theme/ThemeProvider';
import {
  useChatStore,
  loadTrackedRun,
  type ChatMessage,
} from '@/store/chat';
import { useGatewayAPI, useServices, useAnalyticsQueries } from './composition';
import { fetchModelPricing } from '@/analytics/cost-enrichment';
import { loadCapabilities, selectChatTransport, type GatewayCapabilities } from '@/services/capabilities';
import { sendChatMessageFallback } from '@/services/session-chat-fallback';
import { showVisionWarning } from '@/services/vision';
import { v4 as uuidv4 } from 'uuid';
import { ApprovalCard } from '@/components/ApprovalCard';
import { ChatComposer } from '@/components/ChatComposer';
import { ModelPickerSheet } from '@/components/ModelPickerSheet';
import { setLastSeen } from '@/services/last-seen';
import { ToolActivityCard, ToolResultCard } from '@/components/ToolActivityCard';
import { useScrollBehavior } from '@/hooks/useScrollBehavior';
import { useForegroundSync } from '@/hooks/useForegroundSync';
import type { SessionMessage } from '@/services/gateway-api';
import type { RootStackParamList } from './navigation';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSessionsStore } from '@/store/sessions';
import type { ThemeTokens } from '@/theme/tokens';

type ChatRoute = RouteProp<RootStackParamList, 'Chat'>;

const EMPTY: ChatMessage[] = [];

export default function ChatScreen() {
  const route = useRoute<ChatRoute>();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { sessionId, gatewayId } = route.params;
  const { tokens } = useTheme();
  const runsManager = useServices().runsManager;
  const analyticsDb = useServices().analyticsDb;
  const analyticsQueries = useAnalyticsQueries(gatewayId);
  const api = useGatewayAPI(gatewayId);

  const messages = useChatStore(s => s.messagesBySession.get(sessionId) ?? EMPTY);
  const activeRun = useChatStore(s => s.activeRuns.get(sessionId));
  const approval = useChatStore(s => s.approvals.get(sessionId));

  // KR-3: transport selection — runs primary, session-chat fallback
  const transport = useMemo(() => {
    const caps = loadCapabilities(gatewayId);
    return caps ? selectChatTransport(caps) : 'runs';
  }, [gatewayId]);

  // NFR-4: hide unsupported features rather than break (audit C3). Caps cache
  // is MMKV-backed and re-probed on foreground — refresh on focus.
  const [caps, setCaps] = useState<GatewayCapabilities | null>(() => loadCapabilities(gatewayId));
  useFocusEffect(
    useCallback(() => {
      setCaps(loadCapabilities(gatewayId));
    }, [gatewayId]),
  );
  const approvalsSupported = caps ? caps.approvalsSupported : true;
  const steerSupported = caps ? caps.steerStopSupported : true;

  // KR-11: Detach/reattach on focus — including after app relaunch. The read
  // of the MMKV tracked run happens inside the effect so it re-checks every
  // focus even if the store never held the active run in memory.
  // Transcript sync (KR-18 + live parity): hydrate fully when the bucket is
  // empty; otherwise tail-merge the gateway's latest page — so a session
  // growing on the desktop keeps updating here. Runs on focus, every 5s while
  // focused, and on app foreground-return.
  const syncTranscript = useCallback(async () => {
    if (useChatStore.getState().getMessages(sessionId).length === 0) {
      const history = await api.getSessionMessages(sessionId).catch(() => [] as SessionMessage[]);
      if (history.length > 0) {
        useChatStore.getState().hydrateMessages(
          sessionId,
          history.map(toChatMessage),
        );
      }
      return;
    }
    const tail = await api.getSessionMessagesTail(sessionId).catch(() => [] as SessionMessage[]);
    useChatStore.getState().mergeMessages(sessionId, tail.map(toChatMessage));
  }, [api, sessionId]);

  useFocusEffect(
    useCallback(() => {
      void syncTranscript();
      const interval = setInterval(() => void syncTranscript(), 5000);
      return () => clearInterval(interval);
      // In-memory run OR a run persisted before relaunch (KR-11/13)
    }, [syncTranscript]),
  );

  // App backgrounded while on the chat → refresh on return to foreground.
  useForegroundSync(
    useCallback(() => syncTranscript().then(() => undefined), [syncTranscript]),
  );

  useFocusEffect(
    useCallback(() => {
      // In-memory run OR a run persisted before relaunch (KR-11/13)
      if (useChatStore.getState().activeRuns.get(sessionId) || loadTrackedRun(sessionId)) {
        void runsManager.reattachRun(gatewayId, sessionId);
      }
    }, [gatewayId, sessionId, runsManager]),
  );

  // KR-13: restore pending approval card on relaunch (app-initiated runs only)
  useEffect(() => {
    void runsManager.restoreApprovalState(gatewayId, sessionId);
  }, [gatewayId, sessionId, runsManager]);

  // === KR-16: stick-to-bottom with manual-scroll escape hatch (4.4 hook) ===
  const lastContent = useChatStore(s => s.messagesBySession.get(sessionId)?.at(-1)?.content);
  const {
    listRef,
    onScrollBeginDrag,
    onScroll,
    scrollToBottom,
    showJumpToBottom,
  } = useScrollBehavior(messages, lastContent);

  const isRunActive = activeRun?.status === 'started' || activeRun?.status === 'running';

  // Opening the chat = catching up: record the wire's message_count as seen
  // so the list's new-activity dot clears. The store row carries the count
  // from the last sync; when streaming adds messages, the delta clears on
  // the NEXT open (acceptable: an actively-streaming session shows as live
  // anyway via the run dot).
  const seenRow = useSessionsStore((s) => s.getSessionById(gatewayId, sessionId));
  useEffect(() => {
    if (seenRow && Number.isFinite(seenRow.message_count)) {
      setLastSeen(gatewayId, sessionId, seenRow.message_count);
    }
  }, [gatewayId, sessionId, seenRow?.message_count]);  // eslint-disable-line react-hooks/exhaustive-deps

  // KR-17: derive vision capability from /api/model/options for the
  // current session's model — never a hardcoded non-vision list (4.7).
  const [modelSupportsVision, setModelSupportsVision] = useState<boolean | null>(null);
  // Read-only context pill in the composer (desktop's model pill).
  const [sessionModel, setSessionModel] = useState<string | null>(null);
  // Ownership: only sessions created by this API-server runtime accept runs;
  // desktop/TUI-owned sessions 409 on send (wire-verified 2026-11-30).
  const [apiOwned, setApiOwned] = useState<boolean | null>(null);
  // New app-created sessions have model:null until their first run — show the
  // profile's current default model from /api/model/options instead.
  const [defaultModel, setDefaultModel] = useState<string | null>(null);
  // Per-run model override (POST /v1/runs {model}; wire-verified). null =
  // follow the session/default. Component-scoped for now, not persisted.
  const [modelOverride, setModelOverride] = useState<string | null>(null);
  const [modelModels, setModelModels] = useState<string[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [session, options] = await Promise.all([
          api.getSession(sessionId),
          api.getModelOptions(),
        ]);
        if (cancelled) return;
        setSessionModel(session.model ?? null);
        setApiOwned(session.source === 'api_server');
        setDefaultModel(typeof options.model === 'string' ? options.model : null);
        // Current provider's model list for the picker (bare strings on wire).
        const curProvider = (options.providers as { slug?: string; is_current?: boolean; models?: unknown[] }[] | undefined)?.find((p) => p.is_current);
        const names = (curProvider?.models ?? []).filter((m): m is string => typeof m === 'string');
        setModelModels(names);
        setModelSupportsVision(
          session.model
            ? showVisionWarning(session.model, options)
            : null,
        );
      } catch {
        if (!cancelled) setModelSupportsVision(null); // unknown — don't warn
      }
    })();
    return () => { cancelled = true; };
  }, [api, sessionId]);

  // Phase 5 §5.3: refresh model pricing so ChatHeader enrichment stays live
  useEffect(() => {
    void fetchModelPricing(api, analyticsDb, analyticsQueries).catch(() => {
      // Silent — enrichment is best-effort; next sync retries
    });
  }, [api, analyticsDb, analyticsQueries]);

  const handleSend = useCallback(async (text: string) => {
    if (!text) return;
    // Idle only — mid-run steer/queue/halt are owned by the composer
    // (morphing primary + ghost buttons, 2026-11-30 pass).
    if (transport === 'runs') {
      await runsManager.sendMessage(gatewayId, sessionId, text, modelOverride ?? undefined);
    } else {
      await sendViaSessionChatFallback(api, sessionId, text);
    }
  }, [transport, gatewayId, sessionId, runsManager, api, modelOverride]);

  // KR-14: mid-run steering — separate from send (composer Steer ghost)
  const handleSteer = useCallback((text: string) => {
    if (text) void runsManager.steer(gatewayId, sessionId, text);
  }, [gatewayId, sessionId, runsManager]);

  // KR-17: image send path — runs-only (KR-17a wire-verified over /v1/runs).
  const handleSendImage = useCallback(async (text: string, dataUrl: string) => {
    await runsManager.sendImageMessage(gatewayId, sessionId, text, dataUrl);
  }, [gatewayId, sessionId, runsManager]);

  // Gap 3 workaround: "Continue on phone" — fork the desktop-owned session
  // (fork carries the full history + model, is API-owned => writable) and
  // open it in place of the read-only original.
  const [forking, setForking] = useState(false);
  const handleContinueOnPhone = useCallback(async () => {
    if (forking) return;
    setForking(true);
    try {
      const fork = await api.forkSession(sessionId);
      useSessionsStore.getState().upsertSessions(gatewayId, [fork]);
      navigation.replace('Chat', { sessionId: fork.id, gatewayId });
    } catch (err) {
      Alert.alert('Could not fork session', (err as Error).message);
    } finally {
      setForking(false);
    }
  }, [api, sessionId, gatewayId, navigation, forking]);

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: tokens.background }]}
      edges={['bottom', 'left', 'right']}
    >
      <KeyboardAvoidingView
        style={styles.container}
        behavior="padding"
        keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 100}
      >
        <FlashList
          ref={listRef}
          data={messages}
          renderItem={({ item }) => <MessageBubble message={item} />}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16 }}
          // KR-16: manual-scroll escape hatch + near-bottom re-enable
          onScrollBeginDrag={onScrollBeginDrag}
          onScroll={onScroll}
          scrollEventThrottle={100}
          ListFooterComponent={
            isRunActive ? <Text style={[styles.streaming, { color: tokens.accent }]}>Streaming…</Text> : null
          }
        />

        {showJumpToBottom && (
          <Pressable style={styles.jumpToBottom} onPress={scrollToBottom}>
            <Text style={[styles.jumpToBottomText, { color: tokens.accent }]}>
              ↓ New messages
            </Text>
          </Pressable>
        )}

        {approval && approvalsSupported && (
          <View style={styles.approvalDock}>
            <ApprovalCard
              approval={approval}
              onRespond={(d) => void runsManager.respondToApproval(gatewayId, sessionId, d)}
            />
          </View>
        )}

        <ModelPickerSheet
          visible={pickerOpen}
          models={modelModels}
          current={modelOverride}
          defaultModel={defaultModel}
          onSelect={(m) => setModelOverride(m)}
          onClose={() => setPickerOpen(false)}
        />
        {apiOwned === false ? (
          <View style={[styles.continueBar, { borderColor: tokens.border, backgroundColor: tokens.card }]}>
            <Text style={[styles.continueText, { color: tokens.muted }]}>
              This session was started outside the app (desktop/CLI) — the gateway only accepts replies into app-created sessions.
            </Text>
            <Pressable
              onPress={() => void handleContinueOnPhone()}
              disabled={forking}
              style={[styles.continueButton, { backgroundColor: tokens.accent }]}
              accessibilityLabel="Fork and continue on phone"
            >
              <Text style={[styles.continueButtonText, { color: tokens.background }]}>
                {forking ? 'Forking…' : 'Fork & continue here'}
              </Text>
            </Pressable>
          </View>
        ) : (
        <ChatComposer
          key={sessionId}
          sessionId={sessionId}
          activeRun={isRunActive}
          steerSupported={steerSupported}
          model={modelOverride ?? sessionModel ?? defaultModel}
          onModelPress={() => setPickerOpen(true)}
          // reasoningLevel intentionally not passed yet: the mobile wire has
          // no thinking-level source (/api/model/options carries bare strings;
          // no config endpoint). Future source: runs stream reasoning.available.
          onSend={(t) => handleSend(t).catch(() => {
            // sendMessage already surfaces the failure on the placeholder;
            // swallow here so the rejection never red-boxes.
          })}
          onSteer={handleSteer}
          onHalt={() =>
            runsManager.stop(gatewayId, sessionId).catch((err) =>
              Alert.alert('Stop failed', (err as Error).message),
            )
          }
          onSendImage={(t, url) => handleSendImage(t, url).catch(() => {
            // sendImageMessage surfaces failures on the placeholder
          })}
          modelSupportsVision={modelSupportsVision}
        />
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// === NFR-4 fallback send path ===

async function sendViaSessionChatFallback(
  api: ReturnType<typeof useGatewayAPI>,
  sessionId: string,
  text: string,
): Promise<void> {
  const store = useChatStore.getState();
  store.addMessage(sessionId, {
    id: uuidv4(),
    role: 'user',
    content: text,
    timestamp: Date.now(),
    isStreaming: false,
  });

  const assistantMessageId = uuidv4();
  store.addMessage(sessionId, {
    id: assistantMessageId,
    role: 'assistant',
    content: '',
    timestamp: Date.now(),
    isStreaming: true,
  });

  store.setActiveRun(sessionId, {
    runId: `fallback:${assistantMessageId}`,
    sessionId,
    status: 'running',
    idempotencyKey: '',
    startedAt: Date.now(),
  });

  const disconnect = await sendChatMessageFallback(
    api,
    sessionId,
    text,
    (delta) => useChatStore.getState().appendToMessage(sessionId, assistantMessageId, delta),
    () => {
      useChatStore.getState().updateMessage(sessionId, assistantMessageId, { isStreaming: false });
      useChatStore.getState().setActiveRun(sessionId, null);
    },
    (err) => {
      useChatStore.getState().updateMessage(sessionId, assistantMessageId, {
        isStreaming: false,
        error: true,
        content: `Connection error: ${err.message}`,
      });
      useChatStore.getState().setActiveRun(sessionId, null);
    },
  );

  // The disconnect function resolves async inside sendChatMessageFallback —
  // it is already resolved by the time this point is reached (await). Attach
  // cleanup through a placeholder ActiveRun update.
  const active = useChatStore.getState().activeRuns.get(sessionId);
  if (active?.runId === `fallback:${assistantMessageId}`) {
    useChatStore.getState().setActiveRun(sessionId, { ...active, disconnectFn: disconnect });
  }
}

// === Transcript hydration (KR-18, audit C1) ===

/** Map a gateway transcript message to a ChatMessage (history render). */
function toChatMessage(m: SessionMessage, index: number): ChatMessage {
  const meta = m as SessionMessage & { id?: unknown; timestamp?: unknown; created_at?: unknown };
  const rawTs = typeof meta.timestamp === 'number'
    ? meta.timestamp
    : typeof meta.created_at === 'number'
      ? meta.created_at
      : Date.now();
  const base = {
    // Wire ids are INTEGERS (global, monotonic) — accept string|number.
    // The page-index fallback MUST NOT be the normal path: index-based ids
    // collide across pages and mergeMessages then drops genuinely-new
    // messages as "already known" (2026-11-30 stale-tail bug).
    id: typeof meta.id === 'string' || typeof meta.id === 'number'
      ? String(meta.id)
      : `history:${index}`,
    // Wire note: epoch-seconds vs ms unverified per §9a — normalize.
    timestamp: rawTs < 1e12 ? rawTs * 1000 : rawTs,
    isStreaming: false,
  };

  // Tool transcript entries: content is a JSON envelope
  // {"output": "...", "exit_code": 0, ...} — unwrap it into a structured
  // ToolResult so the UI renders a card, not a raw JSON dump.
  if (m.role === 'tool') {
    let parsed: Record<string, unknown> | null = null;
    try {
      const p: unknown = JSON.parse(m.content);
      if (p !== null && typeof p === 'object' && !Array.isArray(p)) {
        parsed = p as Record<string, unknown>;
      }
    } catch {
      // raw (non-JSON) tool output — render as-is
    }
    // Envelope shapes vary per tool: shell results carry `output`, patch
    // results `diff`, read results `content`. Extract the first string
    // payload; otherwise summarize (never dump the raw envelope). One extra
    // pass handles double-encoded envelopes (payload = JSON-stringified
    // envelope again — some transcript paths stringify twice).
    let payload = parsed
      ? (['output', 'content', 'diff'].map((k2) => parsed![k2]).find((v) => typeof v === 'string') as string | undefined)
      : undefined;
    if (payload && (payload.startsWith('{') || payload.startsWith('["'))) {
      try {
        const inner: unknown = JSON.parse(payload);
        if (inner !== null && typeof inner === 'object' && !Array.isArray(inner)) {
          const innerHit = ['output', 'content', 'diff'].map((k2) => (inner as Record<string, unknown>)[k2]).find((v) => typeof v === 'string');
          if (typeof innerHit === 'string') payload = innerHit;
        }
      } catch {
        // not double-encoded — keep the first payload
      }
    }
    const output = payload ?? (parsed ? JSON.stringify(parsed, null, 1) : m.content);
    const exitCode = parsed && typeof parsed.exit_code === 'number' ? parsed.exit_code : null;
    const toolName =
      (typeof m.tool_name === 'string' && m.tool_name) ||
      (parsed && typeof parsed.tool_name === 'string' && parsed.tool_name) ||
      (typeof m.tool_call_id === 'string' && m.tool_call_id) ||
      'tool';
    return {
      ...base,
      role: 'tool',
      content: output,
      toolResult: { toolName, output, exitCode, ok: exitCode === null || exitCode === 0 },
    };
  }

  return {
    ...base,
    // Remaining non-chat roles render as system notes
    role: m.role === 'assistant' || m.role === 'user' ? m.role : 'system',
    content: m.content,
  };
}

/** Pulsing 'thinking' indicator — visible from send until the first delta
 * arrives (the old placeholder rendered NOTHING, reading as a dead app). */
function ThinkingIndicator({ color }: { color: string }) {
  // useMemo (not useRef().current): the react-hooks/refs rule forbids
  // dereferencing refs during render; the Animated.Value is render-stable
  // state by construction (memoized once, never reassigned).
  const opacity = useMemo(() => new Animated.Value(0.35), []);
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.35, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return (
    <Animated.Text style={[styles.thinking, { color, opacity }]}>
      thinking…
    </Animated.Text>
  );
}

// === Message rendering (KR-18) ===

/**
 * Document-style transcript (desktop parity, 2026-11-30 design pass):
 * assistant turns are full-width plain prose (no bubble chrome — long
 * technical content needs the width), user turns are full-width tinted
 * blocks with an accent left bar, tool results are full-width cards.
 * One rhythm: 12px between turns, 16px screen padding.
 */
function MessageBubble({ message }: { message: ChatMessage }) {
  const { tokens } = useTheme();

  if (message.role === 'tool' && message.toolResult) {
    return (
      <View style={styles.turn}>
        <ToolResultCard result={message.toolResult} />
      </View>
    );
  }

  if (message.role === 'system') {
    return (
      <Text style={[styles.systemText, { color: tokens.muted }]}>
        {message.content}
      </Text>
    );
  }

  const isUser = message.role === 'user';
  return (
    <View
      style={[
        styles.turn,
        isUser && [
          styles.userTurn,
          { backgroundColor: tokens.card, borderLeftColor: tokens.accent },
        ],
      ]}
    >
      {isUser && message.imageDataUrl && (
        <Image
          source={{ uri: message.imageDataUrl }}
          style={styles.sentImage}
        />
      )}
      {isUser ? (
        message.content !== '' && (
          <Text style={[styles.messageText, { color: tokens.text }]}>{message.content}</Text>
        )
      ) : (
        <Markdown
          style={markdownStyles(tokens)}
          rules={{
            // KR-18: fenced code blocks — RN-native monospace block in a
            // horizontal scroll. (The old react-native-syntax-highlighter
            // chain renders web DOM `code` elements → hard render crash:
            // "View config getter callback for component `code`".)
            fence: (node) => (
              <View key={node.key} style={[styles.codeBlock, { backgroundColor: tokens.card }]}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <Text style={[styles.codeText, { color: tokens.text }]}>
                    {node.content.replace(/\n$/, '')}
                  </Text>
                </ScrollView>
              </View>
            ),
            // Themed inline: the old static style had NO color — inside table
            // cells it inherited the library's dark default → dark-on-dark
            // (the unreadable middle column of the culprit table).
            code_inline: (node) => (
              <Text
                key={node.key}
                style={[
                  styles.inlineCode,
                  { color: tokens.text, backgroundColor: 'rgba(127,127,127,0.25)' },
                ]}
              >
                {node.content}
              </Text>
            ),
          }}
        >
          {message.content}
        </Markdown>
      )}
      {message.toolCalls?.map(tool => (
        <ToolActivityCard key={tool.id} tool={tool} />
      ))}
      {message.usage && (
        <Text style={[styles.usage, { color: tokens.muted }]}>
          {message.usage.inputTokens} in / {message.usage.outputTokens} out tokens
        </Text>
      )}
      {message.isStreaming && <ThinkingIndicator color={tokens.accent} />}
      {message.error && message.role === 'assistant' && !message.content && (
        <Text style={styles.errorTag}>No response — retry from the composer</Text>
      )}
      {message.error && message.content && message.role === 'user' && (
        <Text style={styles.errorTag} />
      )}
    </View>
  );
}

/**
 * Comfortable document typography (2026-11-30 design pass): 15pt body at
 * ~1.6 line-height, 10px paragraph gaps, breathing room around headings,
 * lists, code and tables. Full ThemeTokens so tables/borders track the skin.
 */
function markdownStyles(tokens: ThemeTokens): Record<string, TextStyle | ImageStyle> {
  const mono = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' });
  return {
    body: { color: tokens.text, fontSize: 15, lineHeight: 24 },
    text: { color: tokens.text, fontSize: 15, lineHeight: 24 },
    strong: { color: tokens.text, fontWeight: '700' as const },
    heading1: { color: tokens.text, fontSize: 21, fontWeight: '700' as const, marginTop: 18, marginBottom: 8, lineHeight: 28 },
    heading2: { color: tokens.text, fontSize: 18, fontWeight: '700' as const, marginTop: 16, marginBottom: 6, lineHeight: 26 },
    heading3: { color: tokens.text, fontSize: 16, fontWeight: '600' as const, marginTop: 14, marginBottom: 4, lineHeight: 22 },
    blockquote: {
      color: tokens.muted,
      backgroundColor: 'rgba(127,127,127,0.08)',
      borderLeftWidth: 3,
      borderLeftColor: tokens.border,
      paddingHorizontal: 10,
      paddingVertical: 6,
      marginVertical: 8,
    },
    paragraph: { marginTop: 0, marginBottom: 10, lineHeight: 24 },
    fence: { backgroundColor: '#16181d', marginVertical: 10 },
    // Inline code: text-color + gray wash — reads in light AND dark (accent
    // color here went dark-on-dark on several skins).
    code_inline: {
      color: tokens.text,
      backgroundColor: 'rgba(127,127,127,0.25)',
      fontFamily: mono,
    },
    list_item: { marginBottom: 6 },
    // Sweep the library's remaining defaults so NOTHING inherits its
    // light-theme palette inside dark tables/skins (all-themes readable):
    textgroup: { color: tokens.text },
    em: { color: tokens.text, fontStyle: 'italic' as const },
    s: { color: tokens.muted, textDecorationLine: 'line-through' as const },
    link: { color: tokens.accent, textDecorationLine: 'underline' as const },
    hr: { backgroundColor: tokens.border, height: 1 },
    // Tables: hairline grid + cell padding (agent turns are table-heavy).
    table: {
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.border,
      borderRadius: 6,
      marginVertical: 10,
    },
    th: {
      padding: 8,
      fontWeight: '700' as const,
      color: tokens.text,
      backgroundColor: tokens.card,
    },
    td: { padding: 8, color: tokens.text },
    tr: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: tokens.border },
    // KR-17: images in assistant messages render inline (markdown ![alt](url))
    image: {
      width: 220,
      borderRadius: 8,
      marginVertical: 10,
      resizeMode: 'contain',
    },
  };
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  // Document rhythm: 12px between turns, full-width blocks.
  turn: { marginVertical: 6 },
  userTurn: {
    borderRadius: 8,
    borderLeftWidth: 3,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  messageText: { fontSize: 15, lineHeight: 24 },
  systemText: {
    fontSize: 12,
    fontStyle: 'italic',
    textAlign: 'center',
    marginVertical: 6,
    opacity: 0.8,
  },
  inlineCode: {
    fontSize: 14,
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
  },
  codeBlock: {
    borderRadius: 8,
    backgroundColor: '#16181d',
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginVertical: 10,
  },
  codeText: {
    fontSize: 13,
    lineHeight: 20,
    color: '#e6edf3',
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
  },
  sentImage: {
    width: 220,
    height: 220,
    borderRadius: 8,
    resizeMode: 'cover',
    marginBottom: 6,
  },
  jumpToBottom: {
    position: 'absolute',
    bottom: 8,
    alignSelf: 'center',
    backgroundColor: 'rgba(22,27,34,0.95)',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  jumpToBottomText: { fontSize: 13, fontWeight: '600' },
  usage: { fontSize: 11, marginTop: 6 },
  streaming: { textAlign: 'center', fontSize: 13, paddingBottom: 6 },
  thinking: { fontSize: 13, fontStyle: 'italic', marginTop: 2 },
  errorTag: { fontSize: 11, color: '#e17055', marginTop: 4 },
  approvalDock: { paddingHorizontal: 12, paddingBottom: 4 },
  continueBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 8,
  },
  continueText: { fontSize: 13, lineHeight: 18 },
  continueButton: {
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
  },
  continueButtonText: { fontSize: 14, fontWeight: '600' },
});
