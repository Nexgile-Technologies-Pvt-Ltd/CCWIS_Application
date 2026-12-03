import { Stack } from 'expo-router';
import { ApprovalsScreen } from '@/features/forms/screens/ApprovalsScreen';

export default function ApprovalsRoute() {
  return (
    <>
      <Stack.Screen options={{ title: 'Approvals' }} />
      <ApprovalsScreen />
    </>
  );
}
