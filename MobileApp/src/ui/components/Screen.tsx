import { useEffect, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { Keyboard, Platform, RefreshControl, View, type StyleProp, type ViewStyle } from 'react-native';
import { makeStyles, space, useColors, useLayout } from '../theme';
import { RestorableScrollView } from './RestorableScrollView';
import { Text } from './Text';

/**
 * A scrolling screen body that fills its available width. The system font size can grow without
 * clipping (everything scrolls). The field being typed in stays
 * above the on-screen keyboard: iOS insets the scroll view; on Android, where the app draws edge to
 * edge and the window no longer resizes, the body shrinks by the part the keyboard covers.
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
  const frame = useRef<ComponentRef<typeof View>>(null);
  const keyboard = useAndroidKeyboardOverlap(frame);
  const inner = [styles.inner, { paddingHorizontal: layout.gutter }, style];
  if (!scroll)
    return (
      <View ref={frame} style={[styles.fill, { paddingBottom: keyboard }]}>
        <View style={[styles.fill, inner]}>{children}</View>
      </View>
    );
  return (
    <View ref={frame} style={[styles.fill, { paddingBottom: keyboard }]}>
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
