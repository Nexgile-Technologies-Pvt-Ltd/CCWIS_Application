import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { formatDate, fromZonedWallClock, zonedParts } from '@/core/util/time';
import { isVisible, type ErrorDetail, type FieldDefinition, type FieldValue, type FormDefinition, type FormResponse, type SectionDefinition } from '@/core/shared';
import { Button, Card, DateTimeField, Field, FormSection, Icon, KeyValue, makeStyles, MIN_TOUCH, radius, space, Text, useColors } from '@/ui';
import { reportActivity } from '@/runtime/activity';
import { useDictation } from '@/features/visits/hooks';
import { appendDictated } from '@/features/visits/speech/append';
import type { Dictation, DictationState } from '@/features/visits/speech/dictation';
import { DictationButton } from '@/features/visits/ui/DictationButton';
import type { AssessmentSignatureRequest } from './AssessmentSignature';
import { CheckRow, MultiChoice, SingleChoice, type Option } from './Choice';
import { SignatureImage } from './SignaturePad';

/**
 * Renders a CCWIS form definition (packages/engine-forms types) for the device: the same sections,
 * fields, conditions, grids and repeating sections the web's form renderer shows, answered into the
 * same response shape, so CCWIS's own engine checks it on the device and again at sync (MOB-FORM-01).
 * Decision fields offer only their manual choices; CCWIS works out the decision itself when it saves.
 */

type Cell = string | number | boolean | null;
type Row = Readonly<Record<string, Cell>>;

export interface RendererProps {
  definition: FormDefinition;
  answers: FormResponse;
  onChange: (next: FormResponse) => void;
  onSign: (request: AssessmentSignatureRequest) => void;
  readOnly: boolean;
  errors: readonly ErrorDetail[];
  /** Option lists by code table or people list (`case.persons`, `case.children`), with labels. */
  options: Readonly<Record<string, readonly Option[]>>;
  /** Per-person attributes for `fillFrom` cells (age, clientId, dob). */
  attributes: Readonly<Record<string, Readonly<Record<string, string>>>>;
  timeZone: string;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Where an answer is: a field of the form, or a field of a repeat section's row. */
type AnswerPath = readonly [string] | readonly [string, number, string];

/** MOB-VIS-05: talk-to-text for the form's text areas; one dictation for the whole form. */
interface Dictate {
  dictation: Dictation;
  state: DictationState;
  append: (path: AnswerPath, heard: string, max?: number) => void;
}
const DictateContext = createContext<Dictate | null>(null);

function dateToMs(v: unknown, tz: string): number | null {
  if (typeof v !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(v);
  if (!m) return null;
  return fromZonedWallClock({ year: +m[1]!, month: +m[2]!, day: +m[3]!, hour: m[4] ? +m[4] : 12, minute: m[5] ? +m[5] : 0 }, tz);
}

function msToDate(ms: number, tz: string, withTime: boolean): string {
  const p = zonedParts(ms, tz);
  const day = `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
  return withTime ? `${day}T${pad2(p.hour)}:${pad2(p.minute)}` : day;
}

function optionsFor(field: FieldDefinition, props: RendererProps): Option[] {
  if (field.type === 'rating') return (field.scale?.anchors ?? []).map((a) => ({ key: String(a.value), label: field.scale?.showValues === false ? a.label : `${a.value} – ${a.label}` }));
  const table = field.optionsFrom ?? field.codeTable;
  const list = table ? [...(props.options[table] ?? [])] : [];
  if (field.type === 'decision' && field.decision) {
    const manual = new Set(field.decision.manual);
    return list.map((o) => (manual.has(o.key) ? o : { ...o, disabled: true }));
  }
  return list;
}

function errorFor(errors: readonly ErrorDetail[], id: string): string | null {
  const e = errors.find((x) => x.field === id);
  return e ? e.message : null;
}

/** One answer: a field of the form, a grid cell or a repeating section's field. */
function Input({
  field,
  value,
  set,
  error,
  props,
  scope,
  path,
  compact = false,
}: {
  field: FieldDefinition;
  value: FieldValue | undefined;
  set: (v: FieldValue | undefined) => void;
  error: string | null;
  props: RendererProps;
  /** The row the field is in (conditions and fillFrom name the row's own fields). */
  scope?: Row;
  /** Where the answer is kept, for dictation (MOB-VIS-05). */
  path?: AnswerPath;
  compact?: boolean;
}) {
  const styles = useStyles();
  const ro = props.readOnly || !!field.readOnly;
  const dictate = useContext(DictateContext);
  const tz = props.timeZone;

  if (field.fillFrom && scope) {
    const person = scope[field.fillFrom.column];
    const filled = typeof person === 'string' ? props.attributes[person]?.[field.fillFrom.attribute] : undefined;
    if (!field.fillFrom.editable || value === undefined || value === null) return <KeyValue label={field.label} value={filled ?? (value as string) ?? null} />;
  }

  switch (field.type) {
    case 'guidance':
      return (
        <View style={styles.guidance}>
          <Text variant="label">{field.label}</Text>
          {field.text ? <Text>{field.text}</Text> : null}
          {(field.items ?? []).map((item, i) => (
            <Text key={i}>{`${i + 1}. ${item}`}</Text>
          ))}
          {field.table ? (
            <View style={styles.table} accessibilityRole="summary">
              <Text variant="small" weight="600">
                {field.table.columns.join(' · ')}
              </Text>
              {field.table.rows.map((r, i) => (
                <Text key={i} variant="small">
                  {r.join(' · ')}
                </Text>
              ))}
            </View>
          ) : null}
        </View>
      );
    case 'checkbox':
      return <CheckRow label={`${field.label}${field.required ? ' *' : ''}`} value={value === true} onChange={(v) => set(v)} error={error} readOnly={ro} />;
    case 'select':
    case 'radio':
    case 'decision':
    case 'rating': {
      const choiceError = field.type === 'radio' && field.codeTable === 'yes-no' && error === `${field.label} is required`
        ? 'Select Yes or No.'
        : error;
      return (
        <SingleChoice
          label={field.label}
          required={field.required}
          error={choiceError}
          readOnly={ro}
          compact={compact && field.type === 'select'}
          options={optionsFor(field, props)}
          value={value as string | number | null | undefined}
          hint={
            field.type === 'decision'
              ? 'CCWIS works out this decision from the answers when it saves; you may choose only the options shown as available.'
              : field.optionsFrom === 'case.documents'
                ? 'Attach a document of the case from CCWIS on the web; the device does not hold the case documents.'
                : undefined
          }
          onChange={(v) => set(v === null ? undefined : field.type === 'rating' ? Number(v) : v)}
        />
      );
    }
    case 'multiselect':
      return (
        <MultiChoice
          label={field.label}
          required={field.required}
          error={error}
          readOnly={ro}
          options={optionsFor(field, props)}
          value={Array.isArray(value) ? (value as string[]) : []}
          onChange={(v) => set(v.length ? v : undefined)}
        />
      );
    case 'date':
    case 'datetime': {
      const label = compact && field.key === 'dob' ? 'Date of birth' : field.label;
      return ro ? (
        <KeyValue label={label} value={(value as string) ?? null} />
      ) : (
        <DateTimeField
          label={label}
          required={field.required}
          error={error}
          mode={field.type === 'date' ? 'date' : 'datetime'}
          timeZone={tz}
          value={dateToMs(value, tz)}
          clearable
          compact={compact}
          stackActions={!compact}
          onChange={(ms) => set(ms === null ? undefined : msToDate(ms, tz, field.type === 'datetime'))}
        />
      );
    }
    case 'signature':
      return <SignatureField field={field} value={value} set={set} error={error} readOnly={ro} onSign={props.onSign} />;
    case 'grid':
      return <Grid field={field} value={value} set={set} error={error} props={props} />;
    case 'checklist':
      return <Checklist field={field} value={value} set={set} error={error} props={props} />;
    case 'number':
    case 'currency': {
      const cents = field.type === 'currency';
      const shown = typeof value === 'number' ? (cents ? (value / 100).toFixed(2) : String(value)) : '';
      return ro ? (
        <KeyValue label={field.label} value={shown || null} />
      ) : (
        <NumberField label={cents ? `${field.label} ($)` : field.label} required={field.required} error={error} initial={shown} onChange={(n) => set(n === null ? undefined : cents ? Math.round(n * 100) : n)} />
      );
    }
    default: {
      // text, textarea, phone, ssn
      const multiline = field.type === 'textarea';
      const input = ro ? (
        <KeyValue label={field.label} value={(value as string) ?? null} />
      ) : (
        <Field
          label={field.label}
          required={field.required}
          error={error}
          value={typeof value === 'string' ? value : ''}
          onChangeText={(t) => set(t === '' ? undefined : t)}
          multiline={multiline}
          maxLength={field.maxLength}
          keyboardType={field.type === 'phone' ? 'phone-pad' : field.type === 'ssn' ? 'number-pad' : 'default'}
          style={multiline ? styles.multiline : undefined}
          textAlignVertical={multiline ? 'top' : undefined}
          autoCorrect={field.type === 'text' || multiline}
          secureTextEntry={field.sensitivity === 'pii' && field.type === 'ssn'}
        />
      );
      // MOB-VIS-05: a narrative answer (a text area) can be dictated.
      if (ro || !multiline || !dictate || !path) return input;
      return (
        <View style={styles.dictated}>
          {input}
          <DictationButton
            dictation={dictate.dictation}
            state={dictate.state}
            field={path.join('.')}
            label={field.label}
            block
            onHeard={(t) => dictate.append(path, t, field.maxLength)}
          />
        </View>
      );
    }
  }
}

function SignatureField({
  field,
  value,
  set,
  error,
  readOnly,
  onSign,
}: {
  field: FieldDefinition;
  value: FieldValue | undefined;
  set: (value: FieldValue | undefined) => void;
  error: string | null;
  readOnly: boolean;
  onSign: RendererProps['onSign'];
}) {
  const colors = useColors();
  const styles = useStyles();
  const applySignature = useRef<typeof set | null>(null);
  useLayoutEffect(() => {
    applySignature.current = readOnly ? null : set;
    return () => { applySignature.current = null; };
  }, [readOnly, set]);

  return (
    <View style={styles.signature}>
      <Text variant="label">
        {field.label}
        {field.required ? <Text color={colors.error}> *</Text> : null}
      </Text>
      {error ? <Text variant="small" color={colors.error}>{error}</Text> : null}
      {typeof value === 'string' && value ? <SignatureImage uri={value} label={field.label} /> : <Text muted>Not signed</Text>}
      {!readOnly ? (
        <View style={styles.signatureActions}>
          <Button
            kind="secondary"
            icon="draw"
            label={value ? 'Sign again' : 'Sign'}
            block
            onPress={() => onSign({ label: field.label, onDone: (signature) => applySignature.current?.(signature) })}
          />
          {value ? <Button kind="danger-outline" icon="delete-outline" label="Remove signature" block onPress={() => set(undefined)} /> : null}
        </View>
      ) : null}
    </View>
  );
}

/** A number typed as text: kept as typed until it is a number. */
function NumberField({ label, required, error, initial, onChange }: { label: string; required?: boolean; error: string | null; initial: string; onChange: (n: number | null) => void }) {
  const [text, setText] = useState(initial);
  return (
    <Field
      label={label}
      required={required}
      error={error}
      value={text}
      keyboardType="decimal-pad"
      onChangeText={(t) => {
        setText(t);
        const n = Number(t.replace(/,/g, ''));
        onChange(t.trim() === '' ? null : Number.isFinite(n) ? n : null);
      }}
    />
  );
}

function rowsOf(value: FieldValue | undefined): Row[] {
  return Array.isArray(value) ? (value as unknown[]).filter((r): r is Row => typeof r === 'object' && r !== null && !Array.isArray(r)) : [];
}

/** A grid: one card per row; rows the worker adds, or rows generated from other answers (`rowsFrom`). */
function Grid({ field, value, set, error, props }: { field: FieldDefinition; value: FieldValue | undefined; set: (v: FieldValue | undefined) => void; error: string | null; props: RendererProps }) {
  const colors = useColors();
  const styles = useStyles();
  const [expandedRow, setExpandedRow] = useState<number | null>(null);
  const columns = field.columns ?? [];
  let rows = rowsOf(value);
  const from = field.rowsFrom;
  // The Family Risk and MFIRA definitions both prefill this grid from the case household.
  const household = field.prefillRows === 'case.members';
  if (from) {
    const sources = from.fields.filter((k) => props.answers[k] === from.equals);
    rows = sources.map((source) => rows.find((r) => r['source'] === source) ?? { source });
  }
  const write = (next: Row[]) => set(next.length ? next : undefined);
  const label = (source: string) => {
    for (const s of props.definition.sections) {
      const f = s.fields.find((x) => x.key === source);
      if (f) return f.label;
    }
    return source;
  };
  return (
    <View style={styles.block}>
      <Text variant="label">
        {field.label}
        {field.required || field.minRows ? <Text color={colors.error}> *</Text> : null}
      </Text>
      {error ? (
        <Text variant="small" color={colors.error}>
          {error}
        </Text>
      ) : null}
      {rows.length === 0 ? (
        <Text muted>{from ? `No rows yet: they follow the answers above (${from.label}).` : 'No rows yet.'}</Text>
      ) : null}
      {rows.map((row, i) => {
        const source = typeof row.source === 'string' ? row.source : null;
        const rowId = source ?? i;
        const expanded = !household || expandedRow === i;
        const fields = expanded ? (
          <>
            {columns.map((col) =>
              isVisible(col, row as FormResponse) ? (
                <Input
                  key={col.key}
                  field={col}
                  scope={row}
                  value={row[col.key] ?? undefined}
                  error={errorFor(props.errors, `${field.key}.${rowId}.${col.key}`)}
                  props={props}
                  compact={household}
                  set={(v) => {
                    const next = rows.map((r, j) => {
                      if (j !== i) return r;
                      const copy: Record<string, Cell> = { ...r };
                      if (v === undefined) delete copy[col.key];
                      else copy[col.key] = v as Cell;
                      return copy;
                    });
                    write(next);
                  }}
                />
              ) : null,
            )}
            {!props.readOnly && !from ? (
              <Button
                kind="quiet"
                icon="delete-outline"
                label={household ? 'Remove member' : `Remove row ${i + 1}`}
                onPress={() => {
                  if (household) setExpandedRow(null);
                  write(rows.filter((_, j) => j !== i));
                }}
              />
            ) : null}
          </>
        ) : null;
        if (household) {
          const rowError = props.errors.find((e) => e.field?.startsWith(`${field.key}.${rowId}.`));
          return (
            <HouseholdMemberCard
              key={rowId}
              row={row}
              index={i}
              timeZone={props.timeZone}
              expanded={expanded}
              error={rowError?.message}
              onToggle={() => setExpandedRow((current) => current === i ? null : i)}
            >
              {fields}
            </HouseholdMemberCard>
          );
        }
        return (
          <Card key={rowId} style={styles.rowCard}>
            <Text variant="small" weight="600">{source !== null ? `${from?.label ?? 'Row'}: ${label(source)}` : `Row ${i + 1}`}</Text>
            {fields}
          </Card>
        );
      })}
      {!props.readOnly && !from ? (
        <Button
          kind="secondary"
          icon="plus"
          label={household ? 'Add member' : field.addLabel?.replace(/^\s*\+\s*/, '') || 'Add a row'}
          onPress={() => {
            if (household) setExpandedRow(rows.length);
            write([...rows, {}]);
          }}
        />
      ) : null}
    </View>
  );
}

function HouseholdMemberCard({ row, index, timeZone, expanded, error, onToggle, children }: {
  row: Row;
  index: number;
  timeZone: string;
  expanded: boolean;
  error?: string;
  onToggle: () => void;
  children: ReactNode;
}) {
  const colors = useColors();
  const styles = useStyles();
  const name = (typeof row.name === 'string' ? row.name.trim() : '') || `Household member ${index + 1}`;
  const relationship = typeof row.relationship === 'string' ? row.relationship.trim() : '';
  const dob = dateToMs(row.dob, timeZone);
  const detail = [relationship, dob === null ? '' : formatDate(dob, timeZone)].filter(Boolean).join(' · ');
  return (
    <View style={styles.memberCard}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[name, detail, expanded ? null : error].filter(Boolean).join(', ')}
        accessibilityState={{ expanded }}
        onPress={() => {
          reportActivity();
          onToggle();
        }}
        style={({ pressed }) => [styles.memberHeader, pressed && styles.memberPressed]}
      >
        <View style={styles.memberSummary}>
          <Text variant="label">{name}</Text>
          {detail ? <Text variant="small" muted>{detail}</Text> : null}
          {!expanded && error ? <Text variant="small" color={colors.error}>{error}</Text> : null}
        </View>
        <Icon name={expanded ? 'chevron-up' : 'chevron-down'} color={colors.primary} size={22} />
      </Pressable>
      {expanded ? <View style={styles.memberFields}>{children}</View> : null}
    </View>
  );
}

/** A required-documents checklist: each document ticked received (uploads happen in CCWIS on the web). */
function Checklist({ field, value, set, error, props }: { field: FieldDefinition; value: FieldValue | undefined; set: (v: FieldValue | undefined) => void; error: string | null; props: RendererProps }) {
  const colors = useColors();
  const styles = useStyles();
  const rows = rowsOf(value);
  return (
    <View style={styles.block}>
      <Text variant="label">{field.label}</Text>
      {error ? (
        <Text variant="small" color={colors.error}>
          {error}
        </Text>
      ) : null}
      {(field.documents ?? []).map((d) => {
        const row = rows.find((r) => r['source'] === d.key);
        return (
          <CheckRow
            key={d.key}
            label={`${d.label}${d.required ?? field.required ? ' *' : ''}`}
            value={row?.['received'] === true}
            readOnly={props.readOnly}
            error={errorFor(props.errors, `${field.key}.${d.key}.received`)}
            onChange={(v) => {
              const others = rows.filter((r) => r['source'] !== d.key);
              set([...others, { ...(row ?? {}), source: d.key, received: v }]);
            }}
          />
        );
      })}
      {field.uploads ? (
        <Text variant="small" muted>
          Upload the documents to the case in CCWIS on the web.
        </Text>
      ) : null}
    </View>
  );
}

/** A section repeated once per person (engine-forms repeat.ts): a person picker, then the section's fields. */
function RepeatSection({ section, props }: { section: SectionDefinition; props: RendererProps }) {
  const colors = useColors();
  const styles = useStyles();
  const repeat = section.repeat!;
  const key = repeat.personKey ?? 'person';
  const rows = rowsOf(props.answers[section.key]);
  const write = (next: Row[]) => props.onChange(next.length ? { ...props.answers, [section.key]: next } : omit(props.answers, section.key));
  const people = props.options[repeat.persons] ?? [];
  const sectionError = errorFor(props.errors, section.key);
  return (
    <View style={styles.block}>
      {sectionError ? (
        <Text variant="small" color={colors.error}>
          {sectionError}
        </Text>
      ) : null}
      {rows.map((row, i) => (
        <Card key={i} style={styles.rowCard}>
          <Text variant="label">{`${repeat.personLabel} ${i + 1}`}</Text>
          <SingleChoice
            label={repeat.personLabel}
            required
            readOnly={props.readOnly}
            options={people}
            value={row[key] as string | null | undefined}
            error={errorFor(props.errors, `${section.key}.${i}.${key}`)}
            onChange={(v) => write(rows.map((r, j) => (j === i ? { ...r, [key]: v } : r)))}
          />
          {section.fields.map((f) =>
            isVisible(f, row as FormResponse) ? (
              <Input
                key={f.key}
                field={f}
                scope={row}
                value={row[f.key] ?? undefined}
                error={errorFor(props.errors, `${section.key}.${i}.${f.key}`)}
                props={props}
                path={[section.key, i, f.key]}
                set={(v) =>
                  write(
                    rows.map((r, j) => {
                      if (j !== i) return r;
                      const copy: Record<string, Cell> = { ...r };
                      if (v === undefined) delete copy[f.key];
                      else copy[f.key] = v as Cell;
                      return copy;
                    }),
                  )
                }
              />
            ) : null,
          )}
          {!props.readOnly ? <Button kind="quiet" icon="delete-outline" label={`Remove ${repeat.personLabel.toLowerCase()} ${i + 1}`} onPress={() => write(rows.filter((_, j) => j !== i))} /> : null}
        </Card>
      ))}
      {!props.readOnly ? <Button kind="secondary" icon="plus" label={repeat.addLabel} onPress={() => write([...rows, {}])} /> : null}
    </View>
  );
}

function omit(answers: FormResponse, key: string): FormResponse {
  const { [key]: _gone, ...rest } = answers;
  return rest;
}

export function FormRenderer(props: RendererProps) {
  const styles = useStyles();
  const { definition, answers, onChange } = props;
  const { dictation, state: dictationState } = useDictation();
  // Dictated words arrive after this render: append to the latest answers, never to a copy.
  const latest = useRef({ answers, onChange });
  useEffect(() => {
    latest.current = { answers, onChange };
  }, [answers, onChange]);
  const append = (path: AnswerPath, heard: string, max?: number) => {
    const { answers: now, onChange: change } = latest.current;
    const fit = (cur: unknown) => {
      const text = appendDictated(typeof cur === 'string' ? cur : '', heard);
      return max ? text.slice(0, max) : text;
    };
    let next: FormResponse;
    if (path.length === 1) next = { ...now, [path[0]]: fit(now[path[0]]) };
    else {
      const [sectionKey, index, key] = path;
      const rows = rowsOf(now[sectionKey]).map((r, j) => (j === index ? { ...r, [key]: fit(r[key]) } : r));
      next = { ...now, [sectionKey]: rows as FieldValue };
    }
    latest.current = { answers: next, onChange: change };
    change(next);
  };
  return (
    <DictateContext.Provider value={{ dictation, state: dictationState, append }}>
    <View style={styles.form}>
      {definition.sections.map((section) => (
        <FormSection key={section.key} title={section.label}>
          {section.repeat ? (
            <RepeatSection section={section} props={props} />
          ) : (
            section.fields.map((f) =>
              isVisible(f, answers) ? (
                <Input
                  key={f.key}
                  field={f}
                  value={answers[f.key]}
                  error={errorFor(props.errors, f.key)}
                  props={props}
                  path={[f.key]}
                  set={(v) => onChange(v === undefined ? omit(answers, f.key) : { ...answers, [f.key]: v })}
                />
              ) : null,
            )
          )}
        </FormSection>
      ))}
    </View>
    </DictateContext.Provider>
  );
}

const useStyles = makeStyles((colors) => ({
  form: { gap: space.lg },
  dictated: { gap: space.sm },
  block: { gap: space.sm },
  signature: { gap: space.sm, borderRadius: radius.lg, backgroundColor: colors.surfaceMuted, padding: space.md },
  signatureActions: { gap: space.sm },
  guidance: { gap: space.xs, padding: space.md, backgroundColor: colors.infoLight, borderRadius: radius.md },
  table: { gap: space.xxs, paddingTop: space.xs },
  rowCard: { gap: space.md, backgroundColor: colors.background },
  memberCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderLight,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  memberHeader: {
    minHeight: MIN_TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  memberSummary: { flex: 1, gap: space.xxs },
  memberPressed: { backgroundColor: colors.primaryLight },
  memberFields: { padding: space.md, gap: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
  multiline: { minHeight: 120 },
}));
