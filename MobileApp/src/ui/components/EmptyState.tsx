import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, space } from '../theme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export function EmptyState({ icon = 'inbox-outline', title, children }: { icon?: IconName; title: string; children?: ReactNode }) {
  return (
    <View style={styles.wrap}>
      <View style={styles.badge}>
        <Icon name={icon} size={28} color={colors.primary} />
      </View>
      <Text variant="subheading" center>
        {title}
      </Text>
      {typeof children === 'string' ? (
        <Text muted center style={styles.body}>
          {children}
        </Text>
      ) : (
        children
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: space.sm, paddingVertical: space.xl, paddingHorizontal: space.lg },
  badge: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center', marginBottom: space.xs },
  body: { maxWidth: 420 },
});
