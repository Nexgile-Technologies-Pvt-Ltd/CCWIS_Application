import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as brief from '@/core/db/repos/briefcase';
import * as conflictRepo from '@/core/db/repos/conflicts';
import * as contacts from '@/core/db/repos/contacts';
import { describeValue } from '@/core/sync/conflicts';
import { useAppSession, useLiveQuery } from '@/runtime/SessionProvider';
import { resolveConflict } from '@/services/contacts';
import { labels } from '@/services/summary';
import { personName } from '@/screens/format';
import { Banner, Button, Card, EmptyState, LoadingState, makeStyles, MIN_TOUCH, radius, Screen, space, Text, useColors } from '@/ui';

/**
 * Side-by-side choice for a visit note changed on both sides (MOB-SYNC-05; Project Documentation
 * §8.6). Only fields changed in CCWIS and on this device are shown, in plain words; the agency's
 * rule decides where the worker may choose. The choice is audited and the merged note is sent.
 */
export default function ConflictRoute() {
  const colors = useColors();
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useAppSession();
  const router = useRouter();
  const [choices, setChoices] = useState<Record<string, 'device' | 'server'>>({});
  const [busy, setBusy] = useState(false);
  const q = useLiveQuery(
    async ({ ctx, db }) => {
      const k = await conflictRepo.getConflict(db, String(id));
      if (!k) return null;
      const c = await contacts.getContact(db, k.recordId);
      const stored = c ? await brief.getCase(db, c.caseKind, c.caseId) : null;
      const people = new Map((stored?.data.people ?? []).map((p) => [p.personId, personName(p)]));
      const lab = await labels(ctx, ['contact-type', 'contact-purpose', 'contact-location', 'contact-direction']);
      const code: Record<string, string> = { type: 'contact-type', purposes: 'contact-purpose', locationCode: 'contact-location', direction: 'contact-direction' };
      const show = (field: string, v: unknown) => {
        const table = code[field];
        if (table && typeof v === 'string') return lab(table, v);
        if (table && Array.isArray(v)) return v.length ? v.map((x) => lab(table, String(x))).join(', ') : '(none)';
        if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return new Date(v).toLocaleString('en-US', { timeZone: ctx.timeZone });
        return describeValue(v, people);
      };
      return { k, caseText: stored ? `${stored.data.caseNumber} ${stored.data.caseLabel}` : null, show };
    },
    ['conflict'],
    [id],
  );

  const data = q.data;
  if (q.loading) return <Screen><LoadingState /></Screen>;
  if (!data || data.k.state !== 'open') {
    return (
      <Screen>
        <EmptyState icon="check-circle-outline" title="Nothing to choose">
          This conflict is already settled.
        </EmptyState>
      </Screen>
    );
  }
  const { k, show } = data;
  const choosable = k.fields.filter((f) => f.action !== 'server-wins');
  const ready = choosable.every((f) => choices[f.field]);

  const send = async () => {
    setBusy(true);
    await resolveConflict(s.ctx, k.id, choices);
    setBusy(false);
    router.back();
  };

  return (
    <Screen>
      <Text variant="heading">Someone changed this note in CCWIS</Text>
      <Text muted>
        {`${data.caseText ? `${data.caseText}. ` : ''}Your other changes were kept. For each field below, choose which version to keep. Your choice is recorded.`}
      </Text>
      {k.fields.map((f) => {
        const pick = f.action === 'server-wins' ? 'server' : choices[f.field];
        return (
          <Card key={f.field}>
            <Text variant="subheading">{f.label}</Text>
            {f.action === 'server-wins' ? <Banner tone="info">Your agency keeps the CCWIS version of this field.</Banner> : null}
            {f.action === 'alert-admin' ? <Banner tone="info">Your administrator is told about this field. Choose a version for now.</Banner> : null}
            <View style={styles.pair}>
              {(['device', 'server'] as const).map((side) => {
                const selected = pick === side;
                const label = side === 'device' ? 'On this device (yours)' : 'In CCWIS';
                const value = show(f.field, side === 'device' ? f.device : f.server);
                return (
                  <Pressable
                    key={side}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected, disabled: f.action === 'server-wins' }}
                    accessibilityLabel={`${label}: ${value}`}
                    disabled={f.action === 'server-wins'}
                    onPress={() => setChoices((c) => ({ ...c, [f.field]: side }))}
                    style={[styles.option, selected ? styles.optionOn : null]}
                  >
                    <Text variant="label" color={selected ? colors.primary : colors.text}>
                      {`${selected ? '● ' : '○ '}${label}`}
                    </Text>
                    <Text>{value}</Text>
                  </Pressable>
                );
              })}
            </View>
          </Card>
        );
      })}
      <Button label="Keep my choices and send" icon="send" disabled={!ready} busy={busy} onPress={() => void send()} />
      {!ready ? (
        <Text variant="small" muted center>
          Choose a version for every field.
        </Text>
      ) : null}
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  pair: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  option: {
    flexGrow: 1,
    flexBasis: 240,
    minHeight: MIN_TOUCH,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: space.md,
    gap: space.xs,
  },
  optionOn: { borderColor: colors.primary, borderWidth: 2, backgroundColor: colors.primaryLight },
}));
