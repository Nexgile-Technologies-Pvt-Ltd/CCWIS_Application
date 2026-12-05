import { useEffect, useRef, useState, type ComponentType, type Ref } from 'react';
import { useIsFocused } from 'expo-router';
import { AppState, StyleSheet, View } from 'react-native';
import WebView, { type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';
import { useSessionState } from '@/runtime/SessionProvider';
import { fixedColors, LoadingState, space, Text } from '@/ui';
import { readFile } from '../api';
import { bytesToBase64, useMediaContext } from '../ui/hooks';

interface PlayerHandle {
  postMessage(data: string): void;
}

const PlayerWebView = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<PlayerHandle> }>;
const chunkSize = 96 * 1024; // Divisible by three, so concatenated base64 chunks stay valid.
const playerPage = {
  baseUrl: 'about:blank',
  html: `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; media-src data:; base-uri 'none'; form-action 'none'">
<style>html,body{margin:0;width:100%;height:100%;background:#000;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}video{display:block;width:100%;height:100%;object-fit:contain}</style>
</head><body>
<video controls playsinline webkit-playsinline disablepictureinpicture disableremoteplayback controlslist="nodownload nofullscreen noremoteplayback" aria-label="Saved video"></video>
<script>
  const video = document.querySelector('video');
  const chunks = [];
  const post = (message) => window.ReactNativeWebView.postMessage(message);
  function receive(event) {
    let message;
    try { message = JSON.parse(event.data); } catch (_) { return; }
    if (!message) return;
    if (message.type === 'chunk' && message.index === chunks.length) {
      chunks.push(message.data);
    } else if (message.type === 'open' && chunks.length) {
      const mime = message.mime === 'video/quicktime' ? 'video/quicktime' : 'video/mp4';
      video.src = 'data:' + mime + ';base64,' + chunks.join('');
      chunks.length = 0;
      post('shown');
    }
  }
  window.addEventListener('message', receive);
  document.addEventListener('message', receive);
  document.addEventListener('contextmenu', (event) => event.preventDefault());
  video.addEventListener('error', () => post('error'));
  post('ready');
</script></body></html>`,
};

type VideoProps = { attachmentId: string; contentType: string };

/** Disposes the player and its in-memory source when the viewer is left, backgrounded or locked. */
export function SavedVideoPreview(props: VideoProps) {
  const focused = useIsFocused();
  const { phase } = useSessionState();
  const [foreground, setForeground] = useState(() => AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setForeground(state === 'active'));
    return () => sub.remove();
  }, []);

  return focused && foreground && phase === 'unlocked' ? (
    <VideoPlayer key={props.attachmentId} {...props} />
  ) : null;
}

function VideoPlayer({ attachmentId, contentType }: VideoProps) {
  const ctx = useMediaContext();
  const ref = useRef<PlayerHandle>(null);
  const sending = useRef(false);
  const [status, setStatus] = useState<'loading' | 'shown' | 'error'>('loading');

  const load = async () => {
    const player = ref.current;
    if (!player || sending.current) return;
    sending.current = true;
    try {
      const bytes = await readFile(ctx, attachmentId);
      if (ref.current !== player) return;
      if (!bytes.length) throw new Error('The saved video is empty.');
      for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        player.postMessage(JSON.stringify({
          type: 'chunk',
          index: offset / chunkSize,
          data: bytesToBase64(bytes.subarray(offset, offset + chunkSize)),
        }));
      }
      player.postMessage(JSON.stringify({ type: 'open', mime: contentType }));
    } catch {
      if (ref.current === player) setStatus('error');
    }
  };

  const onMessage = (event: WebViewMessageEvent) => {
    const message = event.nativeEvent.data;
    if (message === 'ready') void load();
    else if (message === 'shown' || message === 'error') setStatus(message);
  };
  const failed = () => setStatus('error');

  if (status === 'error') {
    return <View style={styles.overlay}><Text color={fixedColors.white} center>This video could not be opened on this device.</Text></View>;
  }
  return (
    <View style={styles.fill}>
      <PlayerWebView
        ref={ref}
        source={playerPage}
        style={styles.fill}
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={({ url }) => url === 'about:blank'}
        onMessage={onMessage}
        onError={failed}
        onContentProcessDidTerminate={failed}
        onRenderProcessGone={failed}
        javaScriptEnabled
        javaScriptCanOpenWindowsAutomatically={false}
        setSupportMultipleWindows={false}
        incognito
        cacheEnabled={false}
        cacheMode="LOAD_NO_CACHE"
        domStorageEnabled={false}
        thirdPartyCookiesEnabled={false}
        sharedCookiesEnabled={false}
        allowFileAccess={false}
        allowFileAccessFromFileURLs={false}
        allowUniversalAccessFromFileURLs={false}
        mixedContentMode="never"
        geolocationEnabled={false}
        mediaCapturePermissionGrantType="deny"
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction
        allowsFullscreenVideo={false}
        allowsPictureInPictureMediaPlayback={false}
        allowsAirPlayForMediaPlayback={false}
        allowsLinkPreview={false}
        textInteractionEnabled={false}
        menuItems={[]}
        saveFormDataDisabled
        paymentRequestEnabled={false}
        webviewDebuggingEnabled={false}
        accessibilityLabel="Saved video preview"
      />
      {status === 'loading' ? (
        <View style={styles.overlay} pointerEvents="none"><LoadingState label="Opening the video…" /></View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#000' },
  overlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: space.md },
});
