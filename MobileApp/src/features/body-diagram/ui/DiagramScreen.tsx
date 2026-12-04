import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useScreenProtection } from '@/platform/privacy';
import { routes } from '@/features/routes';
import { useAppSession, useLiveQuery } from '@/runtime/SessionProvider';
import { uiEvent } from '@/services/audit';
import { Badge, Banner, Button, Card, ConfirmationCard, EmptyState, ListGroup, ListRow, LoadingState, makeStyles, MIN_TOUCH, radius, Screen, space, Text, Toggle, useColors, useLayout } from '@/ui';
import { RestorableScrollView } from '@/ui/components/RestorableScrollView';
import { areaLabel, markerDescription, markerTitle } from '../describe';
import { contactSubjectType, VIEW_LABELS, type BodyMarker, type BodyView } from '../model';
import { currentOutline, getOutline, regionAt } from '../outlines';
import {
  addMarker,
  addMarkerInRegion,
  discardDiagram,
  moveMarker,
  nudgeMarker,
  setNoVisibleInjuries,
  startCorrection,
  submitDiagram,
} from '../service';
import { areaChoices, diagramView, markerErrors, type DiagramView } from '../view-model';
import { BodyCanvas, type CanvasMark } from './BodyCanvas';
import { errorText } from './messages';

/**
 * One child's body diagram (functional spec §5.1; MOB-BODY-01..11): the outline for the child's age
 * band, front view first; marks placed by tap, by body area from a list, dragged or moved with
 * buttons; every mark also listed as text; "No visible injuries observed" as an explicit finding.
 * Screenshots are blocked while it is open (MOB-BODY-10).
 */
export function DiagramScreen({ diagramId }: { diagramId: string }) {
  const styles = useStyles();
  useScreenProtection('body-diagram');
  const s = useAppSession();
  const router = useRouter();
  const layout = useLayout();
  const [view, setView] = useState<BodyView>('front');
  const [selected, setSelected] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'error' | 'info' | 'success'; text: string } | null>(null);
  const [picking, setPicking] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [busy, setBusy] = useState(false);
  const q = useLiveQuery(
    async ({ db, clock }) => {
      const v = await diagramView(db, diagramId, clock.now());
      return v ? { v, areas: await areaChoices(db, v.diagram.ageBand, view, v.labels) } : null;
    },
    ['body_diagram', 'contact', 'case_record', 'ref_data', 'attachment', 'outbox'],
    [diagramId, view],
  );
  const v = q.data?.v ?? null;

  // A view of the diagram is logged for the CCWIS audit trail, ids only (MOB-SUM-06, MOB-SEC-08).
  const logged = useRef<string | null>(null);
  useEffect(() => {
    if (!v || logged.current === v.diagram.id) return;
    logged.current = v.diagram.id;
    const d = v.diagram;
    void uiEvent(s.ctx, 'body-diagram.viewed', contactSubjectType(d.caseKind), d.contactId, { kind: d.caseKind, id: d.caseId }).catch(() => undefined);
  }, [v, s.ctx]);

  const marks = useMemo(() => v?.diagram.markers ?? [], [v]);
  const onView = useMemo(
    () =>
      marks
        .map((m, i) => ({ m, i }))
        .filter(({ m }) => m.view === view)
        .map<CanvasMark>(({ m, i }) => ({ id: m.id, n: i + 1, x: m.x, y: m.y, label: markerDescription(m, i, v!.labels) })),
    [marks, view, v],
  );
  const outline = useMemo(() => {
    if (!v) return null;
    const placed = marks.find((m) => m.view === view);
    return (placed && getOutline(placed.outline)) || currentOutline(v.diagram.ageBand, view);
  }, [v, marks, view]);

  if (q.data === undefined) return <Screen>{q.error ? <Banner tone="error">{errorText(q.error)}</Banner> : <LoadingState />}</Screen>;
  if (!v || !outline)
    return (
      <View style={styles.fill}>
        <EmptyState icon="lock-outline" title="This diagram is not available">
          It is not on this device, or you do not have access to body diagrams.
        </EmptyState>
      </View>
    );

  const d = v.diagram;
  const canMark = v.editable && !d.noVisibleInjuries;
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await f();
    } catch (e) {
      setMessage({ tone: 'error', text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  const openMark = (id: string) => router.push(routes.bodyDiagramMark(d.id, id) as Href);

  const placed = (id: string, where: string) => {
    setSelected(id);
    AccessibilityInfo.announceForAccessibility(`Mark placed on ${where}. Add its details.`);
  };

  const onTapOutline = (x: number, y: number) => {
    const region = regionAt(outline, x, y);
    if (!region) {
      setMessage({ tone: 'info', text: 'Tap on the body to place a mark.' });
      return;
    }
    void run(async () => placed(await addMarker(s.ctx, d.id, { view, x, y }), areaLabel(v.labels, region)));
  };

  const selectedMark = marks.find((m) => m.id === selected) ?? null;
  const selectedIndex = selectedMark ? marks.indexOf(selectedMark) : -1;
  const general = v.errors.filter((e) => !e.field?.startsWith('markers['));
  const side = layout.split || layout.isLandscape;
  const canvasHeight = side ? Math.max(280, layout.height - 200) : Math.max(260, Math.min(layout.height * 0.46, 640));

  const header = (
    <Card style={styles.header}>
      <View style={styles.flex}>
        <Text variant="subheading" numberOfLines={2}>
          {v.childName}
        </Text>
        <Text variant="small" muted>{`${v.bandLabel} outline · Version ${d.revision}`}</Text>
      </View>
      <View>
        <Badge label={v.status.label} tone={v.status.tone} />
      </View>
    </Card>
  );

  const canvas = (
    <View style={styles.canvasColumn}>
      <ViewTabs views={v.views} current={view} counts={countByView(marks)} onChange={setView} />
      <BodyCanvas
        outline={outline}
        marks={onView}
        selectedId={selected}
        editable={canMark}
        maxHeight={canvasHeight}
        label={`Body outline, ${VIEW_LABELS[view].toLowerCase()} view. ${onView.length === 1 ? '1 mark' : `${onView.length} marks`} on this view. Every mark is also listed below.`}
        onTapOutline={onTapOutline}
        onSelect={(id) => setSelected(id)}
        onMove={(id, x, y) => moveMarker(s.ctx, id, { x, y })}
      />
      {canMark ? (
        <Text variant="small" muted center>
          Tap the outline to mark an injury. Pinch to zoom or drag a mark to move it.
        </Text>
      ) : null}
    </View>
  );

  const details = (
    <View style={styles.details}>
      {message ? <Banner tone={message.tone}>{message.text}</Banner> : null}
      <Text variant="small" muted>
        {v.status.detail}
      </Text>
      {v.laterVersionId ? (
        <Banner tone="info" title="A later version replaced this one" action={<Button kind="secondary" label="Open the latest version" onPress={() => router.replace(routes.bodyDiagramEdit(v.laterVersionId!) as Href)} />}>
          This version is kept as it was.
        </Banner>
      ) : null}
      {general.length ? (
        <Banner tone={d.state === 'attention' ? 'error' : 'info'} title={d.state === 'attention' ? 'CCWIS did not accept this diagram' : 'Before the diagram is sent'}>
          {general.map((e) => e.message).join('\n')}
        </Banner>
      ) : null}

      {selectedMark ? (
        <SelectedMark
          m={selectedMark}
          index={selectedIndex}
          v={v}
          busy={busy}
          onDetails={() => openMark(selectedMark.id)}
          onNudge={(dx, dy) => void run(() => nudgeMarker(s.ctx, selectedMark.id, dx, dy))}
          onClose={() => setSelected(null)}
        />
      ) : null}

      {canMark ? (
        picking ? (
          <Card>
            <Text variant="label">{`Choose a body area (${VIEW_LABELS[view].toLowerCase()} view)`}</Text>
            <Text variant="small" muted>
              The mark goes in the middle of the area. You can move it afterwards.
            </Text>
            <ListGroup>
              {(q.data?.areas ?? []).slice(0, regionCount(outline)).map((a, i, all) => (
                <ListRow
                  key={a.key}
                  title={a.label}
                  onPress={() =>
                    void run(async () => {
                      setPicking(false);
                      placed(await addMarkerInRegion(s.ctx, d.id, view, a.key), a.label);
                    })
                  }
                  accessibilityLabel={`Add a mark on ${a.label}`}
                  last={i === all.length - 1}
                />
              ))}
            </ListGroup>
            <Button kind="quiet" label="Cancel" onPress={() => setPicking(false)} />
          </Card>
        ) : (
          <Button kind="secondary" icon="format-list-bulleted" label="Add a mark by body area" onPress={() => setPicking(true)} />
        )
      ) : null}

      {v.editable ? (
        <Card>
          <Toggle
            label="No visible injuries observed"
            detail={marks.length ? 'Remove the marks first.' : 'Record this as a finding when you see no injuries.'}
            value={d.noVisibleInjuries}
            disabled={busy || (marks.length > 0 && !d.noVisibleInjuries)}
            onChange={(on) => void run(() => setNoVisibleInjuries(s.ctx, d.id, on))}
          />
        </Card>
      ) : d.noVisibleInjuries ? (
        <Banner tone="info">No visible injuries observed.</Banner>
      ) : null}

      <MarksList v={v} onOpen={openMark} />

      {v.canSend ? (
        <Button
          label="Send diagram"
          icon="send"
          busy={busy}
          onPress={() =>
            void run(async () => {
              const r = await submitDiagram(s.ctx, d.id);
              setMessage(
                r.ok
                  ? { tone: 'success', text: 'Saved. It is sent when CCWIS is reachable.' }
                  : { tone: 'error', text: 'Finish the diagram before you send it. The problems are shown above and on the marks.' },
              );
            })
          }
        />
      ) : null}
      {v.canCorrect ? (
        <Button
          kind="secondary"
          icon="pencil-outline"
          label="Correct this diagram"
          hint="Makes a new version. This version is kept."
          busy={busy}
          onPress={() => void run(async () => router.replace(routes.bodyDiagramEdit(await startCorrection(s.ctx, d.id)) as Href))}
        />
      ) : null}
      {v.canDiscard ? (
        confirmDiscard ? (
          <ConfirmationCard
            title="Delete this diagram?"
            description="It has not been sent. Its marks are deleted from this device."
            cancelLabel="Keep it"
            confirmLabel="Delete"
            busy={busy}
            onCancel={() => setConfirmDiscard(false)}
            onConfirm={() =>
              void run(async () => {
                await discardDiagram(s.ctx, d.id);
                router.back();
              })
            }
          />
        ) : (
          <Button kind="quiet" icon="delete-outline" label="Delete this diagram" onPress={() => setConfirmDiscard(true)} />
        )
      ) : null}

      {v.versions.length > 1 ? (
        <View style={styles.section}>
          <Text variant="subheading">Versions</Text>
          <ListGroup>
            {v.versions.map((x, i) => (
              <ListRow
                key={x.id}
                title={`Version ${x.revision}${x.id === d.id ? ' (open now)' : ''}`}
                detail={versionState(x.state)}
                onPress={x.id === d.id ? undefined : () => router.replace(routes.bodyDiagramEdit(x.id) as Href)}
                last={i === v.versions.length - 1}
              />
            ))}
          </ListGroup>
        </View>
      ) : null}
      <Text variant="caption" muted>
        Only staff who can read this case and injury records can see this diagram.
      </Text>
    </View>
  );

  if (side)
    return (
      <View style={[styles.fill, styles.split, { paddingHorizontal: layout.gutter }]}>
        <RestorableScrollView scrollKey={`diagram:${diagramId}:canvas`} style={styles.flex} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {header}
          {canvas}
        </RestorableScrollView>
        <RestorableScrollView scrollKey={`diagram:${diagramId}:details`} style={styles.flex} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {details}
        </RestorableScrollView>
      </View>
    );
  return (
    <RestorableScrollView scrollKey={`diagram:${diagramId}:screen`} style={styles.fill} contentContainerStyle={[styles.scroll, { paddingHorizontal: layout.gutter }]} keyboardShouldPersistTaps="handled">
      {header}
      {canvas}
      {details}
    </RestorableScrollView>
  );
}

function regionCount(outline: { regions: readonly { region: string }[] }): number {
  return new Set(outline.regions.map((r) => r.region)).size;
}

function countByView(marks: readonly BodyMarker[]): Map<BodyView, number> {
  const out = new Map<BodyView, number>();
  for (const m of marks) out.set(m.view, (out.get(m.view) ?? 0) + 1);
  return out;
}

function versionState(state: DiagramView['diagram']['state']): string {
  switch (state) {
    case 'draft':
      return 'Not sent yet';
    case 'queued':
      return 'Waiting to send';
    case 'synced':
      return 'In CCWIS';
    case 'attention':
      return 'Needs attention';
    case 'superseded':
      return 'Earlier version, kept';
  }
}

function ViewTabs({
  views,
  current,
  counts,
  onChange,
}: {
  views: readonly BodyView[];
  current: BodyView;
  counts: Map<BodyView, number>;
  onChange: (v: BodyView) => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.tabs} accessibilityRole="tablist" accessibilityLabel="Body views">
      {views.map((x) => {
        const on = x === current;
        const n = counts.get(x) ?? 0;
        const label = `${VIEW_LABELS[x]}${n ? ` (${n})` : ''}`;
        return (
          <Pressable
            key={x}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${VIEW_LABELS[x]} view${n ? `, ${n === 1 ? '1 mark' : `${n} marks`}` : ''}`}
            onPress={() => onChange(x)}
            style={({ pressed }) => [styles.tab, on ? styles.tabOn : pressed ? styles.tabPressed : null]}
          >
            <Text variant="label" center color={on ? colors.onPrimary : colors.primary}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function SelectedMark({
  m,
  index,
  v,
  busy,
  onDetails,
  onNudge,
  onClose,
}: {
  m: BodyMarker;
  index: number;
  v: DiagramView;
  busy: boolean;
  onDetails: () => void;
  onNudge: (dx: -1 | 0 | 1, dy: -1 | 0 | 1) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  const problems = [...markerErrors(v.errors, index).values()];
  return (
    <Card accent={colors.primary}>
      <Text variant="label">{markerTitle(m, index, v.labels)}</Text>
      {problems.length ? (
        <Text variant="small" color={colors.error}>
          {problems.join(' ')}
        </Text>
      ) : null}
      <View style={styles.row}>
        <Button label={v.editable ? 'Add or change details' : 'Show details'} onPress={onDetails} />
        <Button kind="quiet" label="Close" onPress={onClose} />
      </View>
      {v.editable ? <MoveButtons busy={busy} onNudge={onNudge} /> : null}
    </Card>
  );
}

/** Moves a mark in small steps, for anyone who cannot drag precisely (MOB-BODY-11). */
export function MoveButtons({ busy, onNudge }: { busy: boolean; onNudge: (dx: -1 | 0 | 1, dy: -1 | 0 | 1) => void }) {
  const styles = useStyles();
  return (
    <View style={styles.moves} accessibilityLabel="Move the mark">
      <Text variant="small" muted>
        Move the mark
      </Text>
      <View style={styles.row}>
        <Button kind="secondary" icon="arrow-up" label="Up" disabled={busy} onPress={() => onNudge(0, -1)} />
        <Button kind="secondary" icon="arrow-down" label="Down" disabled={busy} onPress={() => onNudge(0, 1)} />
        <Button kind="secondary" icon="arrow-left" label="Left" disabled={busy} onPress={() => onNudge(-1, 0)} />
        <Button kind="secondary" icon="arrow-right" label="Right" disabled={busy} onPress={() => onNudge(1, 0)} />
      </View>
    </View>
  );
}

/** Every mark as text (MOB-BODY-11), with what is still missing on each. */
function MarksList({ v, onOpen }: { v: DiagramView; onOpen: (id: string) => void }) {
  const styles = useStyles();
  const marks = v.diagram.markers;
  return (
    <View style={styles.section}>
      <Text variant="subheading">{`Marks (${marks.length})`}</Text>
      {marks.length === 0 ? (
        <EmptyState
          icon={v.diagram.noVisibleInjuries ? 'check-circle-outline' : 'map-marker-outline'}
          title={v.diagram.noVisibleInjuries ? 'No visible injuries observed.' : 'No marks yet.'}
          compact
        />
      ) : (
        <ListGroup>
          {marks.map((m, i) => {
            const problems = [...markerErrors(v.errors, i).values()];
            const photos = m.photoIds.length === 1 ? '1 photo' : `${m.photoIds.length} photos`;
            return (
              <ListRow
                key={m.id}
                title={markerTitle(m, i, v.labels)}
                detail={[photos, problems.length ? `Still needed: ${problems.join(' ')}` : null]}
                onPress={() => onOpen(m.id)}
                accessibilityLabel={`${markerDescription(m, i, v.labels)}${problems.length ? ` Still needed: ${problems.join(' ')}` : ''}`}
                last={i === marks.length - 1}
              />
            );
          })}
        </ListGroup>
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  fill: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  split: { flexDirection: 'row', gap: space.lg },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  canvasColumn: { gap: space.md },
  details: { gap: space.md },
  scroll: { paddingTop: space.md, paddingBottom: space.xxl, gap: space.md },
  section: { gap: space.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  moves: { gap: space.xs },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tab: {
    flexBasis: '30%',
    flexGrow: 1,
    minHeight: MIN_TOUCH,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    justifyContent: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  tabOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  tabPressed: { backgroundColor: colors.primaryLight, borderColor: colors.primary },
}));
