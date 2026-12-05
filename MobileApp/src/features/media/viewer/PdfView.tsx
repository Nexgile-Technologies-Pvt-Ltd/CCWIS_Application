import { useMemo, useRef, useState, type ComponentType, type Ref } from 'react';
import { Platform, View } from 'react-native';
import WebView, { type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';
import { Banner, LoadingState, makeStyles, space, Text, useScheme } from '@/ui';
import { bytesToBase64 } from '../ui/hooks';
import { allowOnlyTheViewer, parseViewerMessage, pdfViewerHtml } from './html';

/** The WebView's imperative handle (react-native-webview forwards it; its types leave `ref` out). */
interface WebViewHandle {
  postMessage(data: string): void;
  reload(): void;
}
const LockedWebView = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>;

/**
 * A kept PDF inside the app (MOB-BRF-03), drawn by pdf.js in a WebView that is locked down: it loads
 * only the bundled viewer page, refuses every navigation, keeps no cache, cookies or storage, cannot
 * reach files, and offers no text selection, copy or link preview (MOB-SEC-06). The PDF's bytes are
 * passed in a message, in memory only.
 */
export function PdfView({ bytes, title }: { bytes: Uint8Array; title: string }) {
  const styles = useStyles();
  const ref = useRef<WebViewHandle>(null);
  // A new appearance reloads the page with its backdrop; the page then asks for the PDF again ("ready").
  const scheme = useScheme();
  const html = useMemo(() => pdfViewerHtml(scheme), [scheme]);
  const [state, setState] = useState<{ phase: 'loading' | 'shown' | 'error'; pages: number; message: string | null }>({
    phase: 'loading',
    pages: 0,
    message: null,
  });

  const onMessage = (e: WebViewMessageEvent) => {
    const m = parseViewerMessage(e.nativeEvent.data);
    if (!m) return;
    if (m.type === 'ready') ref.current?.postMessage(JSON.stringify({ type: 'open', data: bytesToBase64(bytes) }));
    else if (m.type === 'opened' || m.type === 'rendered') setState({ phase: 'shown', pages: m.pages, message: null });
    else
      setState({
        phase: 'error',
        pages: 0,
        message: m.code === 'PASSWORD' ? 'This PDF has a password, so it cannot be shown in the app.' : 'This PDF could not be shown in the app.',
      });
  };

  return (
    <View style={styles.fill}>
      {state.phase === 'shown' ? (
        <Text variant="small" muted style={styles.pages} accessibilityLiveRegion="polite">
          {`${title}, ${state.pages} ${state.pages === 1 ? 'page' : 'pages'}`}
        </Text>
      ) : null}
      {state.phase === 'error' ? <Banner tone="error">{state.message!}</Banner> : null}
      <LockedWebView
        ref={ref}
        style={styles.fill}
        source={{ html, baseUrl: 'about:blank' }}
        originWhitelist={['about:*']}
        onShouldStartLoadWithRequest={allowOnlyTheViewer}
        onMessage={onMessage}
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
        allowsInlineMediaPlayback={false}
        allowsLinkPreview={false}
        dataDetectorTypes={Platform.OS === 'ios' ? ['none'] : undefined}
        textInteractionEnabled={false}
        menuItems={[]}
        saveFormDataDisabled
        paymentRequestEnabled={false}
        webviewDebuggingEnabled={false}
        setBuiltInZoomControls
        setDisplayZoomControls={false}
        onContentProcessDidTerminate={() => ref.current?.reload()}
        onRenderProcessGone={() => setState({ phase: 'error', pages: 0, message: 'This PDF could not be shown in the app.' })}
        accessibilityLabel={`PDF: ${title}`}
      />
      {state.phase === 'loading' ? (
        <View style={styles.overlay} pointerEvents="none">
          <LoadingState label="Opening the document…" />
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  fill: { flex: 1, backgroundColor: colors.background },
  pages: { paddingHorizontal: space.lg, paddingVertical: space.xs },
  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', padding: space.md },
}));
