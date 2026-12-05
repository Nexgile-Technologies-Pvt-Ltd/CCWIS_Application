import { act, render, screen } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { SavedVideoPreview } from './SavedVideoPreview';

const mockReadFile = jest.fn();
const mockPostMessage = jest.fn();
type PlayerProps = { onMessage: (event: { nativeEvent: { data: string } }) => void };
const mockWebView = jest.fn<void, [PlayerProps]>();
const mockContext = {};
const initialAppState = AppState.currentState;
let mockPhase = 'unlocked';

jest.mock('expo-router', () => ({ useIsFocused: () => true }));
jest.mock('@/runtime/SessionProvider', () => ({ useSessionState: () => ({ phase: mockPhase }) }));
jest.mock('../api', () => ({ readFile: (...args: unknown[]) => mockReadFile(...args) }));
jest.mock('../ui/hooks', () => ({ ...jest.requireActual('../ui/hooks'), useMediaContext: () => mockContext }));
jest.mock('react-native-webview', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: React.forwardRef<{ postMessage: (data: string) => void }, PlayerProps>(function MockVideoWebView(props, ref) {
      React.useImperativeHandle(ref, () => ({ postMessage: mockPostMessage }));
      mockWebView(props);
      return null;
    }),
  };
});

beforeEach(() => {
  AppState.currentState = 'active';
  jest.clearAllMocks();
  mockPhase = 'unlocked';
});
afterEach(() => { AppState.currentState = initialAppState; });

const fromPlayer = (data: string) => mockWebView.mock.calls.at(-1)![0].onMessage({ nativeEvent: { data } });

it('transfers the saved video to the in-app player in ordered chunks', async () => {
  const bytes = new Uint8Array(100_003).fill(17);
  mockReadFile.mockResolvedValueOnce(bytes);
  await render(<SavedVideoPreview attachmentId="saved-video" contentType="video/mp4" />);
  expect(screen.getByRole('progressbar', { name: 'Opening the video…' })).toBeTruthy();

  await act(async () => { fromPlayer('ready'); });
  const messages = mockPostMessage.mock.calls.map(([data]) => JSON.parse(data));
  expect(mockReadFile).toHaveBeenCalledWith(mockContext, 'saved-video');
  expect(messages.map((message) => message.type)).toEqual(['chunk', 'chunk', 'open']);
  expect(messages[2].mime).toBe('video/mp4');
  expect(Buffer.compare(Buffer.from(messages[0].data + messages[1].data, 'base64'), bytes)).toBe(0);

  await act(async () => { fromPlayer('shown'); });
  expect(screen.queryByRole('progressbar', { name: 'Opening the video…' })).toBeNull();
});

it('drops the player on lock and does not send a video that finishes decrypting afterward', async () => {
  let finishRead!: (bytes: Uint8Array) => void;
  mockReadFile.mockReturnValueOnce(new Promise<Uint8Array>((resolve) => { finishRead = resolve; }));
  const element = <SavedVideoPreview attachmentId="saved-video" contentType="video/mp4" />;
  const r = await render(element);
  await act(async () => { fromPlayer('ready'); });
  mockPhase = 'locked';
  await r.rerender(<SavedVideoPreview attachmentId="saved-video" contentType="video/mp4" />);
  await act(async () => { finishRead(new Uint8Array([17])); });

  expect(screen.queryByRole('progressbar', { name: 'Opening the video…' })).toBeNull();
  expect(mockPostMessage).not.toHaveBeenCalled();
});
