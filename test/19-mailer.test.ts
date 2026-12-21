import { afterEach, describe, expect, it, vi } from 'vitest';
import { ResendMailer, mailerFromEnv } from '../src/mailer.js';

describe('Resend mailer', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('posts the message to the Resend API with the API key', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const mailer = new ResendMailer({ apiKey: 're_test', from: 'noreply@example.com' });

    await mailer.send({ to: 'user@example.com', subject: 'Your code', text: '123456' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer re_test');
    expect(JSON.parse(init.body)).toEqual({
      from: 'noreply@example.com',
      to: ['user@example.com'],
      subject: 'Your code',
      text: '123456',
    });
  });

  it('throws with the API error detail when Resend rejects the message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('domain not verified', { status: 403 })),
    );
    const mailer = new ResendMailer({ apiKey: 're_test', from: 'noreply@example.com' });

    await expect(mailer.send({ to: 'user@example.com', subject: 's', text: 't' })).rejects.toThrow(
      'Resend API error 403: domain not verified',
    );
  });

  it('requires RESEND_API_KEY when MAIL_TRANSPORT=resend', () => {
    expect(() => mailerFromEnv({ MAIL_TRANSPORT: 'resend' })).toThrow('RESEND_API_KEY');
  });
});
