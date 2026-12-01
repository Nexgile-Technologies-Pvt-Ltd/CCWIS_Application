import { type OutboundEnvelope, PermanentDeliveryError } from '@ccwis/engine-interfaces';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EnvEndpointDirectory, EnvSecretResolver, resolveEndpoint } from './endpoints.js';
import { FileTransport, MockHttpTransport, TransportRegistry } from './transports.js';

const envelope = (body: string, extra: Partial<OutboundEnvelope> = {}): OutboundEnvelope => ({
  messageId: '0199c000-0000-7000-8000-000000000166',
  idempotencyKey: 'afcars-file:SYN-EVENT-1',
  adapterId: 'afcars-file',
  agencyId: 'SYN-AGENCY',
  fileName: 'AFCARS_OOH_27_202609.xml',
  contentType: 'application/xml',
  body,
  sha256: createHash('sha256').update(body, 'utf8').digest('hex'),
  settings: {},
  ...extra,
});

describe('file transport (increment 166)', () => {
  let root: string;
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'ccwis-syn-adapter-'));
  });
  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });
  const endpoint = () => ({ name: 'syn-drop', location: root, secrets: {} });

  it('writes the file under the agency folder and the subfolder, with a manifest when asked', async () => {
    const receipt = await new FileTransport().deliver(
      endpoint(),
      envelope('<SYN/>', { settings: { subfolder: 'afcars', writeManifest: true } }),
    );
    expect(receipt.reference).toBe('AFCARS_OOH_27_202609.xml');
    const folder = join(root, 'SYN-AGENCY', 'afcars');
    expect(await readFile(join(folder, 'AFCARS_OOH_27_202609.xml'), 'utf8')).toBe('<SYN/>');
    const manifest = JSON.parse(
      await readFile(join(folder, 'AFCARS_OOH_27_202609.xml.manifest.json'), 'utf8'),
    );
    expect(manifest.sha256).toBe(envelope('<SYN/>').sha256);
    expect((await readdir(folder)).some((f) => f.endsWith('.part'))).toBe(false);
  });

  it('is idempotent for the same content and refuses different content under the same name', async () => {
    const t = new FileTransport();
    await t.deliver(endpoint(), envelope('<SYN one/>', { fileName: 'SYN_TWICE.xml' }));
    await expect(
      t.deliver(endpoint(), envelope('<SYN one/>', { fileName: 'SYN_TWICE.xml' })),
    ).resolves.toEqual({
      reference: 'SYN_TWICE.xml',
    });
    await expect(
      t.deliver(endpoint(), envelope('<SYN two/>', { fileName: 'SYN_TWICE.xml' })),
    ).rejects.toBeInstanceOf(PermanentDeliveryError);
  });

  it('never writes outside the endpoint folder', async () => {
    await new FileTransport().deliver(
      endpoint(),
      envelope('<SYN/>', { fileName: '../../escape.xml', agencyId: '..' }),
    );
    expect(await readdir(root)).not.toContain('escape.xml');
  });
});

describe('mock-http transport and registry', () => {
  it('dedupes on the idempotency key, fails when told and refuses permanently', async () => {
    const t = new MockHttpTransport();
    const ep = { name: 'syn', location: 'mock://syn', secrets: { token: 'SYN' } };
    const first = await t.deliver(ep, envelope('{}'));
    expect(await t.deliver(ep, envelope('{}'))).toEqual(first);
    expect(t.accepted).toBe(1);
    expect(t.calls[0]?.hasToken).toBe(true);
    t.failNext = 1;
    await expect(t.deliver(ep, envelope('{}'))).rejects.toThrow(/503/);
    t.refuse = true;
    await expect(t.deliver(ep, envelope('{}'))).rejects.toBeInstanceOf(PermanentDeliveryError);
  });

  it('refuses a transport this release does not implement', () => {
    const registry = new TransportRegistry([new MockHttpTransport()]);
    expect(registry.get('mock-http').kind).toBe('mock-http');
    expect(() => registry.get('sftp')).toThrow(PermanentDeliveryError);
  });
});

describe('endpoints and secrets', () => {
  it('locates a named endpoint from the deployment and resolves secrets by name only', async () => {
    const env = { ADAPTER_FILE_ROOT: '/srv/syn-drop/', SYN_PARTNER_TOKEN: 'synthetic-token' };
    const directory = new EnvEndpointDirectory(env);
    expect(directory.locate('file', 'afcars')).toBe('/srv/syn-drop/afcars');
    expect(() => directory.locate('http', 'syn-partner')).toThrow(/ADAPTER_ENDPOINT_SYN_PARTNER/);
    const secrets = new EnvSecretResolver(env);
    const ep = await resolveEndpoint(directory, secrets, 'mock-http', 'syn', {
      token: 'env:SYN_PARTNER_TOKEN',
    });
    expect(ep).toEqual({ name: 'syn', location: 'mock://syn', secrets: { token: 'synthetic-token' } });
    await expect(secrets.resolve('env:MISSING_SECRET')).rejects.toBeInstanceOf(PermanentDeliveryError);
    await expect(secrets.resolve('sm:ccwis/dev/syn')).rejects.toThrow(/Secrets Manager/);
  });
});
