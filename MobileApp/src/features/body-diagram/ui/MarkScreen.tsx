import { useEffect, useEffectEvent, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useDictation } from '@/features/visits/hooks';
import { appendDictated } from '@/features/visits/speech/append';
import type { Dictation, DictationState } from '@/features/visits/speech/dictation';
import { DictationButton } from '@/features/visits/ui/DictationButton';
import { useScreenProtection } from '@/platform/privacy';
import { useAppSession, useLiveQuery } from '@/runtime/SessionProvider';
import { Badge, Banner, Button, Card, ConfirmationCard, EmptyState, Field, FormSection, Icon, KeyValue, LoadingState, makeStyles, MIN_TOUCH, radius, Screen, Section, space, Text, useColors } from '@/ui';
import { areaLabel, sizeText, typeLabels } from '../describe';
import { VIEW_LABELS, type BodyMarker } from '../model';
import { formatTime } from '../pdf';
import { BODY_MESSAGES } from '../schema';
import { nudgeMarker, removeMarker, syncMarkerPhotos, unlinkPhoto, updateMarker, type MarkerDetails } from '../service';
import { markView, type MarkView, type PhotoRow } from '../view-model';
import { MoveButtons } from './DiagramScreen';
import { markPhotoCameraHref, SCALE_PROMPT } from './media-links';
import { errorText } from './messages';

/**
 * One mark's details (functional spec §5.1, §5.3; MOB-BODY-04, -05, -06): body area and injury
 * types from CCWIS's code tables, size, colour, shape or pattern, count, what the worker saw, the
 * child's own words and the caregiver's explanation, observed time and observer, and photos. Every
 * change is saved on the device at once.
 */
export function MarkScreen({ diagramId, markerId }: { diagramId: string; markerId: string }) {
  const styles = useStyles();
  useScreenProtection('body-diagram');
  const s = useAppSession();
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  // MOB-VIS-05: talk-to-text into the observations, as on the visit note.
  const { dictation, state: dictationState } = useDictation();
  const dictate = { dictation, state: dictationState };
  const q = useLiveQuery(({ db, clock }) => markView(db, diagramId, markerId, clock.now()), ['body_diagram', 'contact', 'case_record', 'ref_data', 'attachment'], [diagramId, markerId]);
  const v = q.data;

  // Photos taken for this mark in the camera screen join it; deleted ones leave it.
  const needsSync = !!v && v.diagram.editable && (v.unlinked.length > 0 || v.photos.some((p) => !p.attachment));
  useEffect(() => {
    if (needsSync) void syncMarkerPhotos(s.ctx, markerId).catch(() => undefined);
  }, [needsSync, s.ctx, markerId]);

  if (v === undefined) return <Screen>{q.error ? <Banner tone="error">{errorText(q.error)}</Banner> : <LoadingState />}</Screen>;
  if (v === null)
    return (
      <Screen>
        <EmptyState icon="lock-outline" title="This mark is not available">
          It is not on this device, or you do not have access to body diagrams.
        </EmptyState>
      </Screen>
    );

  const m = v.marker;
  const editable = v.diagram.editable;
  const save = async (patch: MarkerDetails) => {
    setMessage(null);
    try {
      await updateMarker(s.ctx, m.id, patch);
    } catch (e) {
      setMessage(errorText(e));
    }
  };
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await f();
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const observer = m.observedBy === s.ctx.userId ? s.ctx.userName : 'Another worker';
  const observed = `Observed ${formatTime(m.observedAt, s.ctx.timeZone)} by ${observer}`;
  const camera = editable ? markPhotoCameraHref(v, m) : null;

  return (
    <Screen>
      <Card>
        <View style={styles.head}>
          <Text variant="heading">{`Mark ${v.index + 1}`}</Text>
          <Badge label={v.diagram.status.label} tone={v.diagram.status.tone} />
        </View>
        <Text muted>{`${v.diagram.childName} · ${VIEW_LABELS[m.view]} view`}</Text>
      </Card>
      {message ? <Banner tone="error">{message}</Banner> : null}

      {editable ? (
        <>
          <AreaField v={v} onChange={(region) => void save({ region })} />
          <TypesField v={v} onChange={(types) => void save({ types })} />
          <FormSection title="Injury details">
            <View style={styles.pair}>
              <View style={styles.measurement}>
                <NumberDetail label="Length (cm)" value={m.lengthCm} error={v.errors.get('lengthCm')} message={BODY_MESSAGES.size} onSave={(lengthCm) => save({ lengthCm })} />
              </View>
              <View style={styles.measurement}>
                <NumberDetail label="Width (cm)" value={m.widthCm} error={v.errors.get('widthCm')} message={BODY_MESSAGES.size} onSave={(widthCm) => save({ widthCm })} />
              </View>
            </View>
            <TextDetail label="Colour" value={m.colour} max={500} error={v.errors.get('colour')} onSave={(colour) => save({ colour })} />
            <TextDetail label="Shape or pattern" value={m.pattern} max={500} error={v.errors.get('pattern')} onSave={(pattern) => save({ pattern })} />
            <NumberDetail
              label="Count"
              hint="How many injuries of this kind are in this place."
              value={m.count}
              integer
              error={v.errors.get('count')}
              message={BODY_MESSAGES.count}
              onSave={(count) => save({ count })}
            />
          </FormSection>
          <FormSection title="Observations">
            <TextDetail label="What you saw" value={m.description} max={4000} multiline dictate={dictate} error={v.errors.get('description')} onSave={(description) => save({ description })} />
            <TextDetail
              label="Child's own words"
              hint="Only if the child offered them spontaneously. Write them word for word."
              value={m.childStatement}
              max={4000}
              multiline
              dictate={dictate}
              error={v.errors.get('childStatement')}
              onSave={(childStatement) => save({ childStatement })}
            />
            <TextDetail
              label="Caregiver's explanation"
              value={m.caregiverExplanation}
              max={4000}
              multiline
              dictate={dictate}
              error={v.errors.get('caregiverExplanation')}
              onSave={(caregiverExplanation) => save({ caregiverExplanation })}
            />
            <Text variant="small" muted>{observed}</Text>
          </FormSection>
          <Card>
            <MoveButtons busy={busy} onNudge={(dx, dy) => void run(() => nudgeMarker(s.ctx, m.id, dx, dy))} />
          </Card>
        </>
      ) : (
        <FormSection title="Mark details" compact>
          <KeyValue label="Body area" value={areaLabel(v.diagram.labels, m.region)} />
          <KeyValue label="Injury type" value={typeLabels(v.diagram.labels, m.types)} />
          <KeyValue label="Size" value={sizeText(m)} />
          <KeyValue label="Colour" value={m.colour} />
          <KeyValue label="Shape or pattern" value={m.pattern} />
          <KeyValue label="Count" value={m.count === null ? null : String(m.count)} />
          <KeyValue label="What was seen" value={m.description} />
          <KeyValue label="Child's own words" value={m.childStatement} />
          <KeyValue label="Caregiver's explanation" value={m.caregiverExplanation} />
          <KeyValue label="Observed" value={observed.replace(/^Observed /, '')} />
        </FormSection>
      )}

      <Photos
        v={v}
        editable={editable}
        camera={camera}
        onCamera={(href) => router.push(href as Href)}
        onUnlink={(id) => void run(() => unlinkPhoto(s.ctx, m.id, id))}
      />

      {editable ? (
        confirmRemove ? (
          <ConfirmationCard
            title="Remove this mark?"
            cancelLabel="Keep it"
            confirmLabel="Remove"
            busy={busy}
            onCancel={() => setConfirmRemove(false)}
            onConfirm={() =>
              void run(async () => {
                await removeMarker(s.ctx, m.id);
                router.back();
              })
            }
          />
        ) : (
          <Button kind="quiet" icon="delete-outline" label="Remove this mark" onPress={() => setConfirmRemove(true)} />
        )
      ) : null}
    </Screen>
  );
}

// ----- fields -------------------------------------------------------------------------------------------

const SAVE_DELAY_MS = 500;

/**
 * A detail saved as the worker types (after a short pause), when the field loses focus, and when the
 * screen closes, so nothing typed is lost (MOB-VIS-03). While the field is not being edited it shows
 * the stored value. `parse` returns undefined for text that cannot be saved yet.
 */
function useDraftField<T>(value: T, format: (v: T) => string, parse: (t: string) => T | undefined, onSave: (v: T) => Promise<void>) {
  const [text, setText] = useState(() => format(value));
  const [shown, setShown] = useState(value);
  const [focused, setFocused] = useState(false);
  const [dirty, setDirty] = useState(false);
  if (!focused && !dirty && !Object.is(value, shown)) {
    setShown(value);
    setText(format(value));
  }
  const parsed = parse(text);
  const saveNow = () => {
    if (!dirty || parsed === undefined) return;
    setDirty(false);
    if (!Object.is(parsed, value)) void onSave(parsed);
  };
  const commit = useEffectEvent(saveNow);
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => commit(), SAVE_DELAY_MS);
    return () => clearTimeout(t);
  }, [text, dirty]);
  useEffect(() => () => commit(), []);
  return {
    text,
    invalid: parsed === undefined,
    onChangeText: (t: string) => {
      setText(t);
      setDirty(true);
    },
    /** MOB-VIS-05: dictated words go after what is there; saved as typing is. */
    append: (heard: string) => {
      setText((cur) => appendDictated(cur, heard));
      setDirty(true);
    },
    onFocus: () => setFocused(true),
    onBlur: () => {
      setFocused(false);
      saveNow();
    },
  };
}

const formatText = (v: string | null) => v ?? '';

function TextDetail({
  label,
  hint,
  value,
  max,
  multiline,
  dictate,
  error,
  onSave,
}: {
  label: string;
  hint?: string;
  value: string | null;
  max: number;
  multiline?: boolean;
  /** MOB-VIS-05: a Dictate button under the field. */
  dictate?: { dictation: Dictation; state: DictationState };
  error?: string;
  onSave: (v: string | null) => Promise<void>;
}) {
  const styles = useStyles();
  const f = useDraftField(value, formatText, (t) => (t.length > max ? undefined : t.trim() === '' ? null : t), onSave);
  const field = (
    <Field
      label={label}
      hint={hint}
      value={f.text}
      multiline={multiline}
      error={f.invalid ? BODY_MESSAGES.tooLong(max) : (error ?? null)}
      style={multiline ? styles.multiline : undefined}
      textAlignVertical={multiline ? 'top' : 'center'}
      onFocus={f.onFocus}
      onBlur={f.onBlur}
      onChangeText={f.onChangeText}
    />
  );
  if (!dictate) return field;
  return (
    <View style={styles.dictated}>
      {field}
      <DictationButton dictation={dictate.dictation} state={dictate.state} field={label} label={label} onHeard={f.append} />
    </View>
  );
}

const formatNumber = (v: number | null) => (v === null ? '' : String(v));

function NumberDetail({
  label,
  hint,
  value,
  integer,
  error,
  message,
  onSave,
}: {
  label: string;
  hint?: string;
  value: number | null;
  integer?: boolean;
  error?: string;
  message: string;
  onSave: (v: number | null) => Promise<void>;
}) {
  const f = useDraftField(value, formatNumber, (t) => parseNumber(t, !!integer), onSave);
  return (
    <Field
      label={label}
      hint={hint}
      value={f.text}
      keyboardType={integer ? 'number-pad' : 'decimal-pad'}
      inputMode={integer ? 'numeric' : 'decimal'}
      error={f.invalid ? message : (error ?? null)}
      onFocus={f.onFocus}
      onBlur={f.onBlur}
      onChangeText={f.onChangeText}
    />
  );
}

/** '' is no value; otherwise a number above 0 (a whole number of 1 or more for a count). Undefined when not valid. */
export function parseNumber(text: string, integer: boolean): number | null | undefined {
  const t = text.trim().replace(',', '.');
  if (t === '') return null;
  if (!/^\d*\.?\d+$|^\d+\.$/.test(t)) return undefined;
  const n = Number(t);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  if (integer && !Number.isInteger(n)) return undefined;
  return n;
}

function AreaField({ v, onChange }: { v: MarkView; onChange: (region: string) => void }) {
  const colors = useColors();
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const m = v.marker;
  const error = v.errors.get('region');
  return (
    <FormSection title="Body area" compact>
      <Text>{areaLabel(v.diagram.labels, m.region)}</Text>
      <Text variant="small" muted>
        Filled in from where the mark is. Change it if it is not right.
      </Text>
      {error ? (
        <Text variant="small" color={colors.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      {open ? (
        <View accessibilityRole="radiogroup" style={styles.choices}>
          {v.areaChoices.map((a) => (
            <Choice
              key={a.key}
              role="radio"
              label={a.label}
              checked={a.key === m.region}
              onPress={() => {
                onChange(a.key);
                setOpen(false);
              }}
            />
          ))}
        </View>
      ) : (
        <Button kind="secondary" label="Change the body area" onPress={() => setOpen(true)} />
      )}
    </FormSection>
  );
}

function TypesField({ v, onChange }: { v: MarkView; onChange: (types: string[]) => void }) {
  const colors = useColors();
  const styles = useStyles();
  const m = v.marker;
  const error = v.errors.get('types');
  const known = new Set(v.typeChoices.map((t) => t.key));
  // A key the table no longer has stays visible so the worker can clear it (MOB-BODY-04).
  const choices = [...v.typeChoices, ...m.types.filter((k) => !known.has(k)).map((k) => ({ key: k, label: `${k} (no longer in the list)` }))];
  return (
    <FormSection title="Injury type" compact>
      <Text variant="small" muted>
        Choose one or more.
      </Text>
      {error ? (
        <Text variant="small" color={colors.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      {choices.length === 0 ? (
        <Banner tone="warning">The injury type list is not on this device yet. It downloads with your cases the next time CCWIS is reachable.</Banner>
      ) : (
        <View style={styles.choices}>
          {choices.map((t) => {
            const on = m.types.includes(t.key);
            return (
              <Choice
                key={t.key}
                role="checkbox"
                label={t.label}
                checked={on}
                onPress={() => onChange(on ? m.types.filter((k) => k !== t.key) : [...m.types, t.key])}
              />
            );
          })}
        </View>
      )}
    </FormSection>
  );
}

function Choice({ role, label, checked, onPress }: { role: 'radio' | 'checkbox'; label: string; checked: boolean; onPress: () => void }) {
  const colors = useColors();
  const styles = useStyles();
  const icon =
    role === 'radio' ? (checked ? 'radiobox-marked' : 'radiobox-blank') : checked ? 'checkbox-marked' : 'checkbox-blank-outline';
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.choice, (checked || pressed) && styles.selectedChoice]}
    >
      <Icon name={icon} color={colors.primary} />
      <Text style={styles.flex}>{label}</Text>
    </Pressable>
  );
}

function photoState(p: PhotoRow): string {
  const a = p.attachment;
  if (!a) return 'Not on this device';
  switch (a.state) {
    case 'captured':
      return 'Saved on this device. It is sent after the diagram.';
    case 'complete':
      return 'In CCWIS';
    case 'attention':
      return 'Needs attention';
    default:
      return 'Sending';
  }
}

function Photos({
  v,
  editable,
  camera,
  onCamera,
  onUnlink,
}: {
  v: MarkView;
  editable: boolean;
  camera: string | null;
  onCamera: (href: string) => void;
  onUnlink: (id: string) => void;
}) {
  const m: BodyMarker = v.marker;
  return (
    <Section title={`Photos (${v.photos.length})`}>
      <Text variant="small" muted>
        Stored in CCWIS as documents of the visit note in the restricted injury category.
      </Text>
      {v.photos.map((p) => {
        const ownedHere = p.attachment?.ownerType === 'body-marker' && p.attachment.ownerId === m.id;
        return (
          <Card key={p.id}>
            <Text variant="label">{p.label}</Text>
            <Text variant="small" muted>
              {photoState(p)}
            </Text>
            {editable && !ownedHere ? <Button kind="quiet" label="Remove from this mark" onPress={() => onUnlink(p.id)} /> : null}
          </Card>
        );
      })}
      {camera ? (
        <>
          <Banner tone="info">{SCALE_PROMPT}</Banner>
          <Button icon="camera-outline" label="Take a photo" onPress={() => onCamera(camera)} />
        </>
      ) : null}
    </Section>
  );
}

const useStyles = makeStyles((colors) => ({
  dictated: { gap: space.sm },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  flex: { flex: 1 },
  pair: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  measurement: { flexBasis: 108, flexGrow: 1 },
  multiline: { minHeight: 96, paddingTop: space.sm },
  choices: { backgroundColor: colors.surfaceMuted, borderRadius: radius.lg, padding: space.xs, gap: space.xxs },
  choice: { minHeight: MIN_TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.md },
  selectedChoice: { backgroundColor: colors.primaryLight },
}));
