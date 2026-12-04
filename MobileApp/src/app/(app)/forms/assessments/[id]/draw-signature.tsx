import { useContext } from 'react';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { AssessmentSignatureContext, AssessmentSignatureScreen } from '@/features/forms/ui/AssessmentSignature';

export default function DrawAssessmentSignatureRoute() {
  const { id, kind, caseId } = useLocalSearchParams<{ id: string; kind?: 'cps' | 'service'; caseId?: string }>();
  const router = useRouter();
  const { request } = useContext(AssessmentSignatureContext);

  if (!request) {
    return <Redirect href={{ pathname: '/forms/assessments/[id]', params: { id, kind, caseId } }} />;
  }

  return (
    <AssessmentSignatureScreen
      label={request.label}
      onCancel={router.back}
      onDone={(signature) => {
        request.onDone(signature);
        router.back();
      }}
    />
  );
}
