import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, MAX_READABLE_WIDTH, space, useLayout } from '../theme';
import { Text } from './Text';

/**
 * A scrolling screen body. Content keeps a readable width on tablets and in landscape, and the
 * system font size can grow without clipping (everything scrolls).
 */
export function Screen({
  children,
  refreshing,
  onRefresh,
  wide,
  style,
  scroll = true,
}: {
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Use the full width (split views, tables). */
  wide?: boolean;
  style?: StyleProp<ViewStyle>;
  scroll?: boolean;
}) {
  const layout = useLayout();
  const inner = [styles.inner, { paddingHorizontal: layout.gutter }, !wide ? { maxWidth: MAX_READABLE_WIDTH } : null, style];
  if (!scroll) return <View style={[styles.fill, inner]}>{children}</View>;
  return (
    <ScrollView
      style={styles.fill}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined}
    >
      <View style={inner}>{children}</View>
    </ScrollView>
  );
}

export function Section({ title, children, action }: { title?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <View style={styles.section}>
      {title || action ? (
        <View style={styles.sectionHead}>
          {title ? (
            <View style={styles.sectionTitle}>
              <SectionTitle>{title}</SectionTitle>
            </View>
          ) : null}
          {action}
        </View>
      ) : null}
      {children}
    </View>
  );
}

function SectionTitle({ children }: { children: string }) {
  return <Text variant="subheading">{children}</Text>;
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.background },
  content: { paddingVertical: space.lg, flexGrow: 1 },
  inner: { width: '100%', alignSelf: 'center', gap: space.lg },
  section: { gap: space.sm },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, flexWrap: 'wrap' },
  sectionTitle: { flexShrink: 1 },
});
