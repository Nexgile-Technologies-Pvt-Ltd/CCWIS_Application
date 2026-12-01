import net from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DevSmtpSender, emailSenderFromEnv, LogEmailSender } from './email-sender.js';

/** A tiny SMTP sink in the test process: records the session, replies like Mailpit would. */
function sink() {
  const sessions: string[] = [];
  const server = net.createServer((socket) => {
    let data = '';
    let inData = false;
    socket.setEncoding('utf8');
    socket.write('220 sink ready\r\n');
    socket.on('data', (chunk: string) => {
      data += chunk;
      let i: number;
      while ((i = data.indexOf('\r\n')) >= 0) {
        const line = data.slice(0, i);
        data = data.slice(i + 2);
        sessions.push(line);
        if (inData) {
          if (line === '.') {
            inData = false;
            socket.write('250 queued\r\n');
          }
        } else if (line.startsWith('EHLO')) socket.write('250-sink\r\n250 SIZE 1000000\r\n');
        else if (line === 'DATA') {
          inData = true;
          socket.write('354 go ahead\r\n');
        } else if (line === 'QUIT') socket.end('221 bye\r\n');
        else socket.write('250 ok\r\n');
      }
    });
  });
  return { server, sessions };
}

describe('notification e-mail adapters (increment 162)', () => {
  const { server, sessions } = sink();
  let port = 0;

  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as net.AddressInfo).port;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('logs by default and can be turned off', () => {
    expect(emailSenderFromEnv({})).toBeInstanceOf(LogEmailSender);
    expect(emailSenderFromEnv({ NOTIFY_EMAIL: 'off' })).toBeNull();
  });

  it('refuses an SMTP host that is not a local development sink', () => {
    expect(() => emailSenderFromEnv({ NOTIFY_EMAIL: 'smtp', SMTP_HOST: 'smtp.example.com' })).toThrow(
      /not a local development sink/,
    );
  });

  it('speaks plain SMTP to the local sink, without header injection', async () => {
    const sender = new DevSmtpSender('127.0.0.1', port, 'no-reply@ccwis.invalid');
    await sender.send({
      id: 'syn-delivery-1',
      to: 'syn.worker@example.test',
      subject: 'CCWIS: Overdue CPS-26-00001\r\nBcc: someone@example.test',
      body: 'Line one\n.starts with a dot',
    });
    expect(sessions).toContain('MAIL FROM:<no-reply@ccwis.invalid>');
    expect(sessions).toContain('RCPT TO:<syn.worker@example.test>');
    expect(sessions).toContain('Subject: CCWIS: Overdue CPS-26-00001 Bcc: someone@example.test');
    expect(sessions).toContain('..starts with a dot');
    expect(sessions.at(-1)).toBe('QUIT');
  });
});
