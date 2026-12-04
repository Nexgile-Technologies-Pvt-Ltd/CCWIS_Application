import { createContext, use, useEffect, useEffectEvent, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ScrollView, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewProps } from 'react-native';
import { NavigationContext } from 'expo-router/react-navigation';

type ScrollResetKey = string | number | boolean;
type ScrollPosition = { y: number; topKey?: ScrollResetKey };
const ScrollPositions = createContext<Map<string, ScrollPosition> | null>(null);
const MAX_SCROLL_POSITIONS = 64;

/** Keeps browsing positions in memory for the life of the signed-in navigator. */
export function ScrollRestorationProvider({ children }: { children: ReactNode }) {
  const [positions] = useState(() => new Map<string, ScrollPosition>());
  return <ScrollPositions value={positions}>{children}</ScrollPositions>;
}

type Props = Omit<ScrollViewProps, 'onLayout' | 'onContentSizeChange' | 'onScroll' | 'onScrollEndDrag' | 'onMomentumScrollEnd'> & {
  /** Also remembers this position when the route is closed and reopened. */
  scrollKey?: string;
  /** Returns to the top when the screen changes modes. */
  topKey?: ScrollResetKey;
};

/** Restores the last position when native navigation shows the screen again. */
export function RestorableScrollView(props: Props) {
  return <ScrollBody key={props.scrollKey} {...props} />;
}

function ScrollBody({ scrollKey, topKey, ...props }: Props) {
  const navigation = use(NavigationContext);
  const positions = use(ScrollPositions);
  const saved = scrollKey ? positions?.get(scrollKey) : undefined;
  const initialY = saved?.topKey === topKey ? saved?.y ?? 0 : 0;
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const shownKey = useRef(topKey);
  const lastY = useRef(initialY);
  const pending = useRef(initialY > 0);
  const active = useRef(true);
  const viewportHeight = useRef(0);
  const contentHeight = useRef(0);

  const remember = (y: number) => {
    if (lastY.current === y) return;
    lastY.current = y;
    if (!positions || !scrollKey) return;
    positions.delete(scrollKey);
    positions.set(scrollKey, { y, topKey });
    if (positions.size > MAX_SCROLL_POSITIONS) {
      const oldest = positions.keys().next().value;
      if (oldest !== undefined) positions.delete(oldest);
    }
  };
  const restore = () => {
    if (!pending.current || !active.current || navigation?.isFocused() === false) return;
    if (!viewportHeight.current || !contentHeight.current || !scroller.current) return;
    const y = Math.min(lastY.current, Math.max(0, contentHeight.current - viewportHeight.current));
    pending.current = false;
    scroller.current.scrollTo({ y, animated: false });
    remember(y);
  };
  const track = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!pending.current && active.current && navigation?.isFocused() !== false) {
      remember(Math.max(0, event.nativeEvent.contentOffset.y));
    }
  };

  const resume = useEffectEvent(() => {
    if (active.current) return;
    active.current = true;
    pending.current = lastY.current > 0;
    restore();
  });
  useEffect(() => {
    if (!navigation) return;
    const pause = () => { active.current = false; };
    if (navigation.isFocused()) resume();
    else pause();
    const removeBlur = navigation.addListener('blur', pause);
    const removeFocus = navigation.addListener('focus', () => resume());
    return () => {
      pause();
      removeBlur();
      removeFocus();
    };
  }, [navigation]);

  useEffect(() => {
    if (shownKey.current === topKey) return;
    shownKey.current = topKey;
    pending.current = false;
    lastY.current = 0;
    if (scrollKey) positions?.delete(scrollKey);
    scroller.current?.scrollTo({ y: 0, animated: true });
  }, [positions, scrollKey, topKey]);

  const trackPosition = !!navigation || (!!positions && !!scrollKey);
  return (
    <ScrollView
      {...props}
      ref={scroller}
      onLayout={trackPosition ? (event) => {
        viewportHeight.current = event.nativeEvent.layout.height;
        restore();
      } : undefined}
      onContentSizeChange={trackPosition ? (_width, height) => {
        contentHeight.current = height;
        restore();
      } : undefined}
      onScroll={trackPosition ? track : undefined}
      onScrollEndDrag={trackPosition ? track : undefined}
      onMomentumScrollEnd={trackPosition ? track : undefined}
      scrollEventThrottle={trackPosition ? 32 : undefined}
    />
  );
}
