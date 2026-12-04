import { useEffect, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { Keyboard, Platform, RefreshControl, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, MAX_READABLE_WIDTH, space, useLayout } from '../theme';
import { Text } from './Text';

/**
 * A scrolling screen body. Content keeps a readable width on tablets and in landscape, and the
 * system font size can grow without clipping (everything scrolls). The field being typed in stays
 * above the on-screen keyboard: iOS insets the scroll view; on Android, where the app draws edge to
 * edge and the window no longer resizes, the body shrinks by the part the keyboard covers.
 * When `topKey` changes, the screen scrolls back to the top, so a result shown there (such as
 * "Submitted" after a form's Submit button at the bottom) is in view.
 */
export function Screen({
  children,
  refreshing,
  onRefresh,
  wide,
  style,
  scroll = true,
  topKey,
}: {
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Use the full width (split views, tables). */
  wide?: boolean;
  style?: StyleProp<ViewStyle>;
  scroll?: boolean;
  /** Scrolls back to the top when this value changes. */
  topKey?: string | number | boolean;
}) {
  const layout = useLayout();
  const frame = useRef<ComponentRef<typeof View>>(null);
  const keyboard = useAndroidKeyboardOverlap(frame);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const shownKey = useRef(topKey);
  useEffect(() => {
    if (shownKey.current === topKey) return;
    shownKey.current = topKey;
    scroller.current?.scrollTo({ y: 0, animated: true });
  }, [topKey]);
  const inner = [styles.inner, { paddingHorizontal: layout.gutter }, !wide ? { maxWidth: MAX_READABLE_WIDTH } : null, style];
  if (!scroll)
    return (
      <View ref={frame} style={[styles.fill, { paddingBottom: keyboard }]}>
        <View style={[styles.fill, inner]}>{children}</View>
      </View>
    );
  return (
    <View ref={frame} style={[styles.fill, { paddingBottom: keyboard }]}>
      <ScrollView
        ref={scroller}
        style={styles.fill}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'none'}
        automaticallyAdjustKeyboardInsets
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined}
      >
        <View style={inner}>{children}</View>
      </ScrollView>
    </View>
  );
}

/**
 * How much of the view the Android keyboard covers. With edge-to-edge the window keeps its size, so
 * the view measures where it sits on screen against the keyboard's top edge; shrinking the scroll
 * view then lets Android scroll the focused field into sight.
 */
function useAndroidKeyboardOverlap(frame: RefObject<ComponentRef<typeof View> | null>): number {
  const [overlap, setOverlap] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', (e) => {
      frame.current?.measureInWindow((_x, y, _w, h) => setOverlap(Math.max(0, Math.round(y + h - e.endCoordinates.screenY))));
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setOverlap(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [frame]);
  return overlap;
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
  return <Text variant="subheading" accessibilityRole="header">{children}</Text>;
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.background },
  content: { paddingTop: space.lg, paddingBottom: space.xl, flexGrow: 1 },
  inner: { width: '100%', alignSelf: 'center', gap: space.xl },
  section: { gap: space.md },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, flexWrap: 'wrap' },
  sectionTitle: { flexShrink: 1 },
});
