import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { useLiveQuery } from '@/runtime/SessionProvider';
import { documentCategories, MediaInputError } from '@/features/media/api';
import { saveAudio } from '@/features/media/device/capture';
import { discardFile } from '@/features/media/device/files';
import { DEFAULT_CATEGORY, type FieldProblem } from '@/features/media/rules';
import { AUDIO_RECORDING_ENABLED } from '@/features/media/ui/flags';
import { captureTarget, detailsProblems, formatDuration, parseTarget } from '@/features/media/ui/format';
import { useMediaContext } from '@/features/media/ui/hooks';
import { DetailsForm } from '@/features/media/ui/parts';
import { Banner, Button, Card, EmptyState, Icon, LoadingState, makeStyles, radius, Screen, space, Text, useColors } from '@/ui';

/**
 * Interview audio (MOB-VIS-08): records into the app's cache, then seals the recording in the vault
 * and deletes the cache copy. Hidden until decision D23 (consent and retention) and server change C7
 * (CCWIS accepts audio); see ui/flags.ts.
 */
export default function AudioScreen() {
  if (!AUDIO_RECORDING_ENABLED) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Record audio' }} />
        <EmptyState icon="microphone-off" title="Audio recording is not available yet">
          {'It waits for the decision on interview consent and retention.'}
        </EmptyState>
      </Screen>
    );
  }
  return <Recorder />;
}

function Recorder() {
  const colors = useColors();
  const styles = useStyles();
  const params = useLocalSearchParams();
  const target = parseTarget(params);
  const router = useRouter();
  const ctx = useMediaContext();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const rec = useAudioRecorderState(recorder, 500);

  const pending = useRef<string | null>(null);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [done, setDone] = useState<{ uri: string; durationMs: number } | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [problems, setProblems] = useState<readonly FieldProblem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cats = useLiveQuery((s) => documentCategories(s.db), ['ref_data'], []);
  const categories = cats.data ?? [];
  const chosen = category ?? (categories.some((c) => c.key === DEFAULT_CATEGORY) ? DEFAULT_CATEGORY : (categories[0]?.key ?? null));

  useEffect(() => {
    let live = true;
    requestRecordingPermissionsAsync().then(
      (r) => live && setAllowed(r.granted),
      () => live && setAllowed(false),
    );
    const ref = pending;
    return () => {
      live = false;
      discardFile(ref.current);
    };
  }, []);

  if (!target) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Record audio' }} />
        <EmptyState icon="link-variant-off" title="This link is incomplete">
          Go back and open the record again.
        </EmptyState>
      </Screen>
    );
  }
  if (allowed === null) return <Screen><Stack.Screen options={{ title: 'Record audio' }} /><LoadingState /></Screen>;

  const start = async () => {
    setError(null);
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
    } catch {
      setError('The microphone could not start. Try again.');
    }
  };

  const stop = async () => {
    const durationMs = rec.durationMillis;
    await recorder.stop();
    await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
    if (recorder.uri) {
      pending.current = recorder.uri;
      setDone({ uri: recorder.uri, durationMs });
    }
  };

  const again = () => {
    discardFile(done?.uri);
    pending.current = null;
    setDone(null);
  };

  const save = async () => {
    if (!done) return;
    const pre = detailsProblems(title, chosen);
    setProblems(pre);
    if (pre.length || !chosen) return;
    setBusy(true);
    try {
      const r = await saveAudio(ctx, done, captureTarget(target, { category: chosen, title: title.trim() }));
      pending.current = null;
      if (r.ok) router.back();
      else {
        setDone(null);
        setError(r.message);
      }
    } catch (e) {
      if (e instanceof MediaInputError) setProblems(e.problems);
      else setError('The recording could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Record audio' }} />
      {allowed === false ? (
        <Banner tone="warning" title="The microphone is not allowed">
          Turn on the microphone for CCWIS Field in Settings.
        </Banner>
      ) : null}
      {error ? <Banner tone="error">{error}</Banner> : null}
      <Card>
        <View style={styles.center} accessibilityLiveRegion="polite">
          <View style={[styles.statusIcon, rec.isRecording && styles.recordingIcon]}>
            <Icon name={rec.isRecording ? 'record-circle' : 'microphone-outline'} size={30} color={rec.isRecording ? colors.error : colors.primary} />
          </View>
          <Text variant="metric" style={styles.timer}>{formatDuration(done ? done.durationMs : rec.durationMillis)}</Text>
          <Text muted>{rec.isRecording ? 'Recording' : done ? 'Recorded' : 'Ready'}</Text>
        </View>
      </Card>
      {!done ? (
        <Button
          label={rec.isRecording ? 'Stop' : 'Start recording'}
          icon={rec.isRecording ? 'stop' : 'microphone'}
          kind={rec.isRecording ? 'danger' : 'primary'}
          disabled={!allowed}
          onPress={() => void (rec.isRecording ? stop() : start())}
          block
        />
      ) : (
        <View style={styles.stack}>
          <DetailsForm title={title} onTitle={setTitle} category={chosen} onCategory={setCategory} categories={categories} problems={problems} />
          <Button label="Save" icon="content-save-outline" busy={busy} onPress={() => void save()} block />
          <Button kind="secondary" label="Record again" icon="restart" onPress={again} disabled={busy} block />
        </View>
      )}
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  center: { alignItems: 'center', gap: space.sm, paddingVertical: space.lg },
  statusIcon: { width: 60, height: 60, borderRadius: radius.xl, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryLight },
  recordingIcon: { backgroundColor: colors.errorLight },
  timer: { fontVariant: ['tabular-nums'] },
  stack: { gap: space.md },
}));
