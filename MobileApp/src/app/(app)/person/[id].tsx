import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { routes } from '@/features/routes';
import { useAppSession, useLiveQuery } from '@/runtime/SessionProvider';
import { recordViewed } from '@/services/audit';
import { PERSON_ENTITY_TYPE } from '@/services/briefcase';
import { personSummary, roleLabel } from '@/services/summary';
import { birthAndAge, personName } from '@/screens/format';
import { Badge, Banner, Card, colors, EmptyState, Icon, KeyValue, ListGroup, ListRow, Screen, Section, space, Text } from '@/ui';

/**
 * Person summary, read-only offline (MOB-SUM-02, -04): name, date of birth and age, roles on the
 * worker's cases, addresses with confidential ones marked, phones, and health alerts. Audited (MOB-SUM-06).
 */
export default function PersonRoute() {
  const { id, kind, caseId } = useLocalSearchParams<{ id: string; kind?: string; caseId?: string }>();
  const s = useAppSession();
  const router = useRouter();
  const q = useLiveQuery(({ ctx }) => personSummary(ctx, String(id)), ['case_record'], [id]);
  const viewed = useRef(false);

  useEffect(() => {
    if (viewed.current) return;
    viewed.current = true;
    const caseRef = kind && caseId ? { kind: kind === 'cps' ? ('cps' as const) : ('service' as const), id: String(caseId) } : null;
    void recordViewed(s.ctx, PERSON_ENTITY_TYPE, String(id), caseRef).catch(() => undefined);
  }, [s, id, kind, caseId]);

  const data = q.data;
  if (q.loading) return <Screen>{null}</Screen>;
  if (!data) {
    return (
      <Screen>
        <EmptyState icon="account-question-outline" title="This person is not on this device" />
      </Screen>
    );
  }
  const p = data.person;
  const tz = s.ctx.timeZone;
  const name = personName(p);
  return (
    <Screen>
      <Stack.Screen options={{ title: name }} />
      <Card>
        <View style={styles.head}>
          <View style={styles.avatar} accessible={false}>
            <Icon name="account" size={36} color={colors.primary} />
          </View>
          <View style={styles.flex}>
            <Text variant="heading">{name}</Text>
            {p.person?.personNumber ? <Text muted>{`Person ${p.person.personNumber}`}</Text> : null}
          </View>
        </View>
        <KeyValue label="Date of birth" value={birthAndAge(p.person?.birthDate, data.now, tz) ?? 'Not recorded'} />
        {p.person?.sex ? <KeyValue label="Sex" value={p.person.sex} /> : null}
        {p.person?.county ? <KeyValue label="County" value={p.person.county} /> : null}
        {p.photoDocumentId ? (
          <Text variant="small" muted>
            A photo is on file in CCWIS (person-photo category permitted).
          </Text>
        ) : null}
      </Card>

      {p.alerts && p.alerts.length > 0 ? (
        <Section title="Alerts">
          <Card accent={colors.warning}>
            {p.alerts.map((a, i) => (
              <View key={i} style={styles.alert}>
                <Icon name="medical-bag" color={colors.ink} />
                <View style={styles.flex}>
                  <Text variant="label">{a.label}</Text>
                  {a.detail ? <Text variant="small">{a.detail}</Text> : null}
                </View>
              </View>
            ))}
          </Card>
        </Section>
      ) : null}

      <Section title="Addresses">
        {p.addresses && p.addresses.length > 0 ? (
          <ListGroup>
            {p.addresses.map((a, i) => (
              <ListRow
                key={i}
                icon={a.confidential ? 'shield-lock-outline' : 'home-outline'}
                title={a.line}
                detail={[[a.city, a.state, a.postalCode].filter(Boolean).join(', '), a.current ? 'Current' : 'Previous']}
                trailing={a.confidential ? <Badge label="Confidential" tone="error" icon="lock" /> : null}
                last={i === p.addresses!.length - 1}
              />
            ))}
          </ListGroup>
        ) : (
          <Card>
            <Text muted>No address on this device.</Text>
          </Card>
        )}
        {p.addresses?.some((a) => a.confidential) ? (
          <Banner tone="warning">A confidential address must not be shared with other people on the case.</Banner>
        ) : null}
      </Section>

      {p.phones && p.phones.length > 0 ? (
        <Section title="Phones">
          <Card>
            {p.phones.map((ph, i) => (
              <KeyValue key={i} label={ph.kind ?? 'Phone'} value={ph.number} />
            ))}
          </Card>
        </Section>
      ) : null}

      <Section title="Cases on this device">
        <ListGroup>
          {data.cases.map((c, i) => (
            <ListRow
              key={`${c.kind}:${c.id}`}
              icon="briefcase-outline"
              title={`${c.caseNumber} ${c.caseLabel}`}
              detail={c.roles.map((r) => roleLabel(data.labels, c.kind, r)).join(', ')}
              onPress={() => router.push(routes.case(c.kind, c.id) as Href)}
              last={i === data.cases.length - 1}
            />
          ))}
        </ListGroup>
      </Section>
      <View style={{ height: space.xl }} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.sm },
  avatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
  alert: { flexDirection: 'row', gap: space.sm, paddingVertical: space.xs },
});
