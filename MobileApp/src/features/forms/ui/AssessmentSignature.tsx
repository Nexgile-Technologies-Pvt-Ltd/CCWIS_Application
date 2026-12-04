import { createContext, type Dispatch, type SetStateAction } from 'react';
import { StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, space } from '@/ui';
import { SignaturePad } from './SignaturePad';

export interface AssessmentSignatureRequest {
  label: string;
  onDone: (signature: string) => void;
}

// Keep the signature and its field callback in memory within the assessment's stack.
export const AssessmentSignatureContext = createContext<{
  request: AssessmentSignatureRequest | null;
  setRequest: Dispatch<SetStateAction<AssessmentSignatureRequest | null>>;
}>({ request: null, setRequest: () => {} });

export function AssessmentSignatureScreen({ label, onCancel, onDone }: AssessmentSignatureRequest & { onCancel: () => void }) {
  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar hidden />
      <SignaturePad label={label} onCancel={onCancel} onDone={onDone} fill />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: space.md, backgroundColor: colors.background },
});
