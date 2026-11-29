import type { MailMessage } from './mail-sender.js';
import type { EmailLocale } from './email-locale.js';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
}

const copy = {
  en: {
    subject: 'Your Mobilio sign-in link',
    heading: 'Sign in to Mobilio',
    preheader: 'Tap to sign in. The link works for 15 minutes.',
    introText: (email: string) => `Open this one-time link to sign in as ${email}. It works for 15 minutes:`,
    introHtml: (email: string) => `Tap the button to sign in as ${email}. The link works once, for 15 minutes.`,
    button: 'Sign in',
    fallback: 'Button not working? Paste this into your browser:',
    ignore: "Didn't ask for this? Ignore this email and no one gets in.",
  },
  ru: {
    subject: 'Ссылка для входа в Mobilio',
    heading: 'Войти в Mobilio',
    preheader: 'Нажмите, чтобы войти. Ссылка действует 15 минут.',
    introText: (email: string) => `Откройте эту одноразовую ссылку, чтобы войти как ${email}. Она действует 15 минут:`,
    introHtml: (email: string) => `Нажмите кнопку, чтобы войти как ${email}. Ссылка одноразовая и действует 15 минут.`,
    button: 'Войти',
    fallback: 'Кнопка не работает? Скопируйте эту ссылку в браузер:',
    ignore: 'Не запрашивали вход? Просто проигнорируйте это письмо.',
  },
} as const;

export function magicLinkEmail(email: string, url: string, locale: EmailLocale = 'en'): MailMessage {
  const safeEmail = escapeHtml(email);
  const safeUrl = escapeHtml(url);
  const company = process.env.NEXT_PUBLIC_COMPANY_LEGAL_NAME ?? 'Mobilio';
  const address = process.env.NEXT_PUBLIC_COMPANY_ADDRESS ?? 'Yerevan, Armenia';
  const text = copy[locale];
  const subject = text.subject;
  const body = [
    text.heading, '',
    text.introText(email),
    url, '',
    text.ignore, '',
    `Mobilio · ${company}, ${address}`,
  ].join('\n');
  const html = `<!doctype html><html><body style="margin:0;background:#F3F0FF;color:#17112E;font-family:Arial,sans-serif"><div style="display:none;max-height:0;overflow:hidden">${text.preheader}</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F3F0FF"><tr><td align="center" style="padding:40px 20px"><table role="presentation" width="560" cellspacing="0" cellpadding="0" style="width:100%;max-width:560px;background:#FFFFFF;border-radius:24px"><tr><td style="padding:40px"><div style="font-size:20px;font-weight:800;letter-spacing:-.02em">mobilio</div><h1 style="margin:22px 0 14px;font-size:28px;line-height:1.15;letter-spacing:-.03em">${text.heading}</h1><p style="margin:0 0 22px;font-size:16px;line-height:1.55">${text.introHtml(safeEmail)}</p><a href="${safeUrl}" style="display:inline-block;padding:16px 28px;border-radius:999px;background:#4B2BE0;color:#FFFFFF;font-size:16px;font-weight:700;text-decoration:none">${text.button}</a><p style="margin:22px 0 0;font-size:14px;line-height:1.55;color:#55506A">${text.fallback}<br><a href="${safeUrl}" style="color:#4B2BE0;word-break:break-all">${safeUrl}</a></p><div style="height:1px;background:#EFEBFA;margin:22px 0"></div><p style="margin:0;font-size:13px;line-height:1.55;color:#55506A">${text.ignore}</p></td></tr></table><p style="margin:20px 0 0;font-size:12px;line-height:1.6;color:#55506A">Mobilio · ${escapeHtml(company)}, ${escapeHtml(address)}</p></td></tr></table></body></html>`;
  return { to: email, subject, body, html };
}
