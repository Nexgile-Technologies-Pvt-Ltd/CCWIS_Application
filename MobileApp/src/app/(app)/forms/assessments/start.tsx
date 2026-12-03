import { Stack, useLocalSearchParams } from 'expo-router';
import { StartAssessmentScreen } from '@/features/forms/screens/StartAssessmentScreen';

export default function StartAssessmentRoute() {
  const { kind, caseId } = useLocalSearchParams<{ kind: 'cps' | 'service'; caseId: string }>();
  return (
    <>
      <Stack.Screen options={{ title: 'Start an assessment' }} />
      <StartAssessmentScreen kind={kind === 'service' ? 'service' : 'cps'} caseId={caseId} />
    </>
  );
}
