import { useState } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import * as brief from '@/core/db/repos/briefcase';
import type { CaseKind } from '@/core/api/types';
import { openDirections, safetyDevice } from '@/features/safety';
import { useAppSession, useLiveQuery } from '@/runtime/SessionProvider';
import { Banner, Button, Card, Field, LoadingState, Screen, Text } from '@/ui';

const asKind = (v: string | undefined): CaseKind | null => (v === 'cps' || v === 'service' ? v : null);

/**
 * Directions to a visit (MOB-GEO-01): the case's visit address, or one the worker types, opens in
 * the phone's maps app for turn-by-turn directions. Only the address leaves the app.
 */
export default function DirectionsScreen() {
  const s = useAppSession();
  const params = useLocalSearchParams<{ kind?: string; caseId?: string }>();
  const kind = asKind(params.kind);
  const caseId = params.caseId ?? null;
  const q = useLiveQuery(
    async ({ db }) => (kind && caseId ? brief.getCase(db, kind, caseId) : null),
    ['case_record'],
    [kind, caseId],
  );
  const c = q.data?.data ?? null;
  const caseAddress = c?.visitAddress?.trim() || '';
  // The case's address until the worker changes it.
  const [edited, setEdited] = useState<string | null>(null);
  const address = edited ?? caseAddress;
  const [message, setMessage] = useState<{ tone: 'error' | 'warning'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const open = async () => {
    const d = safetyDevice();
    if (!kind || !caseId || !d) {
      setMessage({ tone: 'error', text: 'Directions cannot open on this device.' });
      return;
    }
    setBusy(true);
    setMessage(null);
    const r = await openDirections(s.ctx, { launcher: d.launcher, platform: d.platform }, { caseKind: kind, caseId, address });
    setBusy(false);
    if (r.ok) return;
    setMessage(
      r.reason === 'no-address'
        ? { tone: 'warning', text: 'Enter an address to get directions.' }
        : { tone: 'error', text: 'No maps app opened. Check that a maps app is installed on this phone.' },
    );
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Directions' }} />
      {kind && caseId && q.loading ? <LoadingState /> : null}
      {q.data === null && !q.loading ? <Banner tone="warning">This case is not on this device. You can still type an address.</Banner> : null}
      {c ? (
        <Card>
          <Text variant="subheading">{`${c.caseNumber} · ${c.caseLabel}`}</Text>
          <Text muted>{caseAddress ? 'Visit address from the case' : 'No visit address on file for this case.'}</Text>
        </Card>
      ) : null}
      <Field
        label="Address"
        hint="The address to drive to. You can change it."
        value={address}
        onChangeText={setEdited}
        autoCapitalize="words"
        autoComplete="off"
        multiline
      />
      {message ? <Banner tone={message.tone}>{message.text}</Banner> : null}
      <Button icon="directions" label="Open in Maps" busy={busy} disabled={!address.trim()} onPress={() => void open()} block />
      <Text variant="small" muted>
        Only the address goes to the maps app. No names or case details go with it.
      </Text>
    </Screen>
  );
}
