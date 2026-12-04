import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Icon, makeStyles, MIN_TOUCH, radius, space, Text, useColors } from '@/ui';
import type { Outline } from '../outlines';
import {
  IDENTITY,
  MARK_HIT_RADIUS,
  TAP_SLOP,
  dragTo,
  fitBox,
  hitMark,
  panBy,
  toFraction,
  toScreen,
  zoomAround,
  zoomStep,
  type Box,
  type Viewport,
} from '../viewport';
import { OutlineArt } from './OutlineArt';

export interface CanvasMark {
  id: string;
  /** The mark's number in the list and the PDF. */
  n: number;
  x: number;
  y: number;
  /** What a screen reader says for the mark (describe.ts markerDescription). */
  label: string;
}

const DOT = 28;

/**
 * The outline with its marks (functional spec §5.1): tap where the injury is, pinch or use the zoom
 * buttons to zoom, drag with one finger to pan when zoomed, and drag a mark to adjust it. Marks keep
 * a 44 pt touch target at any zoom. Everything here also has a non-gesture route (the list of marks,
 * "Add a mark by body area" and the move buttons on the mark), MOB-BODY-11.
 */
export function BodyCanvas({
  outline,
  marks,
  selectedId,
  editable,
  maxHeight,
  label,
  onTapOutline,
  onSelect,
  onMove,
}: {
  outline: Outline;
  marks: readonly CanvasMark[];
  selectedId: string | null;
  editable: boolean;
  maxHeight: number;
  label: string;
  onTapOutline: (x: number, y: number) => void;
  onSelect: (id: string) => void;
  onMove: (id: string, x: number, y: number) => Promise<void>;
}) {
  const styles = useStyles();
  const [canvasWidth, setCanvasWidth] = useState(0);
  const box = useMemo(() => fitBox(outline, { width: canvasWidth, height: maxHeight }), [outline, canvasWidth, maxHeight]);

  const vp = useSharedValue<Viewport>(IDENTITY);
  const start = useSharedValue<Viewport>(IDENTITY);
  const boxSV = useSharedValue<Box>(box);
  const marksSV = useSharedValue<{ id: string; x: number; y: number }[]>([]);
  const hit = useSharedValue(-1);
  const dragIndex = useSharedValue(-1);
  const dragStart = useSharedValue({ x: 0, y: 0 });
  const dragPos = useSharedValue({ x: 0, y: 0 });
  const canEdit = useSharedValue(editable);

  useEffect(() => {
    boxSV.set(box);
    vp.set(IDENTITY);
  }, [box, boxSV, vp, outline.id]);
  useEffect(() => {
    canEdit.set(editable);
  }, [editable, canEdit]);
  useEffect(() => {
    marksSV.set(marks.map((m) => ({ id: m.id, x: m.x, y: m.y })));
    // A move is saved: the new position comes back in the marks.
    dragIndex.set(-1);
  }, [marks, marksSV, dragIndex]);

  const commitDrag = (id: string, x: number, y: number) => {
    onMove(id, x, y).catch(() => {
      dragIndex.set(-1);
    });
  };

  const pinch = usePinchGesture({
    onActivate: () => {
      start.set(vp.get());
    },
    onUpdate: (e) => {
      vp.set(zoomAround(start.get(), start.get().scale * e.scale, e.focalX, e.focalY, boxSV.get()));
    },
  });

  const pan = usePanGesture({
    maxPointers: 1,
    minDistance: TAP_SLOP,
    onBegin: (e) => {
      hit.set(canEdit.get() ? hitMark(vp.get(), boxSV.get(), marksSV.get(), e.x, e.y) : -1);
      start.set(vp.get());
    },
    onActivate: () => {
      const i = hit.get();
      if (i >= 0) {
        dragStart.set({ x: marksSV.get()[i]!.x, y: marksSV.get()[i]!.y });
        dragPos.set(dragStart.get());
        dragIndex.set(i);
      }
    },
    onUpdate: (e) => {
      if (dragIndex.get() >= 0) dragPos.set(dragTo(vp.get(), boxSV.get(), dragStart.get(), e.translationX, e.translationY));
      else vp.set(panBy(start.get(), e.translationX, e.translationY, boxSV.get()));
    },
    onDeactivate: (e) => {
      const i = dragIndex.get();
      if (i < 0) return;
      if (e.canceled) {
        dragIndex.set(-1);
        return;
      }
      scheduleOnRN(commitDrag, marksSV.get()[i]!.id, dragPos.get().x, dragPos.get().y);
    },
    onFinalize: () => {
      hit.set(-1);
    },
  });

  const tap = useTapGesture({
    maxDistance: TAP_SLOP,
    onActivate: (e) => {
      const i = hitMark(vp.get(), boxSV.get(), marksSV.get(), e.x, e.y);
      if (i >= 0) {
        scheduleOnRN(onSelect, marksSV.get()[i]!.id);
        return;
      }
      if (!canEdit.get()) return;
      const f = toFraction(vp.get(), boxSV.get(), e.x, e.y);
      if (f) scheduleOnRN(onTapOutline, f.x, f.y);
    },
  });

  const gesture = useSimultaneousGestures(pinch, pan, tap);

  const contentStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: vp.get().tx }, { translateY: vp.get().ty }, { scale: vp.get().scale }],
  }));

  const zoom = (direction: 1 | -1) => {
    vp.set(zoomStep(vp.get(), direction, box));
  };

  const onLayout = (e: LayoutChangeEvent) => {
    const { width } = e.nativeEvent.layout;
    if (Math.abs(width - canvasWidth) > 0.5) setCanvasWidth(width);
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.drawing} onLayout={onLayout} testID="body-canvas-area">
        {box.width > 0 ? (
          <GestureHandlerRootView style={{ width: box.width, height: box.height }}>
            <GestureDetector gesture={gesture}>
              <View style={[styles.canvas, { width: box.width, height: box.height }]} testID="body-canvas">
                <Animated.View
                  style={[{ width: box.width, height: box.height, transformOrigin: 'top left' }, contentStyle]}
                  accessible
                  accessibilityRole="image"
                  accessibilityLabel={label}
                >
                  <OutlineArt outline={outline} width={box.width} height={box.height} />
                </Animated.View>
                {marks.map((m, i) => (
                  <MarkDot
                    key={m.id}
                    mark={m}
                    index={i}
                    selected={m.id === selectedId}
                    vp={vp}
                    box={boxSV}
                    dragIndex={dragIndex}
                    dragPos={dragPos}
                    onSelect={onSelect}
                  />
                ))}
              </View>
            </GestureDetector>
          </GestureHandlerRootView>
        ) : null}
      </View>
      {box.width > 0 ? (
        <View style={styles.zoom}>
          <ZoomButton icon="plus" label="Zoom in" onPress={() => zoom(1)} />
          <ZoomButton icon="minus" label="Zoom out" onPress={() => zoom(-1)} />
          <ZoomButton icon="fit-to-screen-outline" label="Show the whole outline" text="Fit" onPress={() => vp.set(IDENTITY)} />
        </View>
      ) : null}
    </View>
  );
}

function MarkDot({
  mark,
  index,
  selected,
  vp,
  box,
  dragIndex,
  dragPos,
  onSelect,
}: {
  mark: CanvasMark;
  index: number;
  selected: boolean;
  vp: SharedValue<Viewport>;
  box: SharedValue<Box>;
  dragIndex: SharedValue<number>;
  dragPos: SharedValue<{ x: number; y: number }>;
  onSelect: (id: string) => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  const { x, y } = mark;
  const style = useAnimatedStyle(() => {
    const f = dragIndex.get() === index ? dragPos.get() : { x, y };
    const p = toScreen(vp.get(), box.get(), f.x, f.y);
    return { transform: [{ translateX: p.x - MARK_HIT_RADIUS }, { translateY: p.y - MARK_HIT_RADIUS }] };
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.mark, style]}
      accessible
      accessibilityRole="button"
      accessibilityLabel={mark.label}
      accessibilityState={{ selected }}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={() => onSelect(mark.id)}
      testID={`mark-${mark.n}`}
    >
      <View style={[styles.dot, selected ? styles.dotSelected : null]}>
        <Text variant="caption" weight="700" color={selected ? colors.onInverse : colors.onPrimary} maxFontSizeMultiplier={1.2}>
          {String(mark.n)}
        </Text>
      </View>
    </Animated.View>
  );
}

function ZoomButton({ icon, label, text, onPress }: { icon: 'plus' | 'minus' | 'fit-to-screen-outline'; label: string; text?: string; onPress: () => void }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.zoomButton, pressed ? { backgroundColor: colors.primaryLight } : null]}
    >
      <Icon name={icon} color={colors.primary} />
      {text ? (
        <Text variant="label" color={colors.primary}>
          {text}
        </Text>
      ) : null}
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  wrap: { width: '100%', backgroundColor: colors.surface, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.borderLight, overflow: 'hidden' },
  drawing: { alignItems: 'center', paddingVertical: space.sm },
  canvas: { overflow: 'hidden' },
  mark: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: MARK_HIT_RADIUS * 2,
    height: MARK_HIT_RADIUS * 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    backgroundColor: colors.primary,
    borderWidth: 2,
    borderColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotSelected: { backgroundColor: colors.inverse, borderColor: colors.warning, borderWidth: 3 },
  zoom: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: space.sm,
    padding: space.sm,
    backgroundColor: colors.surfaceMuted,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.divider,
  },
  zoomButton: {
    minWidth: MIN_TOUCH,
    minHeight: MIN_TOUCH,
    flexDirection: 'row',
    gap: space.xs,
    paddingHorizontal: space.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
