import { ActivityIndicator, View } from 'react-native';
import { makeStyles, radius, space, useColors } from '../theme';
import { Text } from './Text';

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityLiveRegion="polite" pointerEvents="none" style={styles.status}>
      <ActivityIndicator size="small" color={colors.primary} />
      <Text muted style={styles.label}>{label}</Text>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    maxWidth: '100%',
    gap: space.md,
    padding: space.lg,
    backgroundColor: colors.surface,
    borderColor: colors.borderLight,
    borderWidth: 1,
    borderRadius: radius.xl,
  },
  label: { flexShrink: 1 },
}));
