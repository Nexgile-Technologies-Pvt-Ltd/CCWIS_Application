import { createContext, type Dispatch, type SetStateAction } from 'react';
import {  } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { makeStyles, space } from '@/ui';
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
  const styles = useStyles();
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <StatusBar hidden />
      <SignaturePad label={label} onCancel={onCancel} onDone={onDone} fill />
    </SafeAreaView>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { flex: 1, padding: space.md, backgroundColor: colors.background },
}));
