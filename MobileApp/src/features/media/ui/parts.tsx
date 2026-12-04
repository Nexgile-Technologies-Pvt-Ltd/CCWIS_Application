import { Image, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Badge, Field, Icon, makeStyles, MIN_TOUCH, radius, space, Text, useColors } from '@/ui';
import type { Shape } from '../annotations';
import type { AttachmentView } from '../api';
import type { FieldProblem } from '../rules';
import { shapeToSvg, type Box } from './draw';
import { kindIcon, kindLabel, statusShort, statusTone } from './format';
import { useVaultImage } from './hooks';

/** A file's compressed preview (MOB-ATT-08), or its kind's icon when it has none (video, audio, documents). */
export function Thumb({ view, size = 64 }: { view: AttachmentView; size?: number }) {
  const colors = useColors();
  const styles = useStyles();
  const a = view.attachment;
  const img = useVaultImage(a.previewPath ? a.id : null, 'preview');
  const box = { width: size, height: size, borderRadius: radius.md };
  if (img.uri) return <Image source={{ uri: img.uri }} style={[box, styles.thumbImage]} accessibilityIgnoresInvertColors accessible={false} />;
  return (
    <View style={[box, styles.thumbIcon]} accessible={false}>
      <Icon name={kindIcon(a.kind)} size={Math.round(size * 0.45)} color={colors.primary} />
    </View>
  );
}

export function StatusBadge({ view }: { view: AttachmentView }) {
  return <Badge label={statusShort(view.status)} tone={statusTone(view.status)} />;
}

/** One file in a list: preview, title, kind and status. */
export function FileRow({ view, onPress, last }: { view: AttachmentView; onPress: () => void; last?: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  const a = view.attachment;
  const marked = view.annotation && (view.annotation.shapes.length || view.annotation.label || view.annotation.comment);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${a.title}. ${kindLabel(a.kind)}. ${view.status.label}${marked ? '. Has marks' : ''}`}
      style={({ pressed }) => [styles.row, !last ? styles.divider : null, pressed ? styles.pressed : null]}
    >
      <Thumb view={view} />
      <View style={styles.rowBody}>
        <Text variant="label" numberOfLines={2}>
          {a.title}
        </Text>
        <Text variant="small" muted>
          {marked ? `${kindLabel(a.kind)} · marked` : kindLabel(a.kind)}
        </Text>
        <View style={styles.badges}>
          <StatusBadge view={view} />
        </View>
      </View>
      <Icon name="chevron-right" color={colors.textMuted} />
    </Pressable>
  );
}

/** Pick one of a few values; each row is a radio button at least 48 dp tall. */
export function ChoiceList<T extends string>({
  label,
  options,
  value,
  onChange,
  error,
}: {
  label: string;
  options: readonly { key: T; label: string }[];
  value: T | null;
  onChange: (v: T) => void;
  error?: string | null;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.choices} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text variant="label">{label}</Text>
      {error ? (
        <Text variant="small" color={colors.error}>
          {error}
        </Text>
      ) : null}
      <View style={[styles.choiceGroup, error ? styles.choiceGroupError : null]}>
        {options.map((o, i) => {
          const on = o.key === value;
          return (
            <Pressable
              key={o.key}
              onPress={() => onChange(o.key)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={o.label}
              style={({ pressed }) => [styles.choice, i < options.length - 1 ? styles.divider : null, pressed ? styles.pressed : null]}
            >
              <Icon name={on ? 'radiobox-marked' : 'radiobox-blank'} color={on ? colors.primary : colors.textMuted} />
              <Text style={styles.flex}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Title and category of a file (MOB-ATT-02). A category the linking feature fixed is shown, not offered. */
export function DetailsForm({
  title,
  onTitle,
  category,
  onCategory,
  categories,
  fixedCategory,
  problems,
}: {
  title: string;
  onTitle: (v: string) => void;
  category: string | null;
  onCategory: (v: string) => void;
  categories: readonly { key: string; label: string }[];
  fixedCategory?: string | null;
  problems: readonly FieldProblem[];
}) {
  const colors = useColors();
  const styles = useStyles();
  const err = (f: FieldProblem['field']) => problems.find((p) => p.field === f)?.message ?? null;
  const other = problems.filter((p) => p.field !== 'title' && p.field !== 'category');
  return (
    <View style={styles.form}>
      <Field label="Title" required value={title} onChangeText={onTitle} error={err('title')} maxLength={200} autoCapitalize="sentences" returnKeyType="done" />
      {fixedCategory ? (
        <View style={styles.fixed}>
          <Text variant="label">Category</Text>
          <Text>{categories.find((c) => c.key === fixedCategory)?.label ?? categoryText(fixedCategory)}</Text>
        </View>
      ) : (
        <ChoiceList label="Category" options={categories} value={category} onChange={onCategory} error={err('category')} />
      )}
      {other.map((p) => (
        <Text key={p.field} color={colors.error}>
          {p.message}
        </Text>
      ))}
    </View>
  );
}

/** "injury-media" → "Injury media", for a category the agency table does not list. */
export function categoryText(key: string): string {
  const t = key.replace(/[-_]+/g, ' ').trim();
  return t ? t[0]!.toUpperCase() + t.slice(1) : key;
}

/** The photo's marks drawn over it at its display size. Decorative: the label and comment carry the meaning. */
export function MarksLayer({ shapes, box, draft }: { shapes: readonly Shape[]; box: Box; draft?: Shape | null }) {
  const all = draft ? [...shapes, draft] : shapes;
  return (
    <Svg width={box.width} height={box.height} style={StyleSheet.absoluteFill} pointerEvents="none" accessible={false}>
      {all.map((s, i) => {
        const p = shapeToSvg(s, box);
        return <Path key={i} d={p.d} stroke={p.colour} strokeWidth={p.strokeWidth} strokeLinecap="round" strokeLinejoin="round" fill="none" />;
      })}
    </Svg>
  );
}

const useStyles = makeStyles((colors) => ({
  flex: { flex: 1 },
  thumbImage: { backgroundColor: colors.borderLight },
  thumbIcon: { backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  row: { minHeight: MIN_TOUCH + 24, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  rowBody: { flex: 1, gap: space.xxs },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, paddingTop: space.xxs },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  pressed: { backgroundColor: colors.primaryLight },
  choices: { gap: space.xs },
  choiceGroup: { backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  choiceGroupError: { borderColor: colors.error, borderWidth: 2 },
  choice: { minHeight: MIN_TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, paddingVertical: space.sm },
  form: { gap: space.lg },
  fixed: { gap: space.xs },
}));
