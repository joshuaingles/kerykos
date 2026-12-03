import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ToolCall, ToolResult } from '@/store/chat';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * KR-15: collapsible tool activity card — inline in the message flow,
 * never a modal. Default collapsed; running/failed/completed indicator.
 */
export function ToolActivityCard({ tool }: { tool: ToolCall }) {
  const { tokens } = useTheme();
  const [expanded, setExpanded] = useState(!tool.collapsed);

  return (
    <Pressable
      style={[
        styles.toolCard,
        {
          borderColor: tokens.border,
          backgroundColor: tool.state === 'failed' ? 'rgba(248,81,73,0.08)' : 'rgba(127,127,127,0.08)',
        },
      ]}
      onPress={() => setExpanded(!expanded)}
    >
      <View style={styles.toolHeader}>
        {/* ActivityIndicator ONLY while running — a non-animating one renders
            as a solid dark disc on Android (the "black blob" artifact). */}
        {tool.state === 'running' ? (
          <ActivityIndicator size="small" color={tokens.accent} />
        ) : (
          <Ionicons
            name={tool.state === 'failed' ? 'close-circle' : 'checkmark-circle'}
            size={14}
            color={tool.state === 'failed' ? tokens.error : tokens.success}
          />
        )}
        <Text style={[styles.toolName, { color: tokens.text }]} numberOfLines={1}>
          {tool.name || 'tool'}
        </Text>
        <Text style={{ color: tokens.muted, fontSize: 11 }}>
          {tool.state === 'running'
            ? 'running'
            : tool.state === 'failed'
              ? 'failed'
              : 'done'}
        </Text>
        <Text style={{ color: tokens.muted, fontSize: 11 }}>
          {expanded ? '▲' : '▼'}
        </Text>
      </View>
      {expanded && (
        <View style={styles.toolBody}>
          <Text style={[styles.toolDetail, { color: tokens.muted }]}>
            {tool.name || 'tool'}
            {' — '}
            {tool.state === 'failed' ? 'failed' : 'completed'}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

/** Collapsed-by-default card for role:'tool' transcript entries — the output
 * is unwrapped (see toChatMessage) and shown in monospace, not raw JSON. */
export function ToolResultCard({ result }: { result: ToolResult }) {
  const { tokens } = useTheme();
  const [expanded, setExpanded] = useState(false);
  // Collapse long output: by lines AND by characters (a one-line JSON dump
  // would otherwise never trigger the line-based collapse).
  const lines = result.output.split('\n');
  const COLLAPSED_LINES = 6;
  const COLLAPSED_CHARS = 400;
  const truncated =
    !expanded && (lines.length > COLLAPSED_LINES || result.output.length > COLLAPSED_CHARS);
  const shown = truncated
    ? result.output.slice(0, COLLAPSED_CHARS).split('\n').slice(0, COLLAPSED_LINES).join('\n')
    : result.output;

  return (
    <Pressable
      style={[
        styles.toolCard,
        {
          borderColor: result.ok ? tokens.border : tokens.error,
          backgroundColor: result.ok ? 'rgba(127,127,127,0.08)' : 'rgba(248,81,73,0.08)',
        },
      ]}
      onPress={() => setExpanded(!expanded)}
    >
      <View style={styles.toolHeader}>
        <Ionicons
          name={result.ok ? 'checkmark-circle' : 'close-circle'}
          size={14}
          color={result.ok ? tokens.success : tokens.error}
        />
        <Text style={[styles.toolName, { color: tokens.text }]} numberOfLines={1}>
          {result.toolName}
        </Text>
        <Text style={{ color: tokens.muted, fontSize: 11 }}>
          {result.exitCode === null ? '' : `exit ${result.exitCode}`}
        </Text>
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={14} color={tokens.muted} />
      </View>
      <View style={styles.toolBody}>
        <Text style={[styles.outputText, { color: tokens.muted }]}>{shown}</Text>
        {truncated && (
          <Text style={{ color: tokens.accent, fontSize: 11, paddingTop: 4 }}>
            {lines.length > COLLAPSED_LINES
              ? `… ${lines.length - COLLAPSED_LINES} more lines — tap to expand`
              : '… more — tap to expand'}
          </Text>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  toolCard: {
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 6,
  },
  toolHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  toolName: { flex: 1, fontSize: 12, fontWeight: '600' },
  toolBody: { paddingHorizontal: 8, paddingBottom: 6 },
  toolDetail: { fontSize: 12 },
  outputText: {
    fontSize: 11,
    fontFamily: 'monospace',
  },
});
