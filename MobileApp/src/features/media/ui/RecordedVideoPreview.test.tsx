import { render } from '@testing-library/react-native';
import RecordedVideoPreview from './RecordedVideoPreview';

jest.mock('expo', () => ({
  ...jest.requireActual('expo'),
  useEvent: (_player: unknown, event: string) =>
    event === 'sourceLoad' ? { duration: 2.24 } : { status: 'readyToPlay' },
}));

jest.mock('expo-video', () => ({
  VideoView: () => null,
  useVideoPlayer: () => ({ duration: 0, play: jest.fn() }),
}));

it('reports the duration of the loaded clip in milliseconds', async () => {
  const onDuration = jest.fn();
  await render(<RecordedVideoPreview uri="file:///test-clip.mp4" onDuration={onDuration} />);
  expect(onDuration).toHaveBeenCalledWith('file:///test-clip.mp4', 2240);
});
