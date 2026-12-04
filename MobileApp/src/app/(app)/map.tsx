import { useEffect, useMemo, useState } from 'react';
import { Image, useWindowDimensions, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import * as brief from '@/core/db/repos/briefcase';
import type { CaseKind } from '@/core/api/types';
import { homeOf, milesBetween, milesText, type Point } from '@/core/domain/geo';
import { openDirections, safetyDevice } from '@/features/safety';
import { routes } from '@/features/routes';
import { hereOnce } from '@/platform/location';
import { useAppSession, useLiveQuery } from '@/runtime/SessionProvider';
import { personName } from '@/screens/format';
import { Badge, Banner, Button, Card, EmptyState, LoadingState, makeStyles, radius, Screen, Section, space, Text } from '@/ui';

/** Pins the map draws at most (CCWIS takes 50). */
const MAX_PINS = 50;

interface Home extends Point {
  key: string;
  label: string;
  line: string;
  names: string[];
  cases: { kind: CaseKind; id: string; title: string }[];
}

type MapState =
  | { kind: 'loading' }
  | { kind: 'shown'; uri: string; attribution: string; width: number; height: number }
  | { kind: 'unavailable'; text: string };

/**
 * MOB-GEO-03 (C19): the homes of the people on the worker's cases, numbered, with a map of them when
 * CCWIS can draw it (online, and the agency has turned address locations on). The list works offline
 * from the cases on this phone. A confidential address never shows here: CCWIS sends it without a
 * location. "Nearest first" reads the worker's position once; it stays on the phone. The map's
 * picture is kept in memory only.
 */
export default function MapScreen() {
  const styles = useStyles();
  const s = useAppSession();
  const router = useRouter();
  const { width: screenWidth } = useWindowDimensions();
  const [here, setHere] = useState<Point | null>(null);
  const [locating, setLocating] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // The map drawn for a set of pins; another set shows "Drawing the map…" until its own arrives.
  const [drawn, setDrawn] = useState<{ pins: string; state: MapState } | null>(null);
  const q = useLiveQuery(async ({ db }) => homesOf(await brief.listCases(db)), ['case_record'], []);
  const homes = useMemo(() => q.data ?? [], [q.data]);
  const pinsKey = homes.map((h) => h.key).join(';');
  const map: MapState = drawn && drawn.pins === pinsKey ? drawn.state : { kind: 'loading' };

  useEffect(() => {
    if (!homes.length) return;
    let live = true;
    const width = Math.max(320, Math.min(1280, Math.round(screenWidth - space.lg * 2)));
    const height = Math.round(width * 0.66);
    const pins = homes.slice(0, MAX_PINS).map((h) => ({ latitude: h.latitude, longitude: h.longitude, label: h.label }));
    s.api
      .map({ width, height, pins })
      .then((r) => {
        if (!live) return;
        if (r.available && r.base64)
          setDrawn({
            pins: pinsKey,
            state: { kind: 'shown', uri: `data:${r.contentType ?? 'image/png'};base64,${r.base64}`, attribution: r.attribution ?? '', width, height },
          });
        else
          setDrawn({
            pins: pinsKey,
            state: { kind: 'unavailable', text: 'Your agency has not turned on the map, or it cannot be drawn now. The list below shows every home.' },
          });
      })
      .catch(() => {
        if (live) setDrawn({ pins: pinsKey, state: { kind: 'unavailable', text: 'The map needs CCWIS to be reachable. The list below works offline.' } });
      });
    return () => {
      live = false;
    };
    // The pins change only with the homes; the screen width is read once per set of pins.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinsKey]);

  const nearest = async () => {
    setLocating(true);
    setNote(null);
    const at = await hereOnce();
    setLocating(false);
    if (at) setHere(at);
    else setNote('Allow location for CCWIS Field to see distances. Your position stays on this phone.');
  };

  const directions = async (h: Home) => {
    const d = safetyDevice();
    const c = h.cases[0];
    if (!d || !c) return;
    const r = await openDirections(s.ctx, { launcher: d.launcher, platform: d.platform }, { caseKind: c.kind, caseId: c.id, address: h.line });
    if (!r.ok) setNote('The maps app could not open. Copy the address instead.');
  };

  const listed = here
    ? homes.map((h) => ({ h, miles: milesBetween(here, h) })).sort((a, b) => a.miles - b.miles)
    : homes.map((h) => ({ h, miles: null as number | null }));

  return (
    <Screen>
      {q.error ? <Banner tone="error">{`Could not read the cases on this device. ${q.error.message}`}</Banner> : null}
      {q.loading ? <LoadingState /> : null}
      {q.data && homes.length === 0 ? (
        <EmptyState icon="map-marker-off-outline" title="No homes to show yet">
          CCWIS sends where a home is once your agency turns address locations on. Confidential addresses never show on a map.
        </EmptyState>
      ) : null}
      {homes.length ? (
        <>
          <Section title="Map">
            {map.kind === 'shown' ? (
              <View style={styles.mapCard}>
                <Image
                  source={{ uri: map.uri }}
                  style={[styles.map, { aspectRatio: map.width / map.height }]}
                  resizeMode="contain"
                  accessibilityLabel={`Map of ${homes.length === 1 ? 'one home' : `${homes.length} homes`}, numbered as in the list below`}
                />
                {map.attribution ? (
                  <Text variant="caption" muted>
                    {map.attribution}
                  </Text>
                ) : null}
                {homes.length > MAX_PINS ? <Text variant="small" muted>{`The map shows the first ${MAX_PINS} homes.`}</Text> : null}
              </View>
            ) : map.kind === 'unavailable' ? (
              <Banner tone="info">{map.text}</Banner>
            ) : (
              <LoadingState label="Drawing the map…" />
            )}
          </Section>
          <Section
            title={`Homes (${homes.length})`}
            action={
              <Button
                kind={here ? 'primary' : 'secondary'}
                icon="crosshairs-gps"
                label="Nearest first"
                busy={locating}
                accessibilityState={{ selected: !!here }}
                onPress={() => void nearest()}
              />
            }
          >
            {note ? <Banner tone="warning">{note}</Banner> : null}
            {listed.map(({ h, miles }) => (
              <Card key={h.key}>
                <View style={styles.head}>
                  <Badge label={h.label} tone="info" />
                  <View style={styles.flex}>
                    <Text variant="subheading">{h.line}</Text>
                    <Text variant="small" muted>
                      {[h.names.join(', '), miles !== null ? `${milesText(miles)} away` : null].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                </View>
                <View style={styles.actions}>
                  {h.cases.map((c) => (
                    <Button
                      key={`${c.kind}:${c.id}`}
                      kind="secondary"
                      icon="briefcase-outline"
                      label={c.title}
                      style={styles.action}
                      onPress={() => router.push(routes.case(c.kind, c.id) as Href)}
                    />
                  ))}
                  <Button kind="secondary" icon="directions" label="Directions" style={styles.action} onPress={() => void directions(h)} />
                </View>
              </Card>
            ))}
          </Section>
        </>
      ) : null}
    </Screen>
  );
}

/** One entry per home: the people on the device's cases who live there, numbered in case order. */
export function homesOf(cases: readonly brief.StoredCase[]): Home[] {
  const byKey = new Map<string, Home>();
  for (const c of cases)
    for (const p of c.data.people) {
      const home = homeOf(p);
      if (!home) continue;
      const key = `${home.line}|${home.latitude.toFixed(5)}|${home.longitude.toFixed(5)}`;
      const entry =
        byKey.get(key) ??
        ({ key, label: '', line: home.line, latitude: home.latitude, longitude: home.longitude, names: [], cases: [] } as Home);
      const name = personName(p);
      if (!entry.names.includes(name)) entry.names.push(name);
      if (!entry.cases.some((x) => x.kind === c.kind && x.id === c.id))
        entry.cases.push({ kind: c.kind, id: c.id, title: `${c.data.caseNumber} · ${c.data.caseLabel}` });
      byKey.set(key, entry);
    }
  return [...byKey.values()].map((h, i) => ({ ...h, label: String(i + 1) }));
}

const useStyles = makeStyles((colors) => ({
  map: { width: '100%', borderRadius: radius.lg },
  mapCard: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderLight, borderRadius: radius.xl, padding: space.sm, gap: space.sm },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  flex: { flex: 1, gap: space.xxs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm },
  action: { flexGrow: 1, flexBasis: '45%' },
}));
