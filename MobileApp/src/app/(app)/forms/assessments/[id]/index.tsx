import { useCallback, useContext } from 'react';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { AssessmentScreen } from '@/features/forms/screens/AssessmentScreen';
import { AssessmentSignatureContext } from '@/features/forms/ui/AssessmentSignature';

export default function AssessmentRoute() {
  const { id, kind, caseId, mode } = useLocalSearchParams<{ id: string; kind: 'cps' | 'service'; caseId: string; mode?: 'conflict' }>();
  const router = useRouter();
  const { setRequest } = useContext(AssessmentSignatureContext);
  useFocusEffect(useCallback(() => setRequest(null), [setRequest]));

  return (
    <AssessmentScreen
      key={id}
      id={id}
      kind={kind === 'service' ? 'service' : 'cps'}
      caseId={caseId}
      resolveConflict={mode === 'conflict'}
      onSign={(request) => {
        setRequest(request);
        router.navigate({ pathname: '/forms/assessments/[id]/draw-signature', params: { id, kind, caseId } });
      }}
    />
  );
}
