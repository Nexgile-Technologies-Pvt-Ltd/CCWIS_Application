import { useState } from 'react';
import { Stack, useRouter } from 'expo-router';
import { AssessmentSignatureContext, type AssessmentSignatureRequest } from '@/features/forms/ui/AssessmentSignature';
import { NavigationHeader, useColors } from '@/ui';

export default function AssessmentLayout() {
  const colors = useColors();
  const router = useRouter();
  const [request, setRequest] = useState<AssessmentSignatureRequest | null>(null);

  return (
    <AssessmentSignatureContext.Provider value={{ request, setRequest }}>
      <Stack screenOptions={{ contentStyle: { backgroundColor: colors.background } }}>
        <Stack.Screen
          name="index"
          options={{
            title: 'Assessment',
            orientation: 'portrait_up',
            header: () => <NavigationHeader title="Assessment" onBack={router.canGoBack() ? router.back : undefined} />,
          }}
        />
        <Stack.Screen
          name="draw-signature"
          options={{
            title: 'Draw signature',
            orientation: 'landscape',
            headerShown: false,
            gestureEnabled: false,
            animation: 'fade',
          }}
        />
      </Stack>
    </AssessmentSignatureContext.Provider>
  );
}
