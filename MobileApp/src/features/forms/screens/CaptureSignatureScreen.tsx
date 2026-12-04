import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as brief from '@/core/db/repos/briefcase';
import { useAppSession, useLiveQuery } from '@/runtime/SessionProvider';
import { Banner, Button, Card, EmptyState, Field, KeyValue, LoadingState, Screen, Section, space, Text, useColors } from '@/ui';
import { captureSignature, listEnvelopes } from '../signatures/service';
import { CheckRow, SingleChoice } from '../ui/Choice';
import { SignatureImage, SignaturePad } from '../ui/SignaturePad';

/**
 * MOB-SIG-01: one signer's in-person signature: how they were identified, their typed name, the
 * method (typed or drawn, as the agency accepts), and their attestation; worded as CCWIS's web
 * e-sign section (apps/web/src/app/features/esign/esign-section.component.html). Works offline.
 */
export function CaptureSignatureScreen({ caseId, envelopeId, signerId }: { caseId: string; envelopeId: string; signerId: string }) {
  const colors = useColors();
  const s = useAppSession();
  const router = useRouter();
  const q = useLiveQuery(
    async ({ ctx }) => {
      const envelope = (await listEnvelopes(ctx, 'service', caseId)).find((e) => e.id === envelopeId) ?? null;
      const checks = await brief.getRefData(ctx.db, 'signature-identity-check');
      return { envelope, checks: checks?.values.map((v) => ({ key: v.key, label: v.label })) ?? [] };
    },
    ['signature_capture', 'case_record', 'ref_data'],
    [caseId, envelopeId],
  );
  const [identityCheck, setIdentityCheck] = useState<string | null>(null);
  const [typedName, setTypedName] = useState('');
  const [method, setMethod] = useState<'typed' | 'drawn' | null>(null);
  const [drawn, setDrawn] = useState<string | null>(null);
  const [attested, setAttested] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ message: string; errors: { field?: string; message: string }[] } | null>(null);
  const [saved, setSaved] = useState(false);

  const data = q.data;
  if (!data) return <Screen><LoadingState /></Screen>;
  const e = data.envelope;
  const signer = e?.signers.find((x) => x.signerId === signerId);
  if (!e || !signer) return <Screen><EmptyState icon="draw-pen" title="This signature is not on the device" /></Screen>;
  if (saved)
    return (
      <Screen>
        <Banner tone="success" title={`${signer.name} has signed`}>
          The signature is saved on this device and sent to CCWIS at the next sync.
        </Banner>
        <Button label="Back to the signatures" onPress={() => router.back()} />
      </Screen>
    );

  const methods = e.methods as readonly ('typed' | 'drawn')[];
  const chosen = method ?? (methods.length === 1 ? methods[0]! : methods.includes('typed') ? 'typed' : 'drawn');
  const err = (field: string) => failure?.errors.find((x) => x.field === field)?.message ?? null;
  const ready = !!identityCheck && typedName.trim().length >= 2 && attested && (chosen !== 'drawn' || !!drawn);

  const record = async () => {
    setBusy(true);
    setFailure(null);
    const r = await captureSignature(s.ctx, {
      caseKind: 'service',
      caseId,
      envelopeId,
      signerId,
      method: chosen,
      typedName,
      drawnImage: chosen === 'drawn' ? drawn : null,
      identityCheck: identityCheck ?? '',
      attested,
    });
    setBusy(false);
    if (r.ok) setSaved(true);
    else setFailure({ message: r.message, errors: r.errors.map((x) => ({ ...(x.field ? { field: x.field } : {}), message: x.message })) });
  };

  return (
    <Screen>
      <Text variant="title">{`Signature of ${signer.name}`}</Text>
      <Card>
        <KeyValue label="Document" value={e.title} />
        {signer.role ? <KeyValue label="Signs as" value={signer.role} /> : null}
        <Text variant="small" muted>
          Hand the device to the signer for their name, signature and confirmation.
        </Text>
      </Card>
      {signer.status === 'attention' && signer.capture?.errors?.length ? (
        <Banner tone="error" title="CCWIS did not accept the earlier signature">
          {signer.capture.errors.map((x) => x.message).join('\n')}
        </Banner>
      ) : null}
      {failure ? <Banner tone="error">{failure.message}</Banner> : null}
      <Section>
        <Card>
          <View style={styles.form}>
            <SingleChoice label="How the signer was identified" required options={data.checks} value={identityCheck} onChange={setIdentityCheck} error={err('identityCheck')} />
            <Field label="Signer types their name" required value={typedName} onChangeText={setTypedName} maxLength={200} autoCapitalize="words" autoCorrect={false} error={err('typedName')} />
            {methods.length > 1 ? (
              <SingleChoice
                label="Signature method"
                options={methods.map((m) => ({ key: m, label: m === 'typed' ? 'Typed name' : 'Drawn signature' }))}
                value={chosen}
                clearable={false}
                onChange={(v) => setMethod((v as 'typed' | 'drawn' | null) ?? chosen)}
                error={err('method')}
              />
            ) : null}
            {chosen === 'drawn' ? (
              drawn ? (
                <View style={styles.form}>
                  <SignatureImage uri={drawn} label={signer.name} />
                  <Button kind="secondary" label="Draw again" onPress={() => setDrawn(null)} />
                </View>
              ) : (
                <SignaturePad label={`Signature drawing area for ${signer.name}`} onDone={setDrawn} />
              )
            ) : null}
            {err('drawnImage') ? <Text color={colors.error}>{err('drawnImage')}</Text> : null}
            <CheckRow label={`${signer.name} confirms they have read the document and sign it of their own free will.`} value={attested} onChange={setAttested} error={err('attested')} />
            <Button icon="draw-pen" label="Record the signature" busy={busy} disabled={!ready} onPress={() => void record()} />
          </View>
        </Card>
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({ form: { gap: space.lg } });
