import { darkColors, type SchemeName } from '@/ui/tokens';
import { PDFJS_LIB, PDFJS_WORKER } from './pdfjs.generated';

/**
 * The in-app PDF viewer page (MOB-BRF-03): pdf.js (Mozilla, Apache License 2.0) runs inside a
 * locked-down WebView (PdfView.tsx). The page loads nothing from anywhere: the library and its worker
 * (a classic worker; see scripts/build-pdf-viewer.js) are inlined and started from blob URLs, and its Content-Security-Policy refuses every network
 * request. The PDF's bytes arrive in a message, in memory only, and pages are drawn on canvases with
 * no text layer, so nothing can be selected or copied (MOB-SEC-06).
 *
 * Messages to the app: { type: 'ready' } | { type: 'opened', pages } | { type: 'rendered', pages } |
 * { type: 'error', code: 'PASSWORD' | string }. Message from the app: { type: 'open', data: base64 }.
 */
const CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' blob:",
  'worker-src blob:',
  "style-src 'unsafe-inline'",
  'img-src blob: data:',
  'font-src blob: data:',
  'connect-src blob: data:',
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const lit = (s: string) => JSON.stringify(s).replace(/<\//g, '<\\/');

const SCRIPT = String.raw`
(function () {
  'use strict';
  function post(m) {
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(m));
  }
  var lib = null;
  function load() {
    if (lib) return lib;
    var libUrl = URL.createObjectURL(new Blob([LIB], { type: 'text/javascript' }));
    var workerUrl = URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }));
    lib = import(libUrl).then(function (pdfjs) {
      pdfjs.GlobalWorkerOptions.workerPort = new Worker(workerUrl);
      return pdfjs;
    });
    return lib;
  }
  function bytesOf(b64) {
    var bin = atob(b64);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  var current = null;
  async function open(b64) {
    var host = document.getElementById('pages');
    host.textContent = '';
    try {
      var pdfjs = await load();
      if (current) current.destroy();
      var task = pdfjs.getDocument({
        data: bytesOf(b64),
        isEvalSupported: false,
        enableXfa: false,
        disableAutoFetch: true,
        disableStream: true,
        useSystemFonts: true,
      });
      current = task;
      task.onPassword = function () {
        post({ type: 'error', code: 'PASSWORD' });
        task.destroy();
      };
      var doc = await task.promise;
      post({ type: 'opened', pages: doc.numPages });
      var ratio = Math.min(window.devicePixelRatio || 1, 2);
      var slots = [];
      for (var n = 1; n <= doc.numPages; n++) {
        var page = await doc.getPage(n);
        var base = page.getViewport({ scale: 1 });
        var slot = document.createElement('div');
        slot.className = 'page';
        slot.style.aspectRatio = base.width + ' / ' + base.height;
        slot.setAttribute('role', 'img');
        slot.setAttribute('aria-label', 'Page ' + n + ' of ' + doc.numPages);
        host.appendChild(slot);
        slots.push({ slot: slot, page: page, pageWidth: base.width, done: false });
      }
      var pending = 0;
      function draw(s) {
        if (s.done) return Promise.resolve();
        s.done = true;
        pending++;
        // Keep the bitmap bounded while the page follows the display width.
        var renderWidth = Math.max(200, Math.min(s.slot.clientWidth, 1384));
        var vp = s.page.getViewport({ scale: renderWidth * ratio / s.pageWidth });
        var canvas = document.createElement('canvas');
        canvas.width = Math.floor(vp.width);
        canvas.height = Math.floor(vp.height);
        s.slot.appendChild(canvas);
        return s.page.render({ canvas: canvas, viewport: vp }).promise.then(function () {
          s.page.cleanup();
          pending--;
          if (pending === 0 && slots.every(function (x) { return x.done; })) post({ type: 'rendered', pages: doc.numPages });
        });
      }
      // Pages are drawn as they come into view; the first ones at once.
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (!e.isIntersecting) return;
          var s = slots.find(function (x) { return x.slot === e.target; });
          if (s) draw(s);
        });
      }, { rootMargin: '600px 0px' });
      slots.forEach(function (s) { io.observe(s.slot); });
      await Promise.all(slots.slice(0, 2).map(draw));
    } catch (e) {
      post({ type: 'error', code: (e && e.name) || 'ERROR' });
    }
  }
  function onMessage(ev) {
    var m;
    try { m = JSON.parse(ev.data); } catch (_) { return; }
    if (m && m.type === 'open' && typeof m.data === 'string') open(m.data);
  }
  window.addEventListener('message', onMessage);
  document.addEventListener('message', onMessage);
  ['contextmenu', 'copy', 'cut', 'selectstart', 'dragstart'].forEach(function (t) {
    document.addEventListener(t, function (e) { e.preventDefault(); });
  });
  post({ type: 'ready' });
})();
`;

const html: Partial<Record<SchemeName, string>> = {};

/**
 * The viewer page. The pages are white, as printed; around them the backdrop follows the phone's
 * appearance (light grey, or the dark page colour).
 */
export function pdfViewerHtml(scheme: SchemeName = 'light'): string {
  html[scheme] ??= `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=5, user-scalable=yes">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<style>
html, body { margin: 0; background: ${scheme === 'dark' ? darkColors.background : '#f0f0f0'}; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
#pages { display: flex; flex-direction: column; gap: 8px; padding: 8px; }
.page { position: relative; width: 100%; background: #fff; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3); }
canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
</style></head>
<body><div id="pages" role="document" aria-label="PDF"></div>
<script>
var LIB = ${lit(PDFJS_LIB)};
var WORKER = ${lit(PDFJS_WORKER)};
${SCRIPT}
</script></body></html>`;
  return html[scheme];
}

export type ViewerMessage =
  | { type: 'ready' }
  | { type: 'opened'; pages: number }
  | { type: 'rendered'; pages: number }
  | { type: 'error'; code: string };

export function parseViewerMessage(data: string): ViewerMessage | null {
  try {
    const m = JSON.parse(data) as { type?: unknown; pages?: unknown; code?: unknown };
    if (m.type === 'ready') return { type: 'ready' };
    if ((m.type === 'opened' || m.type === 'rendered') && typeof m.pages === 'number') return { type: m.type, pages: m.pages };
    if (m.type === 'error') return { type: 'error', code: typeof m.code === 'string' ? m.code : 'ERROR' };
    return null;
  } catch {
    return null;
  }
}

/**
 * The WebView's onShouldStartLoadWithRequest: only the bundled page itself may load, so links,
 * redirects and form posts inside a PDF go nowhere (and no file:, data: or blob: page replaces it).
 */
export function allowOnlyTheViewer(req: { url: string }): boolean {
  return req.url === 'about:blank' || req.url === 'about:srcdoc';
}
