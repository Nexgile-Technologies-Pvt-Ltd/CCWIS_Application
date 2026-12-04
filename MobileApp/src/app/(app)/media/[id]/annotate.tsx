import { useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MARK_COLOURS, MAX_COMMENT_LENGTH, MAX_LABEL_LENGTH, MAX_SHAPES, type AnnotationProblem, type Shape } from '@/features/media/annotations';
import { getAttachmentView, saveAnnotation, type AttachmentView } from '@/features/media/api';
import { LINE_WIDTHS, dragToShape, fitBox, type Box, type Colour, type Pt, type Tool } from '@/features/media/ui/draw';
import { actionError } from '@/features/media/ui/format';
import { useMediaContext, useVaultImage } from '@/features/media/ui/hooks';
import { MarksLayer } from '@/features/media/ui/parts';
import { useDictation } from '@/features/visits/hooks';
import { appendDictated } from '@/features/visits/speech/append';
import { DictationButton } from '@/features/visits/ui/DictationButton';
import { useLiveQuery } from '@/runtime/SessionProvider';
import { Banner, Button, EmptyState, Field, fixedColors, Icon, type IconName, LoadingState, makeStyles, MIN_TOUCH, radius, Screen, space, Text, useColors } from '@/ui';

const COLOUR_NAMES: Record<Colour, string> = { '#d83933': 'Red', '#ffbe2e': 'Yellow', '#00bde3': 'Blue', '#ffffff': 'White', '#1b1b1b': 'Black' };
const TOOLS: { key: Tool; label: string; icon: IconName }[] = [
  { key: 'pen', label: 'Draw', icon: 'draw' },
  { key: 'arrow', label: 'Arrow', icon: 'arrow-top-right' },
  { key: 'ellipse', label: 'Circle', icon: 'circle-outline' },
];
const WIDTHS: { key: keyof typeof LINE_WIDTHS; label: string }[] = [
  { key: 'thin', label: 'Thin' },
  { key: 'medium', label: 'Medium' },
  { key: 'thick', label: 'Thick' },
];

/**
 * Marks, a label and a comment on a photo (MOB-ATT-07, BA1035). The original photo is never changed:
 * marks are stored beside it in fractions of the photo, and sent as file.annotate once CCWIS holds
 * the photo (server change C20). Drag to draw a line, an arrow or a circle.
 */
export default function AnnotateScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useLiveQuery(async (s) => (id ? getAttachmentView(s.db, id) : null), ['attachment', 'annotation'], [id]);
  if (q.data === undefined) return (
    <Screen>
      <Stack.Screen options={{ title: 'Marks' }} />
      {q.error ? <Banner tone="error">The photo could not be opened on this device.</Banner> : <LoadingState />}
    </Screen>
  );
  if (!q.data || q.data.attachment.kind !== 'photo') {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Marks' }} />
        <EmptyState icon="image-off-outline" title="Only photos can be marked" />
      </Screen>
    );
  }
  return <Editor view={q.data} />;
}

function Editor({ view }: { view: AttachmentView }) {
  const styles = useStyles();
  const a = view.attachment;
  const router = useRouter();
  const ctx = useMediaContext();
  const insets = useSafeAreaInsets();
  const photo = useVaultImage(a.id, 'full', a.contentType);

  const [step, setStep] = useState<'draw' | 'describe'>('draw');
  const [shapes, setShapes] = useState<Shape[]>(() => [...(view.annotation?.shapes ?? [])]);
  const [label, setLabel] = useState(view.annotation?.label ?? '');
  const [comment, setComment] = useState(view.annotation?.comment ?? '');
  // MOB-VIS-05: talk-to-text into the comment.
  const { dictation, state: dictationState } = useDictation();
  const [tool, setTool] = useState<Tool>('pen');
  const [colour, setColour] = useState<Colour>(MARK_COLOURS[0]);
  const [width, setWidth] = useState<keyof typeof LINE_WIDTHS>('medium');
  const [frame, setFrame] = useState<Box>({ width: 0, height: 0 });
  const [draft, setDraft] = useState<Shape | null>(null);
  const [problems, setProblems] = useState<readonly AnnotationProblem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const box = fitBox({ width: view.file?.width ?? null, height: view.file?.height ?? null }, frame);
  const full = shapes.length >= MAX_SHAPES;

  // Touch handling with the responder props (no gesture-handler root in the shell). A drag draws.
  const points = useRef<Pt[]>([]);
  const style = { colour, width: LINE_WIDTHS[width] };
  const responder = {
    onStartShouldSetResponder: () => !full,
    onMoveShouldSetResponder: () => !full,
    onResponderTerminationRequest: () => false,
    onResponderGrant: (e: GestureResponderEvent) => {
      points.current = [{ x: e.nativeEvent.locationX, y: e.nativeEvent.locationY }];
    },
    onResponderMove: (e: GestureResponderEvent) => {
      points.current.push({ x: e.nativeEvent.locationX, y: e.nativeEvent.locationY });
      setDraft(dragToShape(tool, points.current, box, style));
    },
    onResponderRelease: () => {
      const shape = dragToShape(tool, points.current, box, style);
      points.current = [];
      setDraft(null);
      if (shape) setShapes((all) => (all.length < MAX_SHAPES ? [...all, shape] : all));
    },
    onResponderTerminate: () => {
      points.current = [];
      setDraft(null);
    },
  };

  const onFrame = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    setFrame((f) => (f.width === w && f.height === h ? f : { width: w, height: h }));
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    setProblems([]);
    try {
      const r = await saveAnnotation(ctx, a.id, { shapes, label: label.trim() || null, comment: comment.trim() || null });
      if (r.ok) router.back();
      else {
        setProblems(r.problems);
        if (r.problems.some((p) => p.field === 'shapes' && p.code !== 'REQUIRED')) setStep('draw');
      }
    } catch (e) {
      setError(actionError(e));
    } finally {
      setBusy(false);
    }
  };

  const problem = (f: AnnotationProblem['field']) => problems.find((p) => p.field === f)?.message ?? null;

  if (step === 'describe') {
    const previewBox = fitBox({ width: view.file?.width ?? null, height: view.file?.height ?? null }, { width: 320, height: 240 });
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Label and comment' }} />
        {photo.uri ? (
          <View style={[styles.previewPhoto, previewBox]} accessible accessibilityLabel={`Photo with ${shapes.length} marks`}>
            <Image source={{ uri: photo.uri }} style={previewBox} resizeMode="contain" />
            <MarksLayer shapes={shapes} box={previewBox} />
          </View>
        ) : null}
        {error ? <Banner tone="error">{error}</Banner> : null}
        {problem('shapes') ? <Banner tone="error">{problem('shapes')!}</Banner> : null}
        <Field label="Label" hint="A short name for what the photo shows." value={label} onChangeText={setLabel} maxLength={MAX_LABEL_LENGTH} error={problem('label')} />
        <Field
          label="Comment"
          value={comment}
          onChangeText={setComment}
          maxLength={MAX_COMMENT_LENGTH}
          multiline
          numberOfLines={5}
          textAlignVertical="top"
          style={styles.comment}
          error={problem('comment')}
        />
        <DictationButton
          dictation={dictation}
          state={dictationState}
          field="annotation-comment"
          label="Comment"
          onHeard={(t) => setComment((cur) => appendDictated(cur, t).slice(0, MAX_COMMENT_LENGTH))}
        />
        <Text variant="small" muted>
          The original photo does not change. The marks, label and comment are saved beside it and sent to CCWIS with the photo.
        </Text>
        <View style={styles.stack}>
          <Button label="Save" icon="content-save-outline" busy={busy} onPress={() => void save()} block />
          <Button kind="secondary" label="Back to the marks" icon="draw" onPress={() => setStep('draw')} disabled={busy} block />
        </View>
      </Screen>
    );
  }

  return (
    <View style={[styles.fill, { paddingBottom: insets.bottom }]}>
      <Stack.Screen options={{ title: 'Marks' }} />
      <View style={styles.toolbar}>
        <View style={styles.toolRow} accessibilityRole="radiogroup" accessibilityLabel="Tool">
          {TOOLS.map((t) => (
            <Chip key={t.key} label={t.label} icon={t.icon} on={tool === t.key} onPress={() => setTool(t.key)} />
          ))}
          {WIDTHS.map((w) => (
            <Chip key={w.key} label={w.label} on={width === w.key} onPress={() => setWidth(w.key)} />
          ))}
        </View>
        <View style={styles.toolRow} accessibilityRole="radiogroup" accessibilityLabel="Colour">
          {MARK_COLOURS.map((c) => (
            <Pressable
              key={c}
              onPress={() => setColour(c)}
              accessibilityRole="radio"
              accessibilityLabel={COLOUR_NAMES[c]}
              accessibilityState={{ checked: colour === c }}
              style={[styles.swatchHit, colour === c ? styles.swatchOn : null]}
            >
              <View style={[styles.swatch, { backgroundColor: c }]} />
            </Pressable>
          ))}
        </View>
      </View>

      <View style={styles.canvasFrame} onLayout={onFrame}>
        {photo.uri && box.width > 0 ? (
          <View
            style={{ width: box.width, height: box.height }}
            {...responder}
            accessible
            accessibilityLabel={`Photo, ${shapes.length} marks. Drag on the photo to draw.`}
          >
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <Image source={{ uri: photo.uri }} style={{ width: box.width, height: box.height }} resizeMode="contain" />
              <MarksLayer shapes={shapes} box={box} draft={draft} />
            </View>
          </View>
        ) : (
          photo.failed ? <Text color={fixedColors.white}>The photo could not be opened on this device.</Text> : <LoadingState label="Opening the photo…" />
        )}
      </View>

      {full ? (
        <Text color={fixedColors.white} center style={styles.note}>
          {`A photo can have up to ${MAX_SHAPES} marks.`}
        </Text>
      ) : null}
      <View style={styles.bottom}>
        <Button
          kind="secondary"
          icon="undo"
          label="Undo"
          onPress={() => setShapes((all) => all.slice(0, -1))}
          disabled={!shapes.length}
        />
        <Button kind="secondary" icon="eraser" label="Clear" onPress={() => setShapes([])} disabled={!shapes.length} />
        <Button icon="arrow-right" label="Next" onPress={() => setStep('describe')} />
      </View>
    </View>
  );
}

function Chip({ label, icon, on, onPress }: { label: string; icon?: IconName; on: boolean; onPress: () => void }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      style={({ pressed }) => [styles.chip, on ? styles.chipOn : null, pressed ? styles.chipPressed : null]}
    >
      {icon ? <Icon name={icon} size={20} color={on ? colors.onPrimary : colors.primary} /> : null}
      <Text variant="small" weight="600" color={on ? colors.onPrimary : colors.primary}>
        {label}
      </Text>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  fill: { flex: 1, backgroundColor: '#000' },
  stack: { gap: space.sm },
  toolbar: { gap: space.xs, padding: space.sm, backgroundColor: colors.surface },
  toolRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, alignItems: 'center' },
  chip: {
    minHeight: MIN_TOUCH,
    minWidth: MIN_TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  chipOn: { backgroundColor: colors.primary },
  chipPressed: { opacity: 0.8 },
  swatchHit: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, borderWidth: 2, borderColor: 'transparent' },
  swatchOn: { borderColor: colors.primary },
  swatch: { width: 30, height: 30, borderRadius: 15, borderWidth: 1, borderColor: colors.border },
  canvasFrame: { flex: 1, alignItems: 'center', justifyContent: 'center', margin: space.sm },
  note: { paddingHorizontal: space.md },
  bottom: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: space.sm, padding: space.sm, backgroundColor: colors.surface },
  previewPhoto: { alignSelf: 'center', backgroundColor: '#000' },
  comment: { minHeight: 120 },
}));
