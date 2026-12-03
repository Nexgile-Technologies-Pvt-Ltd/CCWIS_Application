import { Stack, useLocalSearchParams } from 'expo-router';
import type { CaseKind } from '@/core/api/types';
import { CaseSummary } from '@/screens/case/CaseSummary';

export default function CaseRoute() {
  const { kind, id } = useLocalSearchParams<{ kind: string; id: string }>();
  const k: CaseKind = kind === 'cps' ? 'cps' : 'service';
  return (
    <>
      <Stack.Screen options={{ title: k === 'cps' ? 'CPS case' : 'Service case' }} />
      <CaseSummary kind={k} id={String(id)} />
    </>
  );
}
