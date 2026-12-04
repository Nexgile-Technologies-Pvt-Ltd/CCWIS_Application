import type { ReactNode } from 'react';
import { View } from 'react-native';
import { makeStyles, radius, space } from '../theme';
import { Text } from './Text';

/** Groups related inputs or read-only details. */
export function FormSection({ title, children, compact = false }: { title: string; children: ReactNode; compact?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      <View style={styles.heading}>
        <Text variant="subheading" accessibilityRole="header">{title}</Text>
      </View>
      <View style={[styles.body, compact && styles.compact]}>{children}</View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  section: { backgroundColor: colors.surface, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.borderLight, overflow: 'hidden' },
  heading: {
    backgroundColor: colors.surfaceMuted,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  body: { padding: space.lg, gap: space.lg },
  compact: { gap: space.xs },
}));
