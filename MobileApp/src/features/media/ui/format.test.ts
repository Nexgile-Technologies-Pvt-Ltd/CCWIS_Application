import { routes } from '@/features/routes';
import {
  actionError,
  annotationStatus,
  captureTarget,
  detailsProblems,
  documentTypeLabel,
  documentViewer,
  formatDuration,
  formatSize,
  parseCapture,
  parseTarget,
  statusShort,
  statusTone,
} from './format';

/** Parses a route string the way Expo Router hands the screen its search params. */
function paramsOf(href: string): Record<string, string> {
  return Object.fromEntries(new URL(href, 'app://x').searchParams.entries());
}

describe('media screen helpers', () => {
  const target = { kind: 'cps' as const, caseId: 'case-1', ownerType: 'body-marker', ownerId: 'm-1', label: 'Left arm' };

  it('round-trips the list and camera routes', () => {
    expect(parseTarget(paramsOf(routes.media(target)))).toEqual(target);
    const cam = parseCapture(
      paramsOf(routes.mediaCamera({ ...target, mode: 'video', category: 'injury-media', title: 'Bruise', prompt: 'Include a scale reference, such as a ruler, in the frame.' })),
    );
    expect(cam).toEqual({
      target,
      mode: 'video',
      category: 'injury-media',
      title: 'Bruise',
      prompt: 'Include a scale reference, such as a ruler, in the frame.',
    });
    expect(parseCapture(paramsOf(routes.mediaCamera(target)))).toMatchObject({ mode: 'photo', category: null, title: '', prompt: null });
  });

  it('refuses incomplete or odd targets', () => {
    expect(parseTarget({ kind: 'cps', caseId: 'c', ownerType: 'contact' })).toBeNull();
    expect(parseTarget({ kind: 'adoption', caseId: 'c', ownerType: 'contact', ownerId: 'x' })).toBeNull();
    expect(parseTarget({ kind: 'service', caseId: 'c', ownerType: 'Contact Note', ownerId: 'x' })).toBeNull();
    expect(parseTarget({ kind: ['service'], caseId: 'c', ownerType: 'case', ownerId: 'c' })).toEqual({ kind: 'service', caseId: 'c', ownerType: 'case', ownerId: 'c' });
  });

  it('builds the capture target the adapters take', () => {
    expect(captureTarget(target, { category: 'injury-media', title: 'Bruise' })).toEqual({
      caseRef: { kind: 'cps', id: 'case-1' },
      owner: { type: 'body-marker', id: 'm-1' },
      category: 'injury-media',
      title: 'Bruise',
    });
  });

  it('formats sizes, durations, statuses and errors', () => {
    expect(formatSize(900)).toBe('900 bytes');
    expect(formatSize(2048)).toBe('2 KB');
    expect(formatSize(3.4 * 1024 * 1024)).toBe('3.4 MB');
    expect(formatSize(25 * 1024 * 1024)).toBe('25 MB');
    expect(formatDuration(65_000)).toBe('1:05');
    expect(formatDuration(3_723_000)).toBe('1:02:03');
    expect(statusTone({ key: 'held', label: '' })).toBe('warning');
    expect(statusShort({ key: 'in-ccwis', label: '' })).toBe('In CCWIS');
    expect(annotationStatus(null)).toBeNull();
    expect(actionError(new Error('ATTACHMENT_IN_CCWIS'))).toMatch(/can no longer be changed/);
    expect(actionError(new Error('anything'))).toBe('That did not work. Try again.');
    expect(detailsProblems('  ', null).map((p) => p.message)).toEqual(['Enter a title.', 'Choose a category.']);
    expect(detailsProblems('Bruise', 'injury-media')).toEqual([]);
  });

  it('names CCWIS document types and picks their viewer', () => {
    const docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    expect(documentTypeLabel('application/pdf')).toBe('PDF');
    expect(documentTypeLabel('image/png')).toBe('Photo');
    expect(documentTypeLabel(docx)).toBe('Word document');
    expect(documentTypeLabel('text/plain')).toBe('File');
    expect(documentViewer('application/pdf; charset=binary')).toBe('pdf');
    expect(documentViewer('image/jpeg')).toBe('image');
    expect(documentViewer(docx)).toBe('none');
    expect(documentViewer('image/svg+xml')).toBe('none');
  });
});
