import { organizationInviteEmail } from './organization-invite-email.js';

describe('organizationInviteEmail', () => {
  it('defaults to English', () => {
    const message = organizationInviteEmail('member@example.com', 'Acme', 'https://mobilio.app/invite');
    expect(message.subject).toBe("You've been invited to join Acme on Mobilio");
    expect(message.body).toBe('Join here: https://mobilio.app/invite');
  });

  it('uses Russian when it was explicitly selected', () => {
    const message = organizationInviteEmail('member@example.com', 'Acme', 'https://mobilio.app/invite', 'ru');
    expect(message.subject).toBe('Вас пригласили в Acme на Mobilio');
    expect(message.body).toBe('Присоединиться: https://mobilio.app/invite');
  });
});
