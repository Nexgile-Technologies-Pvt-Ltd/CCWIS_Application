import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { routes } from '@/features/routes';
import { NewVisitScreen } from '@/features/visits/ui/NewVisitScreen';
import { useAppSession } from '@/runtime/SessionProvider';

/** /visits/new?kind=&caseId= : starts a visit note on the case (MOB-VIS-01). */
export default function NewVisitRoute() {
  const { ctx } = useAppSession();
  const router = useRouter();
  const { kind, caseId } = useLocalSearchParams<{ kind?: string; caseId?: string }>();
  return (
    <>
      <Stack.Screen options={{ title: 'Add notes' }} />
      <NewVisitScreen ctx={ctx} kind={kind} caseId={caseId} onCreated={(id) => router.replace(routes.visit(id) as Href)} />
    </>
  );
}
