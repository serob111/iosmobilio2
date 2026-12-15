import { http, HttpResponse, type JsonBodyType } from 'msw';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_FEATURES, type ProjectConfig } from '@mobilio/config';
import { server } from '../../test/mocks/server.js';

const lookupMock = vi.hoisted(() => vi.fn());
vi.mock('node:dns/promises', () => ({ lookup: lookupMock }));

const { buildAasaDocument, checkClientAasa } = await import('./aasa.js');

beforeAll(() => server.listen());
beforeEach(() => lookupMock.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const TEAM_ID = 'ABCDE12345';

function configWith(overrides: Partial<ProjectConfig['features']> = {}, allowedDomains: string[] = ['client.test']): ProjectConfig {
  return {
    id: 'p1',
    name: 'Test',
    slug: 'test',
    bundleId: 'am.mobilio.test',
    source: { type: 'url', url: 'https://client.test' },
    theme: { primary: '#2563EB', background: '#FFFFFF', statusBar: 'dark' },
    tabs: [{ title: 'Home', icon: 'home', path: '/' }],
    features: { ...DEFAULT_FEATURES, ...overrides },
    allowedDomains,
    trial: true,
  };
}

function serveAasa(body: JsonBodyType) {
  server.use(
    http.get('https://client.test/.well-known/apple-app-site-association', () => HttpResponse.json(body)),
  );
}

describe('buildAasaDocument', () => {
  it('is empty when neither deepLinks nor faceIdSignIn is enabled', () => {
    expect(buildAasaDocument(configWith(), TEAM_ID)).toEqual({});
  });

  it('includes applinks only when deepLinks is enabled', () => {
    const doc = buildAasaDocument(configWith({ deepLinks: true }), TEAM_ID);
    expect(doc).toEqual({
      applinks: { details: [{ appIDs: [`${TEAM_ID}.am.mobilio.test`], components: [{ '/': '/*' }] }] },
    });
  });

  it('includes webcredentials only when faceIdSignIn is enabled', () => {
    const doc = buildAasaDocument(
      configWith({ faceIdSignIn: { enabled: true, usageText: { en: 'x', ru: 'x' } } }),
      TEAM_ID,
    );
    expect(doc).toEqual({ webcredentials: { apps: [`${TEAM_ID}.am.mobilio.test`] } });
  });

  it('includes both when both are enabled', () => {
    const doc = buildAasaDocument(
      configWith({ deepLinks: true, faceIdSignIn: { enabled: true, usageText: { en: 'x', ru: 'x' } } }),
      TEAM_ID,
    );
    expect(doc.applinks).toBeDefined();
    expect(doc.webcredentials).toBeDefined();
  });

  it('includes webcredentials when socialSignIn is enabled, even without faceIdSignIn', () => {
    const doc = buildAasaDocument(
      configWith({ socialSignIn: { ...DEFAULT_FEATURES.socialSignIn, enabled: true, providers: ['google'] } }),
      TEAM_ID,
    );
    expect(doc).toEqual({ webcredentials: { apps: [`${TEAM_ID}.am.mobilio.test`] } });
  });

  it('includes a single webcredentials section when both faceIdSignIn and socialSignIn are enabled', () => {
    const doc = buildAasaDocument(
      configWith({
        faceIdSignIn: { enabled: true, usageText: { en: 'x', ru: 'x' } },
        socialSignIn: { ...DEFAULT_FEATURES.socialSignIn, enabled: true, providers: ['google'] },
      }),
      TEAM_ID,
    );
    expect(doc).toEqual({ webcredentials: { apps: [`${TEAM_ID}.am.mobilio.test`] } });
  });
});

describe('checkClientAasa', () => {
  it('is ok with no reason when the project needs neither section — nothing to check', async () => {
    const status = await checkClientAasa(configWith(), TEAM_ID);
    expect(status).toMatchObject({ ok: true });
    expect(status.reason).toBeUndefined();
  });

  it('fails with NO_DOMAIN when a required feature is enabled but allowedDomains is empty', async () => {
    const config = configWith({ deepLinks: true }, []);
    const status = await checkClientAasa(config, TEAM_ID);
    expect(status).toMatchObject({ ok: false, reason: 'NO_DOMAIN' });
  });

  it('fails with UNREACHABLE when the client site has no AASA file at all', async () => {
    server.use(
      http.get('https://client.test/.well-known/apple-app-site-association', () => HttpResponse.text('not found', { status: 404 })),
    );
    const status = await checkClientAasa(configWith({ deepLinks: true }), TEAM_ID);
    expect(status).toMatchObject({ ok: false, reason: 'UNREACHABLE' });
  });

  it('fails with INVALID_JSON when the file does not parse', async () => {
    server.use(
      http.get('https://client.test/.well-known/apple-app-site-association', () => HttpResponse.text('<html>not json</html>')),
    );
    const status = await checkClientAasa(configWith({ deepLinks: true }), TEAM_ID);
    expect(status).toMatchObject({ ok: false, reason: 'INVALID_JSON' });
  });

  it('fails with MISSING_APPLINKS when the file exists but lacks our appID under applinks', async () => {
    serveAasa({ applinks: { details: [{ appIDs: ['OTHERTEAM.com.other.app'], components: [{ '/': '/*' }] }] } });
    const status = await checkClientAasa(configWith({ deepLinks: true }), TEAM_ID);
    expect(status).toMatchObject({ ok: false, reason: 'MISSING_APPLINKS' });
  });

  it('fails with MISSING_WEBCREDENTIALS when the file exists but lacks our appID under webcredentials', async () => {
    serveAasa({ webcredentials: { apps: ['OTHERTEAM.com.other.app'] } });
    const config = configWith({ faceIdSignIn: { enabled: true, usageText: { en: 'x', ru: 'x' } } });
    const status = await checkClientAasa(config, TEAM_ID);
    expect(status).toMatchObject({ ok: false, reason: 'MISSING_WEBCREDENTIALS' });
  });

  it('is ok when the client file grants our appID, alongside other apps entries', async () => {
    serveAasa({
      applinks: {
        details: [
          { appIDs: ['OTHERTEAM.com.other.app'], components: [{ '/': '/other' }] },
          { appIDs: [`${TEAM_ID}.am.mobilio.test`], components: [{ '/': '/*' }] },
        ],
      },
      webcredentials: { apps: ['OTHERTEAM.com.other.app', `${TEAM_ID}.am.mobilio.test`] },
    });
    const config = configWith({ deepLinks: true, faceIdSignIn: { enabled: true, usageText: { en: 'x', ru: 'x' } } });
    const status = await checkClientAasa(config, TEAM_ID);
    expect(status).toMatchObject({ ok: true });
  });
});
