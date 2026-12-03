import { FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * Model picker for the composer's context pill. Lists the current provider's
 * models from /api/model/options (bare strings on this wire) plus a Default
 * row. Runs create with a per-run model override (POST /v1/runs {model} —
 * wire-verified 2026-11-30; session PATCH rejects model).
 */
export function ModelPickerSheet({
  visible,
  models,
  current,
  defaultModel,
  onSelect,
  onClose,
}: {
  visible: boolean;
  models: string[];
  current: string | null;
  /** The gateway default — highlighted as the fallback row. */
  defaultModel: string | null;
  onSelect: (model: string | null) => void;
  onClose: () => void;
}) {
  const { tokens } = useTheme();
  const rows: { name: string | null }[] = [
    { name: null }, // Default (per-profile setting)
    ...models.map((m) => ({ name: m })),
  ];
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <View />
      </Pressable>
      <View style={styles.sheetWrap} pointerEvents="box-none">
        <View style={[styles.sheet, { backgroundColor: tokens.card, borderColor: tokens.border }]}>
          <Text style={[styles.title, { color: tokens.muted }]}>Model for this session</Text>
          <FlatList
            data={rows}
            keyExtractor={(r) => r.name ?? '__default__'}
            style={styles.list}
            renderItem={({ item }) => {
              const isDefault = item.name === null;
              const selected = current === item.name || (isDefault && current === null);
              const label = isDefault
                ? `Default${defaultModel ? ` (${defaultModel})` : ''}`
                : item.name;
              return (
                <Pressable
                  onPress={() => {
                    onClose();
                    onSelect(item.name);
                  }}
                  style={({ pressed }) => [
                    styles.row,
                    pressed && { backgroundColor: tokens.border },
                  ]}
                >
                  <Ionicons name="hardware-chip-outline" size={16} color={tokens.accent} />
                  <Text
                    numberOfLines={1}
                    style={[styles.label, { color: selected ? tokens.accent : tokens.text, fontWeight: selected ? '600' : '400' }]}
                  >
                    {label}
                  </Text>
                  {selected && <Ionicons name="checkmark" size={16} color={tokens.accent} />}
                </Pressable>
              );
            }}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  sheetWrap: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    maxHeight: 420,
    paddingHorizontal: 8,
    paddingTop: 12,
    paddingBottom: 10,
  },
  title: {
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 12,
    marginBottom: 6,
  },
  list: { flexGrow: 0 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  label: { fontSize: 14, flex: 1 },
});
