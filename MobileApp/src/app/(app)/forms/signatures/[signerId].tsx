import { Stack, useLocalSearchParams } from 'expo-router';
import { CaptureSignatureScreen } from '@/features/forms/screens/CaptureSignatureScreen';

export default function CaptureSignatureRoute() {
  const { signerId, caseId, envelopeId } = useLocalSearchParams<{ signerId: string; caseId: string; envelopeId: string }>();
  return (
    <>
      <Stack.Screen options={{ title: 'Signature' }} />
      <CaptureSignatureScreen key={signerId} caseId={caseId} envelopeId={envelopeId} signerId={signerId} />
    </>
  );
}
