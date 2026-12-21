import nodemailer, { type Transporter } from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

export class MemoryMailer implements Mailer {
  readonly outbox: MailMessage[] = [];

  async send(message: MailMessage): Promise<void> {
    this.outbox.push(message);
  }
}

export class ConsoleMailer implements Mailer {
  async send(message: MailMessage): Promise<void> {
    // eslint-disable-next-line no-console
    console.log(`[mail] to=${message.to} subject=${message.subject}\n${message.text}`);
  }
}

export interface SmtpOptions {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  pass?: string;
  from: string;
}

export class SmtpMailer implements Mailer {
  private readonly transporter: Transporter;

  constructor(private readonly options: SmtpOptions) {
    this.transporter = nodemailer.createTransport({
      host: options.host,
      port: options.port,
      secure: options.secure,
      auth: options.user ? { user: options.user, pass: options.pass } : undefined,
    });
  }

  async send(message: MailMessage): Promise<void> {
    await this.transporter.sendMail({
      from: this.options.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
    });
  }
}

export interface ResendOptions {
  apiKey: string;
  from: string;
  apiUrl?: string;
}

export class ResendMailer implements Mailer {
  constructor(private readonly options: ResendOptions) {}

  async send(message: MailMessage): Promise<void> {
    const response = await fetch(this.options.apiUrl ?? 'https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.options.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: this.options.from,
        to: [message.to],
        subject: message.subject,
        text: message.text,
      }),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`Resend API error ${response.status}${detail ? `: ${detail}` : ''}`);
    }
  }
}

export function mailerFromEnv(env: NodeJS.ProcessEnv = process.env): Mailer {
  const transport = (env.MAIL_TRANSPORT ?? 'console').toLowerCase();
  if (transport === 'memory') return new MemoryMailer();
  if (transport === 'resend') {
    const apiKey = env.RESEND_API_KEY;
    if (!apiKey) throw new Error('RESEND_API_KEY is required when MAIL_TRANSPORT=resend');
    return new ResendMailer({
      apiKey,
      from: env.MAIL_FROM ?? 'openremote@localhost',
      apiUrl: env.RESEND_API_URL,
    });
  }
  if (transport === 'smtp') {
    const host = env.SMTP_HOST;
    if (!host) throw new Error('SMTP_HOST is required when MAIL_TRANSPORT=smtp');
    return new SmtpMailer({
      host,
      port: Number(env.SMTP_PORT ?? 587),
      secure: ['1', 'true', 'yes'].includes((env.SMTP_SECURE ?? '').toLowerCase()),
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
      from: env.MAIL_FROM ?? 'openremote@localhost',
    });
  }
  return new ConsoleMailer();
}
