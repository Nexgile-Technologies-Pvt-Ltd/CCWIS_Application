import { useEvent } from 'expo';
import { VideoView, useVideoPlayer } from 'expo-video';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Button, Text, colors, space } from '@/ui';

/** Reviews the camera's private temporary file without creating another copy. */
export default function RecordedVideoPreview({ uri, onDuration }: { uri: string; onDuration: (uri: string, durationMs: number) => void }) {
  const player = useVideoPlayer({ uri, useCaching: false });
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const [hasFrame, setHasFrame] = useState(false);
  const duration = useEvent(player, 'sourceLoad')?.duration ?? player.duration;

  useEffect(() => {
    if (Number.isFinite(duration) && duration > 0) onDuration(uri, Math.round(duration * 1000));
  }, [duration, onDuration, uri]);

  if (status === 'error') {
    return <Text color={colors.white} center style={styles.message}>This video could not be previewed.</Text>;
  }

  return (
    <View style={styles.video}>
      <VideoView
        style={StyleSheet.absoluteFill}
        player={player}
        nativeControls
        contentFit="contain"
        surfaceType="textureView"
        fullscreenOptions={{ enable: false }}
        allowsPictureInPicture={false}
        onFirstFrameRender={() => setHasFrame(true)}
        accessibilityLabel="Recorded video preview"
      />
      {!hasFrame ? (
        <View style={[StyleSheet.absoluteFill, styles.waiting]} pointerEvents="box-none">
          {status === 'readyToPlay' ? (
            <Button label="Play video" icon="play" onPress={() => player.play()} />
          ) : (
            <View style={styles.loading} accessibilityLiveRegion="polite" pointerEvents="none">
              <ActivityIndicator color={colors.white} />
              <Text color={colors.white}>Loading video preview…</Text>
            </View>
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  video: { flex: 1 },
  message: { padding: space.lg },
  waiting: { alignItems: 'center', justifyContent: 'center', padding: space.lg },
  loading: { alignItems: 'center', gap: space.sm },
});
