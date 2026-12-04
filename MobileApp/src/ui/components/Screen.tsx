import type { ReactNode } from 'react';
import { Platform, RefreshControl, View, type StyleProp, type ViewStyle } from 'react-native';
import { makeStyles, space, useColors, useLayout } from '../theme';
import { RestorableScrollView } from './RestorableScrollView';
import { Text } from './Text';

/**
 * A scrolling screen body that fills its available width. The signed-in layout reserves keyboard
 * space for all screens, and iOS can scroll to the focused field.
 * When `topKey` changes, the screen scrolls back to the top, so a result shown there (such as
 * "Submitted" after a form's Submit button at the bottom) is in view.
 */
export function Screen({
  children,
  refreshing,
  onRefresh,
  style,
  scroll = true,
  topKey,
  scrollKey,
}: {
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  style?: StyleProp<ViewStyle>;
  scroll?: boolean;
  /** Scrolls back to the top when this value changes. */
  topKey?: string | number | boolean;
  /** A stable key to remember a record or list when its screen is closed and reopened. */
  scrollKey?: string;
}) {
  const styles = useStyles();
  const colors = useColors();
  const layout = useLayout();
  const inner = [styles.inner, { paddingHorizontal: layout.gutter }, style];
  if (!scroll)
    return (
      <View style={styles.fill}>
        <View style={[styles.fill, inner]}>{children}</View>
      </View>
    );
  return (
    <RestorableScrollView
      scrollKey={scrollKey}
      topKey={topKey}
      style={styles.fill}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'none'}
      automaticallyAdjustKeyboardInsets
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={!!refreshing}
            onRefresh={onRefresh}
            tintColor={colors.textMuted}
            colors={[colors.primary]}
            progressBackgroundColor={colors.surface}
          />
        ) : undefined
      }
    >
      <View style={inner}>{children}</View>
    </RestorableScrollView>
  );
}

export function Section({ title, children, action }: { title?: string; children: ReactNode; action?: ReactNode }) {
  const styles = useStyles();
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
  return <Text variant="heading" accessibilityRole="header">{children}</Text>;
}

const useStyles = makeStyles((colors) => ({
  fill: { flex: 1, backgroundColor: colors.background },
  content: { paddingTop: space.lg, paddingBottom: space.xl, flexGrow: 1 },
  inner: { width: '100%', alignSelf: 'center', gap: space.xl },
  section: { gap: space.md },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, flexWrap: 'wrap' },
  sectionTitle: { flexShrink: 1 },
}));
