import { StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import * as brief from '@/core/db/repos/briefcase';
import { routes } from '@/features/routes';
import { useLiveQuery } from '@/runtime/SessionProvider';
import { Badge, Card, EmptyState, ListGroup, ListRow, LoadingState, Screen, Section, space, Text } from '@/ui';
import { listEnvelopes } from '../signatures/service';
import { signerBadge } from './status';

/** MOB-SIG-01, MOB-SIG-02: the case's envelopes out for signature, each signer in signing order. */
export function SignaturesScreen({ caseId }: { caseId: string }) {
  const router = useRouter();
  const q = useLiveQuery(
    async ({ ctx }) => {
      const c = await brief.getCase(ctx.db, 'service', caseId);
      return c ? { c: c.data, envelopes: await listEnvelopes(ctx, 'service', caseId) } : null;
    },
    ['signature_capture', 'outbox', 'case_record'],
    [caseId],
  );
  const data = q.data;
  if (data === null) return <Screen><EmptyState icon="briefcase-remove-outline" title="This case is not on the device" /></Screen>;
  if (!data) return <Screen><LoadingState /></Screen>;
  return (
    <Screen>
      <Card>
        <Text variant="subheading">{`${data.c.caseNumber} · ${data.c.caseLabel}`}</Text>
      </Card>
      {data.envelopes.length === 0 ? (
        <EmptyState icon="draw-pen" title="Nothing to sign on this case">
          Documents sent for signature in CCWIS appear here.
        </EmptyState>
      ) : null}
      {data.envelopes.map((e) => (
        <Section key={e.id} title={e.title}>
          <Card>
            <View style={styles.row}>
              <Badge label={e.envelopeStatus === 'signed' ? 'Signed; waiting for the supervisor' : e.done ? 'Every in-person signature captured' : 'Out for signature'} tone={e.done ? 'success' : 'info'} />
            </View>
            <Text variant="small" muted>{`Document fingerprint ${e.sha256.slice(0, 12)}…  CCWIS checks it again when the signatures sync.`}</Text>
          </Card>
          <ListGroup>
            {e.signers.map((sg, i) => {
              const b = signerBadge(sg.status);
              const canCapture = (sg.status === 'next' || sg.status === 'attention') && e.envelopeStatus !== 'signed';
              return (
                <ListRow
                  key={sg.signerId}
                  icon={sg.status === 'signed' || sg.status === 'sending' ? 'check-circle-outline' : sg.status === 'attention' ? 'alert-circle-outline' : 'account-edit-outline'}
                  title={`${sg.position}. ${sg.name}`}
                  detail={[sg.role, sg.capture?.errors?.[0]?.message ?? null]}
                  trailing={<Badge label={b.label} tone={b.tone} />}
                  accessibilityLabel={`${sg.name}, ${b.label}`}
                  onPress={canCapture ? () => router.push(routes.signature(caseId, e.id, sg.signerId) as Href) : undefined}
                  last={i === e.signers.length - 1}
                />
              );
            })}
          </ListGroup>
        </Section>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' } });
