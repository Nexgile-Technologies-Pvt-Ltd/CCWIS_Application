import { useEvent } from 'expo';
import { VideoView, useVideoPlayer } from 'expo-video';
import { StyleSheet } from 'react-native';
import { Text, colors, space } from '@/ui';

/** Reviews the camera's private temporary file without creating another copy. */
export default function RecordedVideoPreview({ uri }: { uri: string }) {
  const player = useVideoPlayer({ uri, useCaching: false });
  const { status } = useEvent(player, 'statusChange', { status: player.status });

  if (status === 'error') {
    return <Text color={colors.white} center style={styles.message}>This video could not be previewed.</Text>;
  }

  return (
    <VideoView
      style={styles.video}
      player={player}
      nativeControls
      contentFit="contain"
      surfaceType="textureView"
      fullscreenOptions={{ enable: false }}
      allowsPictureInPicture={false}
      accessibilityLabel="Recorded video preview"
    />
  );
}

const styles = StyleSheet.create({
  video: { flex: 1 },
  message: { padding: space.lg },
});
