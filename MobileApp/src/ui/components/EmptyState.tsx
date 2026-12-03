import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, space } from '../theme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export function EmptyState({ icon = 'inbox-outline', title, children }: { icon?: IconName; title: string; children?: ReactNode }) {
  return (
    <View style={styles.wrap}>
      <Icon name={icon} size={40} color={colors.textMuted} />
      <Text variant="subheading" center>
        {title}
      </Text>
      {typeof children === 'string' ? (
        <Text muted center>
          {children}
        </Text>
      ) : (
        children
      )}
    </View>
  );
}

const styles = StyleSheet.create({ wrap: { alignItems: 'center', gap: space.sm, padding: space.xl } });
