import {
  MAX_UPLOAD_BYTES,
  checkFileDetails,
  contactSubjectType,
  caseSubjectType,
  isHeavyMedia,
  kindForType,
  normaliseType,
  planImage,
  safeFileName,
  typeFromName,
} from './rules';

describe('media rules copied from CCWIS', () => {
  it('MOB-ATT-03 keeps JPEG and PNG within 25 MB and converts HEIC and other images to JPEG', () => {
    expect(MAX_UPLOAD_BYTES).toBe(25 * 1024 * 1024);
    expect(planImage('image/jpeg', 3_000_000)).toEqual({ action: 'keep' });
    expect(planImage('image/png', 3_000_000)).toEqual({ action: 'keep' });
    expect(planImage('image/heic', 2_000_000)).toEqual({ action: 'to-jpeg', reason: 'type' });
    expect(planImage('image/HEIF', 2_000_000)).toEqual({ action: 'to-jpeg', reason: 'type' });
    expect(planImage('image/webp', 2_000_000)).toEqual({ action: 'to-jpeg', reason: 'type' });
    expect(planImage('image/jpeg', MAX_UPLOAD_BYTES + 1)).toEqual({ action: 'to-jpeg', reason: 'size' });
    expect(planImage('image/png', MAX_UPLOAD_BYTES + 1)).toEqual({ action: 'to-jpeg', reason: 'size' });
  });

  it('MOB-ATT-02 maps content types to attachment kinds and files contact-note documents on the note', () => {
    expect(kindForType('image/jpg')).toBe('photo');
    expect(kindForType('image/heic')).toBe('photo');
    expect(kindForType('application/pdf')).toBe('pdf');
    expect(kindForType('application/vnd.openxmlformats-officedocument.wordprocessingml.document')).toBe('file');
    expect(kindForType('video/quicktime')).toBe('video');
    expect(kindForType('audio/x-m4a')).toBe('audio');
    expect(kindForType('application/zip')).toBeNull();
    expect(normaliseType('image/jpeg; charset=binary')).toBe('image/jpeg');
    expect(typeFromName('IMG_0001.HEIC')).toBe('image/heic');
    expect(typeFromName('interview.m4a')).toBe('audio/mp4');
    expect(typeFromName('noextension')).toBeNull();
    expect(contactSubjectType('cps')).toBe('investigation.contact');
    expect(contactSubjectType('service')).toBe('casework.contact');
    expect(caseSubjectType('cps')).toBe('investigation.case');
    expect(caseSubjectType('service')).toBe('casework.service-case');
  });

  it('MOB-ATT-08 holds photos, video and audio but not scans or documents', () => {
    expect(['photo', 'video', 'audio'].every((k) => isHeavyMedia(k as never))).toBe(true);
    expect(['scan', 'pdf', 'file'].some((k) => isHeavyMedia(k as never))).toBe(false);
  });

  it('MOB-ATT-02 checks title, category, size and type the way the CCWIS upload request does', () => {
    const ok = { title: 'Front porch', category: 'case-records', sizeBytes: 10, contentType: 'image/jpeg' };
    expect(checkFileDetails(ok)).toEqual([]);
    expect(checkFileDetails({ ...ok, title: '   ' }).map((p) => p.code)).toEqual(['REQUIRED']);
    expect(checkFileDetails({ ...ok, title: 'x'.repeat(201) }).map((p) => p.code)).toEqual(['TOO_LONG']);
    expect(checkFileDetails({ ...ok, category: 'Case Records' }).map((p) => p.field)).toEqual(['category']);
    expect(checkFileDetails({ ...ok, sizeBytes: MAX_UPLOAD_BYTES + 1 }).map((p) => p.code)).toEqual(['TOO_LARGE']);
    expect(checkFileDetails({ ...ok, sizeBytes: 0 }).map((p) => p.code)).toEqual(['INVALID']);
    expect(checkFileDetails({ ...ok, contentType: 'application/zip' }).map((p) => p.code)).toEqual(['UNSUPPORTED_TYPE']);
  });

  it('makes safe file names with the stored type’s extension', () => {
    expect(safeFileName('IMG_0001.HEIC', 'image/jpeg')).toBe('IMG_0001.jpg');
    expect(safeFileName('../../etc/passwd', 'application/pdf')).toBe('etc-passwd.pdf');
    expect(safeFileName('', 'audio/mp4')).toBe('file.m4a');
  });
});
