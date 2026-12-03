import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';

export interface SegmentOption<T extends string> {
  id: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (id: T) => void;
}

/**
 * Grouped one-row toggle for small mutually-exclusive choices (theme mode,
 * etc.) — a port of the Hermes desktop SegmentedControl: flat tinted track,
 * raised active pill, muted inactive labels. No per-option borders.
 */
export function SegmentedControl<T extends string>({ options, value, onChange }: SegmentedControlProps<T>) {
  const { tokens } = useTheme();
  return (
    <View style={[styles.track, { backgroundColor: tokens.card }]}>
      {options.map(({ id, label }) => {
        const active = value === id;
        return (
          <Pressable
            key={id}
            onPress={() => onChange(id)}
            style={[
              styles.segment,
              active && {
                backgroundColor: tokens.background,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: tokens.border,
                // Android has no box-shadow; elevation reads as "raised".
                elevation: 2,
              },
            ]}
          >
            <Text style={[styles.label, { color: active ? tokens.text : tokens.muted }]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    borderRadius: 6,
    padding: 2,
    gap: 2,
  },
  segment: {
    borderRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
  },
});
