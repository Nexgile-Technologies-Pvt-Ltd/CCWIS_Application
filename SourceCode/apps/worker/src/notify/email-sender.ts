import { Logger } from '@nestjs/common';
import net from 'node:net';

/** One e-mail of the notification channel (increment 162). */
export interface EmailMessage {
  readonly id: string;
  readonly to: string;
  readonly subject: string;
  readonly body: string;
}

/** The e-mail adapter (engineering-standard §6.8: an adapter per partner; SES in production, later). */
export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}

/**
 * The default adapter: logs that a message would be sent (its id, never the address or content),
 * so local and test environments never send real e-mail.
 */
export class LogEmailSender implements EmailSender {
  private readonly logger = new Logger('EmailSender');

  async send(message: EmailMessage): Promise<void> {
    this.logger.log(`e-mail ${message.id} logged, not sent (NOTIFY_EMAIL=log)`);
  }
}

/** Hosts a development SMTP sink may run on; anything else is refused (no real e-mail). */
export const DEV_SINK_HOSTS = ['localhost', '127.0.0.1', '::1', 'mailpit'] as const;

/**
 * A plain SMTP client for a local development sink such as Mailpit (no TLS, no authentication):
 * EHLO, MAIL FROM, RCPT TO, DATA, QUIT. It refuses any host that is not a local sink, so it cannot
 * send real e-mail; the production adapter is a separate class.
 */
export class DevSmtpSender implements EmailSender {
  constructor(
    private readonly host: string,
    private readonly port: number,
    private readonly from: string,
    private readonly timeoutMs = 10_000,
  ) {
    if (!(DEV_SINK_HOSTS as readonly string[]).includes(host))
      throw new Error(`SMTP host ${host} is not a local development sink; refusing to send e-mail`);
  }

  async send(message: EmailMessage): Promise<void> {
    const socket = net.createConnection({ host: this.host, port: this.port });
    socket.setTimeout(this.timeoutMs, () => socket.destroy(new Error('SMTP timeout')));
    const replies = replyReader(socket);
    try {
      await expectReply(replies, 220);
      await command(socket, replies, 'EHLO ccwis-worker', 250);
      await command(socket, replies, `MAIL FROM:<${clean(this.from)}>`, 250);
      await command(socket, replies, `RCPT TO:<${clean(message.to)}>`, 250);
      await command(socket, replies, 'DATA', 354);
      const data = [
        `From: <${clean(this.from)}>`,
        `To: <${clean(message.to)}>`,
        `Subject: ${clean(message.subject)}`,
        `Message-ID: <${message.id}@ccwis.invalid>`,
        'Content-Type: text/plain; charset=utf-8',
        '',
        ...message.body.split(/\r?\n/).map((l) => (l.startsWith('.') ? `.${l}` : l)),
        '.',
      ].join('\r\n');
      await command(socket, replies, data, 250);
      await command(socket, replies, 'QUIT', 221);
    } finally {
      socket.destroy();
    }
  }
}

/** No line breaks in headers or addresses (header injection). */
const clean = (s: string) => s.replace(/[\r\n]+/g, ' ');

type Replies = () => Promise<number>;

/** Reads SMTP replies; a multi-line reply ends at a line with a space after the code. */
function replyReader(socket: net.Socket): Replies {
  let buffer = '';
  const codes: number[] = [];
  const waiting: { resolve: (c: number) => void; reject: (e: Error) => void }[] = [];
  socket.setEncoding('utf8');
  socket.on('data', (chunk: string) => {
    buffer += chunk;
    let i: number;
    while ((i = buffer.indexOf('\r\n')) >= 0) {
      const line = buffer.slice(0, i);
      buffer = buffer.slice(i + 2);
      if (/^\d{3} /.test(line) || /^\d{3}$/.test(line)) {
        const code = Number(line.slice(0, 3));
        const next = waiting.shift();
        if (next) next.resolve(code);
        else codes.push(code);
      }
    }
  });
  socket.on('error', (err) => waiting.splice(0).forEach((w) => w.reject(err)));
  socket.on('close', () => waiting.splice(0).forEach((w) => w.reject(new Error('SMTP connection closed'))));
  return () =>
    codes.length
      ? Promise.resolve(codes.shift()!)
      : new Promise<number>((resolve, reject) => waiting.push({ resolve, reject }));
}

async function expectReply(replies: Replies, code: number): Promise<void> {
  const got = await replies();
  if (got !== code) throw new Error(`SMTP replied ${got}, expected ${code}`);
}

async function command(socket: net.Socket, replies: Replies, line: string, code: number): Promise<void> {
  socket.write(`${line}\r\n`);
  await expectReply(replies, code);
}

/** The adapter from the environment: NOTIFY_EMAIL=log (default), smtp (local sink only) or off. */
export function emailSenderFromEnv(env: NodeJS.ProcessEnv): EmailSender | null {
  const mode = env['NOTIFY_EMAIL'] ?? 'log';
  if (mode === 'off') return null;
  if (mode === 'smtp')
    return new DevSmtpSender(
      env['SMTP_HOST'] ?? 'localhost',
      Number(env['SMTP_PORT'] ?? 1025),
      env['NOTIFY_EMAIL_FROM'] ?? 'no-reply@ccwis.invalid',
    );
  return new LogEmailSender();
}
