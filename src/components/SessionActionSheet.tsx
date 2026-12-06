import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * Bottom-sheet context menu for session rows. Replaces Alert.alert because
 * Android caps native alerts at THREE buttons — our menu was silently
 * truncated to Pin/Details/Rename (Delete + Cancel unreachable, and
 * 3-button alerts are not outside-dismissable). A sheet gives unlimited
 * rows, a visible Cancel, and backdrop dismissal.
 */
export type SessionAction = {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  destructive?: boolean;
  onPress: () => void;
};

export function SessionActionSheet({
  visible,
  title,
  actions,
  onClose,
}: {
  visible: boolean;
  title: string;
  actions: SessionAction[];
  onClose: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      {/* Backdrop: tap anywhere outside to dismiss */}
      <Pressable style={styles.backdrop} onPress={onClose}>
        <View />
      </Pressable>
      <View style={styles.sheetWrap} pointerEvents="box-none">
        <View style={[styles.sheet, { backgroundColor: tokens.card, borderColor: tokens.border }]}>
          <Text numberOfLines={1} style={[styles.title, { color: tokens.muted }]}>
            {title}
          </Text>
          {actions.map((a) => (
            <Pressable
              key={a.label}
              onPress={() => {
                onClose();
                a.onPress();
              }}
              style={({ pressed }) => [
                styles.row,
                pressed && { backgroundColor: tokens.border },
              ]}
            >
              <Ionicons
                name={a.icon}
                size={18}
                color={a.destructive ? tokens.error : tokens.text}
              />
              <Text
                style={[
                  styles.label,
                  { color: a.destructive ? tokens.error : tokens.text },
                ]}
              >
                {a.label}
              </Text>
            </Pressable>
          ))}
          <View style={[styles.cancelDivider, { borderColor: tokens.border }]} />
          <Pressable
            onPress={onClose}
            style={({ pressed }) => [styles.row, pressed && { backgroundColor: tokens.border }]}
          >
            <Ionicons name="close" size={18} color={tokens.muted} />
            <Text style={[styles.label, { color: tokens.muted }]}>Cancel</Text>
          </Pressable>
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
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  label: { fontSize: 15 },
  cancelDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 4,
  },
});
