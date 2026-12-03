import { useState } from 'react';
import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { routes } from '@/features/routes';
import { VisitNoteScreen } from '@/features/visits/ui/VisitNoteScreen';
import { useAppSession } from '@/runtime/SessionProvider';

/** /visits/[contactId] : the visit note, its review, correction and addendum (MOB-VIS-01..07, 09). */
export default function VisitNoteRoute() {
  const { ctx } = useAppSession();
  const router = useRouter();
  const { contactId } = useLocalSearchParams<{ contactId: string }>();
  const [title, setTitle] = useState('Notes');
  return (
    <>
      <Stack.Screen options={{ title }} />
      <VisitNoteScreen
        key={contactId}
        ctx={ctx}
        id={contactId}
        onTitle={setTitle}
        onOpenConflict={(id) => router.push(routes.conflict(id) as Href)}
        onDiscarded={() => (router.canGoBack() ? router.back() : router.replace(routes.myDay() as Href))}
        onOpen={(href) => router.push(href as Href)}
      />
    </>
  );
}
