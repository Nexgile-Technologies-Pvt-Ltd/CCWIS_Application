import { Stack, useLocalSearchParams } from 'expo-router';
import { SignaturesScreen } from '@/features/forms/screens/SignaturesScreen';

export default function SignaturesRoute() {
  const { caseId } = useLocalSearchParams<{ caseId: string }>();
  return (
    <>
      <Stack.Screen options={{ title: 'Signatures' }} />
      <SignaturesScreen caseId={caseId} />
    </>
  );
}
