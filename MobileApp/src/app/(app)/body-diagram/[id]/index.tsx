import { Stack, useLocalSearchParams } from 'expo-router';
import { DiagramScreen } from '@/features/body-diagram/ui/DiagramScreen';

/** One child's body diagram (MOB-BODY-01..11). */
export default function BodyDiagramRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <>
      <Stack.Screen options={{ title: 'Body diagram' }} />
      <DiagramScreen diagramId={String(id)} />
    </>
  );
}
