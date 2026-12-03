import { Stack, useLocalSearchParams } from 'expo-router';
import { ApprovalScreen } from '@/features/forms/screens/ApprovalScreen';

export default function ApprovalRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <>
      <Stack.Screen options={{ title: 'Approval' }} />
      <ApprovalScreen key={id} id={id} />
    </>
  );
}
