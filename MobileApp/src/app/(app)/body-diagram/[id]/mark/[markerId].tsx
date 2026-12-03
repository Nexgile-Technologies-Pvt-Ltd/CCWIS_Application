import { Stack, useLocalSearchParams } from 'expo-router';
import { MarkScreen } from '@/features/body-diagram/ui/MarkScreen';

/** One mark's details and photos (MOB-BODY-04..06). */
export default function BodyMarkRoute() {
  const { id, markerId } = useLocalSearchParams<{ id: string; markerId: string }>();
  return (
    <>
      <Stack.Screen options={{ title: 'Mark' }} />
      <MarkScreen diagramId={String(id)} markerId={String(markerId)} />
    </>
  );
}
