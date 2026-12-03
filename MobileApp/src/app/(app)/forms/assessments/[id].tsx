import { Stack, useLocalSearchParams } from 'expo-router';
import { AssessmentScreen } from '@/features/forms/screens/AssessmentScreen';

export default function AssessmentRoute() {
  const { id, kind, caseId } = useLocalSearchParams<{ id: string; kind: 'cps' | 'service'; caseId: string }>();
  return (
    <>
      <Stack.Screen options={{ title: 'Assessment' }} />
      <AssessmentScreen key={id} id={id} kind={kind === 'service' ? 'service' : 'cps'} caseId={caseId} />
    </>
  );
}
