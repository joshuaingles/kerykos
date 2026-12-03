import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useTheme } from '@/theme/ThemeProvider';
import { saveDraft, loadDraft, clearDraft } from '@/services/drafts';
import { pickImageForChat } from '@/services/image-picker';
import { promptQueue } from '@/services/prompt-queue';

const MAX_HEIGHT = 120;
const MIN_INPUT_HEIGHT = 40;

export type ChatComposerProps = {
  sessionId: string;
  activeRun: boolean;
  /** Gateway supports steering (run_steer + run_stop caps). Default true. */
  steerSupported?: boolean;
  /** Read-only context pill - the session's model (row 1). */
  model?: string | null;
  /** Reasoning/thinking level - hidden until a wire source exists (the
   * desktop keeps this client-side; /api/model/options carries bare strings).
   * Future source: the runs stream's reasoning.available event. */
  reasoningLevel?: string | null;
  /** Normal send (runs when idle). */
  onSend: (text: string) => void;
  /** KR-14: mid-run steering. */
  onSteer: (text: string) => void;
  /** Mid-run primary: halt the active run (POST /v1/runs/{id}/stop). */
  onHalt: () => void;
  /** KR-17: image send (idle only - mid-run images are queued instead). */
  onSendImage: (text: string, dataUrl: string) => void;
  /** null = unknown; derived from /api/model/options vision metadata (KR-17). */
  modelSupportsVision?: boolean | null;
  /** Present => the pill is tappable and opens the model picker. */
  onModelPress?: () => void;
};

/**
 * Desktop-modeled composer (2026-11-30 pass): row 1 = context pills (model,
 * reasoning slot, queued count); row 2 = attach + auto-growing input +
 * primary button that morphs by state - Send (idle) / Stop (running) /
 * Queue (running, halt unsupported) - with Steer/Queue ghosts for typed
 * text mid-run. No slash commands, voice, or file attach (deferred).
 */
export function ChatComposer({
  sessionId,
  activeRun,
  steerSupported = true,
  model,
  reasoningLevel,
  onSend,
  onSteer,
  onHalt,
  onSendImage,
  modelSupportsVision,
  onModelPress,
}: ChatComposerProps) {
  const { tokens } = useTheme();
  // Draft restore is keyed by remount in ChatScreen (key={sessionId}) - the
  // useState initializer reads the persisted draft synchronously.
  const [text, setText] = useState(() => loadDraft(sessionId) ?? '');
  const [height, setHeight] = useState(0);
  const [pendingImage, setPendingImage] = useState<string | null>(null); // data URL (KR-17)
  const queuedCount = useSyncExternalStore(
    promptQueue.subscribe.bind(promptQueue),
    () => promptQueue.count(sessionId),
  );

  // KR-16: draft persistence - debounced save on text change
  useEffect(() => {
    const timer = setTimeout(() => saveDraft(sessionId, text), 500);
    return () => clearTimeout(timer);
  }, [text, sessionId]);

  const hasPayload = text.trim().length > 0 || pendingImage !== null;

  const clearComposer = () => {
    setText('');
    setPendingImage(null);
    clearDraft(sessionId);
  };

  // KR-17: pick image -> hold as pending data-URL until send
  const handlePickImage = async () => {
    const dataUrl = await pickImageForChat();
    if (dataUrl) setPendingImage(dataUrl);
  };

  const doSend = () => {
    const trimmed = text.trim();
    if (!trimmed && !pendingImage) return;

    // KR-17: image attached -> image send path. Idle only; steering with
    // images is not supported - the text is enqueued instead mid-run.
    if (pendingImage && !activeRun) {
      onSendImage(trimmed, pendingImage);
      clearComposer();
      return;
    }

    if (!trimmed) return;

    // Mid-run never reaches doSend (primary/ghosts own steer/queue/halt)
    onSend(trimmed);
    clearComposer();
  };

  const doQueue = () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    promptQueue.enqueue(sessionId, trimmed);
    clearComposer();
  };

  return (
    <View style={[styles.composer, { borderColor: tokens.border, backgroundColor: tokens.card }]}>
      {/* Row 1 - context pills (desktop model/reasoning pills, read-only) */}
      <View style={styles.contextRow}>
        {model ? (
          <Pressable
            onPress={onModelPress}
            disabled={!onModelPress}
            style={[styles.pill, { borderColor: tokens.border, backgroundColor: tokens.background }]}
            accessibilityLabel={onModelPress ? 'Change model' : 'Session model'}
          >
            <Ionicons name="hardware-chip-outline" size={12} color={tokens.muted} />
            <Text style={[styles.pillText, { color: tokens.muted }]} numberOfLines={1}>
              {model}
            </Text>
            {onModelPress && <Ionicons name="chevron-down" size={12} color={tokens.muted} />}
          </Pressable>
        ) : null}
        {reasoningLevel ? (
          <View style={[styles.pill, { borderColor: tokens.border, backgroundColor: tokens.background }]}>
            <Ionicons name="sparkles-outline" size={12} color={tokens.muted} />
            <Text style={[styles.pillText, { color: tokens.muted }]}>thinking: {reasoningLevel}</Text>
          </View>
        ) : null}
        <View style={{ flex: 1 }} />
        {queuedCount > 0 && (
          <View style={[styles.pill, { borderColor: tokens.accent }]}>
            <Ionicons name="layers-outline" size={12} color={tokens.accent} />
            <Text style={[styles.pillText, { color: tokens.accent }]}>{queuedCount} queued</Text>
          </View>
        )}
      </View>

      {/* Row 2 - attach + input + primary */}
      <View style={styles.barRow}>
        <Pressable onPress={() => void handlePickImage()} style={styles.attachButton} accessibilityLabel="Attach">
          {/* Desktop-model plus: image pick today; attach menu expands later */}
          <Ionicons name="add" size={24} color={tokens.accent} />
        </Pressable>

        <View style={{ flex: 1 }}>
          {/* KR-17: pending image chip with remove */}
          {pendingImage && (
            <View style={styles.pendingImageChip}>
              <Image
                source={{ uri: pendingImage }}
                style={[styles.pendingImageThumb, { backgroundColor: tokens.border }]}
              />
              <Pressable onPress={() => setPendingImage(null)} accessibilityLabel="Remove image">
                <Ionicons name="close-circle" size={18} color={tokens.error} />
              </Pressable>
            </View>
          )}
          {/* KR-17: client-side non-vision hint when a pending image + known
              non-vision model - derived from /api/model/options, never a
              hardcoded model-name list */}
          {pendingImage && modelSupportsVision === false && (
            <Text style={[styles.visionHint, { color: tokens.warning }]}>
              This model can&apos;t see images. It will reply with text only.
            </Text>
          )}

          <TextInput
            value={text}
            onChangeText={(t) => { setText(t); }}
            multiline
            onContentSizeChange={(e) => {
              const h = e.nativeEvent.contentSize.height;
              setHeight(Math.min(h, MAX_HEIGHT));
            }}
            style={[styles.input, { height: Math.max(MIN_INPUT_HEIGHT, height), color: tokens.text }]}
            placeholder={
              activeRun
                ? (steerSupported ? 'Steer the run, or queue…' : 'Run active — messages will be queued')
                : 'Message…'
            }
            placeholderTextColor={tokens.muted}
          />
        </View>

        {/* Mid-run ghosts: Steer / Queue with typed text (desktop controls row) */}
        {activeRun && steerSupported && text.trim() ? (
          <Pressable onPress={() => { onSteer(text.trim()); clearComposer(); }} style={styles.ghostButton}>
            <Ionicons name="arrow-redo-outline" size={18} color={tokens.accent} />
            <Text style={[styles.ghostText, { color: tokens.accent }]}>Steer</Text>
          </Pressable>
        ) : null}
        {activeRun && steerSupported && text.trim() ? (
          <Pressable onPress={doQueue} style={styles.ghostButton}>
            <Ionicons name="layers-outline" size={18} color={tokens.muted} />
            <Text style={[styles.ghostText, { color: tokens.muted }]}>Queue</Text>
          </Pressable>
        ) : null}

        {/* Primary - morphs by state (desktop send/stop/queue morph) */}
        <Pressable
          disabled={activeRun ? !steerSupported && !hasPayload : !hasPayload}
          onPress={() => {
            if (activeRun) {
              if (!steerSupported) {
                doQueue();
              } else {
                onHalt();
              }
            } else {
              doSend();
            }
          }}
          accessibilityLabel={
            activeRun
              ? (steerSupported ? 'Stop the run' : 'Queue message')
              : 'Send message'
          }
          style={[
            styles.primaryButton,
            {
              backgroundColor: activeRun
                ? (steerSupported ? tokens.error : tokens.accent)
                : hasPayload
                  ? tokens.accent
                  : tokens.muted,
              opacity: activeRun || hasPayload ? 1 : 0.4,
            },
          ]}
        >
          <Ionicons
            name={activeRun ? (steerSupported ? 'stop' : 'layers-outline') : 'arrow-up'}
            size={20}
            color={tokens.background}
          />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  composer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 6,
    paddingHorizontal: 8,
    paddingBottom: 6,
    gap: 4,
  },
  contextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 22,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  pillText: { fontSize: 11, fontWeight: '600' },
  barRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
  },
  attachButton: { paddingBottom: 8, paddingHorizontal: 2 },
  pendingImageChip: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
    gap: 8,
  },
  pendingImageThumb: { width: 44, height: 44, borderRadius: 6 },
  visionHint: { fontSize: 12, marginBottom: 4 },
  input: {
    flex: 1,
    minHeight: MIN_INPUT_HEIGHT,
    maxHeight: MAX_HEIGHT,
    fontSize: 15,
  },
  ghostButton: {
    alignItems: 'center',
    paddingBottom: 8,
    paddingHorizontal: 4,
    gap: 2,
  },
  ghostText: { fontSize: 10, fontWeight: '600' },
  primaryButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  queuedBadge: {
    fontSize: 11,
    alignSelf: 'center',
    paddingHorizontal: 2,
    paddingBottom: 10,
  },
});
