import { Stack, useLocalSearchParams } from 'expo-router';
import { AssessmentsScreen } from '@/features/forms/screens/AssessmentsScreen';

export default function AssessmentsRoute() {
  const { kind, caseId } = useLocalSearchParams<{ kind: 'cps' | 'service'; caseId: string }>();
  return (
    <>
      <Stack.Screen options={{ title: 'Assessments' }} />
      <AssessmentsScreen kind={kind === 'service' ? 'service' : 'cps'} caseId={caseId} />
    </>
  );
}
