import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Image, Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { Stack, useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { CameraView, useCameraPermissions, useMicrophonePermissions, type CameraCapturedPicture } from 'expo-camera';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLiveQuery, useOptionalAppSession, useSessionState } from '@/runtime/SessionProvider';
import { documentCategories, MediaInputError } from '@/features/media/api';
import { pickFile, savePhoto, saveVideo, type CaptureResult } from '@/features/media/device/capture';
import { discardFile } from '@/features/media/device/files';
import { DEFAULT_CATEGORY, MAX_UPLOAD_BYTES, type FieldProblem } from '@/features/media/rules';
import { captureTarget, detailsProblems, formatDuration, parseCapture } from '@/features/media/ui/format';
import { useMediaContext } from '@/features/media/ui/hooks';
import { DetailsForm } from '@/features/media/ui/parts';
import { Banner, Button, elevation, EmptyState, fixedColors, Icon, LoadingState, makeStyles, radius, Screen, space, Text, useColors, useLayout } from '@/ui';

type Taken = { kind: 'photo'; picture: CameraCapturedPicture } | { kind: 'video'; uri: string; durationMs: number | null };
const RecordedVideoPreview = lazy(() => import('@/features/media/ui/RecordedVideoPreview'));

/**
 * Takes a photo or video inside the app (MOB-ATT-01). The camera writes to the app's cache only;
 * once the worker saves, the file is converted if needed (MOB-ATT-03), sealed in the encrypted vault
 * with its SHA-256 (MOB-ATT-04) and the cache copy is deleted. Retake and leaving delete it too.
 * When the camera is refused, the worker can attach a file instead (MA11 b).
 */
export default function CameraScreen() {
  const colors = useColors();
  const styles = useStyles();
  const params = useLocalSearchParams();
  const p = parseCapture(params);
  const router = useRouter();
  const ctx = useMediaContext();
  const layout = useLayout();
  const { bottom } = useSafeAreaInsets();
  const { phase } = useSessionState();
  const focused = useIsFocused();
  const session = useOptionalAppSession();
  const [camPerm, askCam] = useCameraPermissions();
  const [micPerm, askMic] = useMicrophonePermissions();

  const cam = useRef<CameraView>(null);
  const pending = useRef<string | null>(null);
  const mounted = useRef(false);
  const [ready, setReady] = useState(false);
  const [cameraAttempt, setCameraAttempt] = useState(0);
  const [cameraFailed, setCameraFailed] = useState(false);
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [recording, setRecording] = useState<{ startedAt: number } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [taken, setTaken] = useState<Taken | null>(null);
  const [title, setTitle] = useState(p?.title ?? '');
  const [category, setCategory] = useState<string | null>(p?.category ?? null);
  const [problems, setProblems] = useState<readonly FieldProblem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cats = useLiveQuery((s) => documentCategories(s.db), ['ref_data'], []);
  const categories = cats.data ?? [];
  const chosen = category ?? (categories.some((c) => c.key === DEFAULT_CATEGORY) ? DEFAULT_CATEGORY : (categories[0]?.key ?? null));
  const video = p?.mode === 'video';
  const androidVideo = video && Platform.OS === 'android';
  const viewfinderActive = !!p && !!camPerm?.granted && focused && phase === 'unlocked' && !taken;
  const attachCamera = useCallback((instance: CameraView | null) => {
    cam.current = instance;
    if (instance) {
      setReady(false);
      setCameraFailed(false);
    }
  }, []);
  const setVideoDuration = useCallback((uri: string, durationMs: number) => {
    setTaken((clip) => (clip?.kind === 'video' && clip.uri === uri && clip.durationMs !== durationMs ? { ...clip, durationMs } : clip));
  }, []);

  useEffect(() => {
    if (!viewfinderActive || ready || cameraFailed) return;
    const timer = setTimeout(() => setCameraFailed(true), 8000);
    return () => clearTimeout(timer);
  }, [viewfinderActive, ready, cameraFailed, cameraAttempt, facing]);

  // A photo or video not saved is deleted from the cache when the screen closes.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      discardFile(pending.current);
    };
  }, []);

  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setElapsed(Date.now() - recording.startedAt), 500);
    return () => clearInterval(t);
  }, [recording]);

  if (!p) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Camera' }} />
        <EmptyState icon="link-variant-off" title="This link is incomplete">
          Go back and open the record again.
        </EmptyState>
      </Screen>
    );
  }
  const screenTitle = video ? 'Record a video' : 'Take a photo';
  const target = (t: string) => captureTarget(p.target, { category: chosen ?? '', title: t });

  const keep = (t: Taken | null) => {
    const uri = t ? (t.kind === 'photo' ? t.picture.uri : t.uri) : null;
    if (!mounted.current) {
      discardFile(uri);
      return;
    }
    pending.current = uri;
    setTaken(t);
  };

  const shoot = async () => {
    if (!cam.current || !ready || busy) return;
    setError(null);
    try {
      const picture = await cam.current.takePictureAsync({ quality: 0.9, exif: false });
      keep({ kind: 'photo', picture });
    } catch {
      setError('The camera could not take the photo. Try again.');
    }
  };

  const record = async () => {
    if (!cam.current || !ready) return;
    if (recording) {
      cam.current.stopRecording();
      return;
    }
    setError(null);
    const startedAt = Date.now();
    setElapsed(0);
    setRecording({ startedAt });
    try {
      // Stops by itself at the agency's upload limit (MOB-ATT-03; C7 upload-max-bytes).
      const r = await cam.current.recordAsync({ maxFileSize: session?.settings.uploadMaxBytes ?? MAX_UPLOAD_BYTES });
      if (r?.uri) keep({ kind: 'video', uri: r.uri, durationMs: null });
    } catch {
      setError('The camera could not record. Try again.');
    } finally {
      setRecording(null);
    }
  };

  const retake = () => {
    if (taken) discardFile(taken.kind === 'photo' ? taken.picture.uri : taken.uri);
    keep(null);
    setProblems([]);
    setError(null);
  };

  const finish = (r: CaptureResult) => {
    if (r.ok) {
      pending.current = null;
      router.back();
    } else if (r.reason !== 'cancelled') {
      pending.current = null;
      setTaken(null);
      setError(r.message);
    }
  };

  const save = async () => {
    if (!taken) return;
    const pre = detailsProblems(title, chosen);
    setProblems(pre);
    if (pre.length || !chosen) return;
    setBusy(true);
    try {
      const t = target(title.trim());
      // The adapters delete the cache file whatever happens.
      const r = taken.kind === 'photo' ? await savePhoto(ctx, taken.picture, t) : await saveVideo(ctx, { uri: taken.uri }, t, taken.durationMs);
      finish(r);
    } catch (e) {
      if (e instanceof MediaInputError) setProblems(e.problems);
      else {
        pending.current = null;
        setTaken(null);
        setError('The file could not be saved. Take it again.');
      }
    } finally {
      setBusy(false);
    }
  };

  const attachInstead = async () => {
    setBusy(true);
    try {
      finish(await pickFile(ctx, { ...target(title.trim()), title: title.trim() || undefined }));
    } catch {
      setError('The file could not be saved. Try again.');
    } finally {
      setBusy(false);
    }
  };

  // ----- permission (camera; microphone for video sound) ----------------------------------------------
  if (!camPerm) return <Screen><Stack.Screen options={{ title: screenTitle }} /><LoadingState label="Starting camera…" /></Screen>;
  if (!camPerm.granted) {
    return (
      <Screen>
        <Stack.Screen options={{ title: screenTitle }} />
        <EmptyState icon="camera-off-outline" title="The camera is not allowed">
          {camPerm.canAskAgain
            ? 'Allow the camera to take photos and videos for this record. They stay inside this app.'
            : 'Turn on the camera for CCWIS Field in Settings, or attach a file instead.'}
        </EmptyState>
        {error ? <Banner tone="error">{error}</Banner> : null}
        <View style={styles.stack}>
          {camPerm.canAskAgain ? (
            <Button label="Allow the camera" icon="camera-outline" onPress={() => void askCam()} block />
          ) : (
            <Button label="Open Settings" icon="cog-outline" onPress={() => void Linking.openSettings()} block />
          )}
          <Button kind="secondary" label="Attach a file instead" icon="paperclip" busy={busy} onPress={() => void attachInstead()} block />
        </View>
      </Screen>
    );
  }

  // ----- review: title and category, then save or retake ----------------------------------------------
  if (taken) {
    const frameWidth = layout.width - 2 * layout.gutter;
    return (
      <Screen style={{ paddingBottom: bottom }}>
        <Stack.Screen options={{ title: taken.kind === 'photo' ? 'Check the photo' : 'Check the video' }} />
        {taken.kind === 'photo' ? (
          <Image
            source={{ uri: taken.picture.uri }}
            style={[styles.photoReview, { height: Math.min(frameWidth * (taken.picture.height / Math.max(1, taken.picture.width)), layout.height * 0.5) }]}
            resizeMode="contain"
            accessibilityLabel="The photo you took"
          />
        ) : (
          <View style={styles.videoCard}>
            {requireOptionalNativeModule('ExpoVideo') ? (
              <View style={[styles.videoFrame, { height: Math.min(320, layout.height * 0.45) }]}>
                {phase === 'unlocked' && focused && !busy ? (
                  <Suspense fallback={<View style={styles.videoLoading}><LoadingState label="Loading video preview…" /></View>}>
                    <RecordedVideoPreview uri={taken.uri} onDuration={setVideoDuration} />
                  </Suspense>
                ) : null}
              </View>
            ) : null}
            <View style={styles.videoDetails}>
              <Icon name="video-outline" color={colors.primary} />
              <Text variant="label">{taken.durationMs === null ? 'Video' : `Video · ${formatDuration(taken.durationMs)}`}</Text>
            </View>
          </View>
        )}
        {error ? <Banner tone="error">{error}</Banner> : null}
        <DetailsForm
          title={title}
          onTitle={setTitle}
          category={chosen}
          onCategory={setCategory}
          categories={categories}
          fixedCategory={p.category}
          problems={problems}
        />
        <View style={styles.stack}>
          <Button label="Save" icon="content-save-outline" busy={busy} onPress={() => void save()} block />
          <Button kind="secondary" label={taken.kind === 'photo' ? 'Retake' : 'Record again'} icon="camera-retake-outline" onPress={retake} disabled={busy} block />
        </View>
      </Screen>
    );
  }

  // ----- viewfinder -----------------------------------------------------------------------------------
  const micOff = video && micPerm && !micPerm.granted;
  return (
    <View style={styles.fill}>
      <Stack.Screen options={{ title: screenTitle }} />
      {p.prompt ? (
        <View style={styles.prompt}>
          <Icon name="ruler" color={fixedColors.white} />
          <Text color={fixedColors.white} style={styles.flex}>
            {p.prompt}
          </Text>
        </View>
      ) : null}
      {video && micPerm && !micPerm.granted && micPerm.canAskAgain ? (
        <View style={styles.prompt}>
          <Text color={fixedColors.white} style={styles.flex}>
            Allow the microphone to record sound with the video.
          </Text>
          <Button kind="secondary" label="Allow" onPress={() => void askMic()} />
        </View>
      ) : null}
      {error ? (
        <View style={styles.errorBar}>
          <Banner tone="error">{error}</Banner>
        </View>
      ) : null}
      <View style={styles.fill}>
        {viewfinderActive ? (
          <CameraView
            key={cameraAttempt}
            ref={attachCamera}
            style={styles.fill}
            facing={facing}
            mode={video ? 'video' : 'picture'}
            mute={!!micOff}
            videoQuality="720p"
            // Match the preview to the recording and avoid the stream configuration the rear camera rejects.
            ratio={androidVideo ? '16:9' : undefined}
            pictureSize={androidVideo ? '1280x720' : undefined}
            videoStabilizationMode={androidVideo ? 'off' : undefined}
            onCameraReady={() => {
              setReady(true);
              setCameraFailed(false);
            }}
            onMountError={() => {
              setReady(false);
              setCameraFailed(true);
            }}
            accessibilityLabel="Camera viewfinder"
          />
        ) : null}
        {viewfinderActive && !ready ? (
          <View style={[StyleSheet.absoluteFill, styles.cameraStatus]} pointerEvents={cameraFailed ? 'box-none' : 'none'}>
            {cameraFailed ? (
              <View style={styles.cameraError} accessibilityLiveRegion="polite">
                <View style={styles.errorHeading}>
                  <View style={styles.cameraErrorIcon}>
                    <Icon name="alert-outline" color={colors.warningDark} size={18} />
                  </View>
                  <Text variant="subheading" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={styles.flex}>
                    Camera couldn’t start
                  </Text>
                </View>
                <Button
                  kind="secondary"
                  label="Try again"
                  block
                  onPress={() => {
                    setCameraFailed(false);
                    setCameraAttempt((attempt) => attempt + 1);
                  }}
                />
              </View>
            ) : (
              <LoadingState label="Starting camera…" />
            )}
          </View>
        ) : null}
        {recording ? (
          <View pointerEvents="none" style={styles.recording}>
            <View style={styles.recordDot} />
            <Text color={fixedColors.white} weight="700" style={styles.timer}>{formatDuration(elapsed)}</Text>
          </View>
        ) : null}
      </View>
      <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.controlsSafe}>
        <View style={styles.controls}>
          <Pressable
            onPress={() => {
              setReady(false);
              setCameraFailed(false);
              setFacing((f) => (f === 'back' ? 'front' : 'back'));
            }}
            disabled={!!recording}
            accessibilityRole="button"
            accessibilityLabel={facing === 'back' ? 'Use the front camera' : 'Use the back camera'}
            style={[styles.side, styles.flip, recording && styles.dim]}
          >
            <Icon name="camera-flip-outline" size={28} color={fixedColors.white} />
          </Pressable>
          <Pressable
            onPress={() => void (video ? record() : shoot())}
            disabled={!viewfinderActive || !ready}
            accessibilityRole="button"
            accessibilityLabel={video ? (recording ? 'Stop recording' : 'Start recording') : 'Take photo'}
            accessibilityState={{ disabled: !viewfinderActive || !ready }}
            style={({ pressed }) => [styles.shutter, pressed ? styles.shutterPressed : null, !ready ? styles.dim : null]}
          >
            <View style={[styles.shutterInner, video ? styles.recordInner : null, recording ? styles.stopInner : null]} />
          </Pressable>
          <View style={styles.side} />
        </View>
        {video ? (
          <Text color={fixedColors.white} center style={styles.hint}>
            {micOff ? 'Recording without sound. Recording stops at 25 MB.' : 'Recording stops at 25 MB.'}
          </Text>
        ) : null}
      </SafeAreaView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  fill: { flex: 1, backgroundColor: '#000' },
  flex: { flex: 1 },
  stack: { gap: space.sm },
  prompt: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, backgroundColor: fixedColors.cameraPrompt },
  errorBar: { padding: space.sm, backgroundColor: '#000' },
  controlsSafe: { backgroundColor: fixedColors.camera },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.xl,
    paddingVertical: space.lg,
  },
  side: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center' },
  flip: { borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.12)' },
  shutter: { width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: fixedColors.white, alignItems: 'center', justifyContent: 'center' },
  shutterPressed: { opacity: 0.7 },
  dim: { opacity: 0.4 },
  shutterInner: { width: 58, height: 58, borderRadius: 29, backgroundColor: fixedColors.white },
  recordInner: { backgroundColor: '#d83933' },
  stopInner: { width: 30, height: 30, borderRadius: 4 },
  hint: { paddingHorizontal: space.lg, paddingBottom: space.lg },
  cameraStatus: { alignItems: 'center', justifyContent: 'center', padding: space.lg },
  cameraError: {
    width: '100%',
    maxWidth: 440,
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.surface,
    ...elevation.raised,
  },
  errorHeading: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  cameraErrorIcon: { width: 30, height: 30, borderRadius: radius.md, backgroundColor: colors.warningLight, alignItems: 'center', justifyContent: 'center' },
  recording: {
    position: 'absolute',
    alignSelf: 'center',
    top: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    backgroundColor: 'rgba(0,0,0,0.8)',
    paddingVertical: space.xs,
    paddingHorizontal: space.md,
    borderRadius: radius.lg,
  },
  recordDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#ff6058' },
  timer: { fontVariant: ['tabular-nums'] },
  photoReview: { width: '100%', backgroundColor: fixedColors.camera, borderRadius: radius.xl },
  videoCard: { backgroundColor: colors.surface, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.borderLight, overflow: 'hidden' },
  videoFrame: { backgroundColor: '#000' },
  videoLoading: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.md },
  videoDetails: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md },
}));
