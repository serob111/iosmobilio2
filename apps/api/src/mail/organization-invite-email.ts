import type { MailMessage } from './mail-sender.js';
import type { EmailLocale } from './email-locale.js';

const copy = {
  en: {
    subject: (organization: string) => `You've been invited to join ${organization} on Mobilio`,
    body: (url: string) => `Join here: ${url}`,
  },
  ru: {
    subject: (organization: string) => `Вас пригласили в ${organization} на Mobilio`,
    body: (url: string) => `Присоединиться: ${url}`,
  },
} as const;

export function organizationInviteEmail(
  email: string,
  organization: string,
  url: string,
  locale: EmailLocale = 'en',
): MailMessage {
  const text = copy[locale];
  return { to: email, subject: text.subject(organization), body: text.body(url) };
}
