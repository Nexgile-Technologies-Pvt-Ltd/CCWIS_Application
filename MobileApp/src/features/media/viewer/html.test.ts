import { allowOnlyTheViewer, parseViewerMessage, pdfViewerHtml } from './html';
import { darkColors } from '@/ui/tokens';
import { PDFJS_VERSION } from './pdfjs.generated';

describe('in-app PDF viewer page', () => {
  const html = pdfViewerHtml();

  it('refuses every network request through its Content-Security-Policy', () => {
    const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(html)?.[1] ?? '';
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("connect-src blob: data:");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("form-action 'none'");
    // Only the page's own inline script and blob: URLs it makes itself may run: no remote origin.
    expect(csp).not.toMatch(/https?:|\*/);
  });

  it('keeps the inlined library inside its one script element', () => {
    expect(html.match(/<\/script/gi)).toHaveLength(1);
    expect(html.match(/<script/gi)).toHaveLength(1);
    expect(html).not.toContain('<!--');
  });

  it('blocks text selection and copy (MOB-SEC-06)', () => {
    expect(html).toContain('user-select: none');
    for (const ev of ['copy', 'cut', 'selectstart', 'contextmenu']) expect(html).toContain(`'${ev}'`);
  });

  it('bundles a pinned pdf.js', () => {
    expect(PDFJS_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pdfViewerHtml()).toBe(html);
  });

  it('keeps the pages white and puts them on a backdrop that follows the appearance', () => {
    const dark = pdfViewerHtml('dark');
    expect(html).toContain('html, body { margin: 0; background: #f0f0f0;');
    expect(dark).toContain(`html, body { margin: 0; background: ${darkColors.background};`);
    for (const page of [html, dark]) expect(page).toContain('.page { position: relative; width: 100%; background: #fff;');
    // The dark page differs only in its backdrop: the same locked-down viewer.
    expect(dark.replace(darkColors.background, '#f0f0f0')).toBe(html);
    expect(pdfViewerHtml('dark')).toBe(dark);
  });

  it('reads only the messages the page sends', () => {
    expect(parseViewerMessage('{"type":"ready"}')).toEqual({ type: 'ready' });
    expect(parseViewerMessage('{"type":"opened","pages":3}')).toEqual({ type: 'opened', pages: 3 });
    expect(parseViewerMessage('{"type":"rendered","pages":1}')).toEqual({ type: 'rendered', pages: 1 });
    expect(parseViewerMessage('{"type":"error","code":"PASSWORD"}')).toEqual({ type: 'error', code: 'PASSWORD' });
    expect(parseViewerMessage('{"type":"error"}')).toEqual({ type: 'error', code: 'ERROR' });
    expect(parseViewerMessage('{"type":"opened"}')).toBeNull();
    expect(parseViewerMessage('{"type":"navigate","url":"https://example.test"}')).toBeNull();
    expect(parseViewerMessage('not json')).toBeNull();
  });

  it('lets only the bundled page load in the WebView', () => {
    expect(allowOnlyTheViewer({ url: 'about:blank' })).toBe(true);
    expect(allowOnlyTheViewer({ url: 'about:srcdoc' })).toBe(true);
    for (const url of ['https://example.test/', 'http://example.test/', 'file:///data/user/0/x.pdf', 'javascript:alert(1)', 'data:text/html,hi', 'blob:null/1', 'about:blankx'])
      expect(allowOnlyTheViewer({ url })).toBe(false);
  });
});
