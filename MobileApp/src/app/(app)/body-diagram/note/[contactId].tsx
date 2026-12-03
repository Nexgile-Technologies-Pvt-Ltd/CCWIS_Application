import { Stack, useLocalSearchParams } from 'expo-router';
import { NoteDiagramsScreen } from '@/features/body-diagram/ui/NoteDiagramsScreen';

/** The visit note's body diagrams and the child picker (MOB-BODY). */
export default function NoteBodyDiagramsRoute() {
  const { contactId } = useLocalSearchParams<{ contactId: string }>();
  return (
    <>
      <Stack.Screen options={{ title: 'Body diagram' }} />
      <NoteDiagramsScreen contactId={String(contactId)} />
    </>
  );
}
