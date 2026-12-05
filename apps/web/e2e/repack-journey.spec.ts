import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type Page } from '@playwright/test';
import enMessages from '../messages/en.json';
import ruMessages from '../messages/ru.json';
import { E2E_API_ORIGIN, extractUrl, readMailLines, resetRateLimitBuckets, waitForMail } from './helpers';

const API_BASE = E2E_API_ORIGIN;
const ZIP_HEADER = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

type Locale = 'en' | 'ru';
const MESSAGES: Record<Locale, typeof enMessages> = { en: enMessages, ru: ruMessages };

function localePath(locale: Locale, path: string): string {
  return locale === 'ru' ? `/ru${path}` : path;
}

/** Same minimal real local "site" as journey.spec.ts — only needed to get from the home page to a claimable project. */
function startSite(): Promise<{ server: Server; port: number }> {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><head><title>Repack Journey Test Site</title></head><body></body></html>');
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: (server.address() as AddressInfo).port }));
  });
}

type FakeRunnerDispatch = { id: string; token: string; baseUrl: string };

async function fakeRunnerDispatched(page: Page): Promise<FakeRunnerDispatch[]> {
  const res = await page.request.get(`${API_BASE}/_test/fake-runner/dispatched`);
  return res.json();
}

/**
 * Every internal repack step name this test can throw at the fake runner's new
 * /progress callback — deliberately spans multiple visible stages AND includes two
 * steps ("downloadIcon", "sign") that collapse into stages ("building", "signing")
 * which also have other steps reported later, so the UI assertion below is proving
 * real grouping/summing, not just a 1:1 relabeling.
 */
const FAKE_STEP_TIMINGS = [
  { step: 'fetchActiveBase', durationMs: 50 },
  { step: 'ensureBundleId', durationMs: 75 },
  { step: 'downloadIcon', durationMs: 25 },
  { step: 'sign', durationMs: 200 },
];

/**
 * Drives the FakeRunner through the exact shape a real RepackRunner/processRepackJob
 * build goes through — queued -> building (with real, incrementally-visible
 * step_timings, via the Фаза 6 /builds/:id/progress callback) -> done — without needing
 * a real worker, rcodesign, or Apple API call. kind is already 'adhoc' by default
 * (BuildsService.createBuild never overrides it), so apps/web's BuildsBlock renders
 * exactly the same progress checklist + "Install on iPhone" UI a real repack build
 * would produce.
 */
async function driveFakeRepackBuildToDone(page: Page, build: FakeRunnerDispatch): Promise<void> {
  const bearer = { Authorization: `Bearer ${build.token}` };

  await page.request.post(`${API_BASE}/builds/${build.id}/start`, {
    headers: bearer,
    data: { runId: 1, runUrl: 'https://example.invalid/not-a-real-run' },
  });

  await page.request.post(`${API_BASE}/builds/${build.id}/progress`, {
    headers: bearer,
    data: { stepTimings: FAKE_STEP_TIMINGS },
  });
}

async function finishFakeRepackBuild(page: Page, build: FakeRunnerDispatch): Promise<void> {
  const bearer = { Authorization: `Bearer ${build.token}` };
  const zip = Buffer.concat([ZIP_HEADER, Buffer.from('fake e2e repack journey ipa contents')]);
  await page.request.post(`${API_BASE}/builds/${build.id}/ipa`, {
    headers: { ...bearer, 'Content-Type': 'application/octet-stream' },
    data: zip,
  });
}

/** Signs in (magic link via the mail log, same convention as journey.spec.ts), creates a draft from a real local site, and claims it into an org — minimal path to a project with a working Build .ipa button. */
async function signInAndClaimProject(page: Page, locale: Locale, email: string, site: { port: number }): Promise<string> {
  const t = MESSAGES[locale];

  await page.goto(localePath(locale, '/'));
  const hero = page.locator('#top');
  await hero.getByPlaceholder(t.home.urlPlaceholder).fill(`http://127.0.0.1:${site.port}/`);
  await hero.getByRole('button', { name: t.home.submit }).click();
  await page.waitForURL('**/try');

  const sinceSignIn = readMailLines().length;
  await resetRateLimitBuckets();
  await page.getByRole('link', { name: t.claim.saveAsProject }).click();
  await page.waitForURL('**/login**');
  await page.getByPlaceholder('you@example.com').fill(email);
  await page.getByRole('button', { name: t.login.sendLink }).click();
  await expect(page.getByText(t.login.checkEmailTitle)).toBeVisible();

  const signInMail = await waitForMail(email, '/api/auth/magic-link/verify', sinceSignIn);
  await resetRateLimitBuckets();
  await page.goto(extractUrl(signInMail.body));
  await page.waitForURL('**/try');

  await page.getByRole('button', { name: t.claim.saveAsProject }).click();
  await page.waitForURL(/\/projects\//);
  return page.url();
}

async function runRepackJourney(page: Page, locale: Locale): Promise<void> {
  const t = MESSAGES[locale];
  const email = `e2e-repack-journey-${locale}-${Date.now()}@example.com`;

  const site = await startSite();
  try {
    await signInAndClaimProject(page, locale, email, site);

    // --- start the build, drive it to 'building' with real, incremental step_timings ---
    const beforeDispatch = (await fakeRunnerDispatched(page)).length;
    await page.getByRole('button', { name: t.builds.start }).click();
    await expect(page.getByText(t.builds.statusQueued)).toBeVisible();

    const dispatched = await fakeRunnerDispatched(page);
    const myBuild = dispatched[beforeDispatch];
    if (!myBuild) throw new Error('FakeRunner never recorded a dispatch for this build');
    await driveFakeRepackBuildToDone(page, myBuild);

    // --- the progress checklist shows user-facing stage names, grouped and summed —
    // never the raw internal step names this test just sent through /progress ---
    // BuildsBlock polls every 5s (POLL_INTERVAL_MS) — a generous timeout here, not a
    // tighter default one, is what actually waits out at least one real poll tick
    // (same reasoning as journey.spec.ts's own 15s wait on the download link).
    // exact: true — "Building" (the status line) is otherwise an ambiguous substring
    // match against "Building your app" (the visible stage label) too.
    await expect(page.getByText(t.builds.statusBuilding, { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(t.builds.progress)).toBeVisible();
    await expect(page.getByText(t.builds.steps.preparing)).toBeVisible();
    await expect(page.getByText(t.builds.steps.registeringApp)).toBeVisible();
    // "downloadIcon" alone maps to the same visible "building" stage.
    await expect(page.getByText(t.builds.steps.building)).toBeVisible();
    await expect(page.getByText(t.builds.steps.signing)).toBeVisible();
    // Case-sensitive regex, not a plain string — Playwright's string getByText is
    // case-INsensitive by default, which would false-positive match e.g. "sign"
    // against the legitimate rendered label "Signing". Scoped to the builds block
    // itself, not the whole page, so it can't false-positive against unrelated chrome
    // (header "Sign in"/"Sign out", etc. either).
    const buildsBlock = page.getByTestId('builds-block');
    for (const { step } of FAKE_STEP_TIMINGS) {
      await expect(buildsBlock.getByText(new RegExp(step))).toHaveCount(0);
    }

    // --- finish the build: Install on iPhone / Download .ipa links appear ---
    await finishFakeRepackBuild(page, myBuild);
    await expect(page.getByText(t.builds.statusDone)).toBeVisible({ timeout: 15_000 });

    const installLink = page.getByRole('link', { name: t.builds.installOnIphone });
    await expect(installLink).toBeVisible();
    const installHref = await installLink.getAttribute('href');
    expect(installHref).toMatch(/^itms-services:\/\/\?action=download-manifest&url=/);
    const manifestUrl = decodeURIComponent(installHref!.replace('itms-services://?action=download-manifest&url=', ''));
    expect(manifestUrl).toMatch(new RegExp(`/builds/${myBuild.id}/manifest\\.plist$`));

    const downloadLink = page.getByRole('link', { name: t.builds.downloadIpa });
    await expect(downloadLink).toHaveAttribute('href', new RegExp(`/builds/${myBuild.id}/ipa$`));

    // --- the public install.ipa endpoint (docs/STATUS.md's "Public install endpoint")
    // responds for real, unauthenticated, exactly the way a device with no web session
    // would reach it. manifest.plist is deliberately NOT exercised here: it additionally
    // requires build.shortVersion, which only a real repack build (apps/worker's
    // processRepackJob, via direct DB access) ever sets — the FakeRunner's generic
    // /builds/:id/ipa callback (shared with the GitHub/appstore path, which has no
    // shortVersion concept at all) has no way to set it, so manifest.plist 404s
    // (IPA_NOT_READY) for a build driven this way. Verifying the manifest against a
    // genuinely complete repack build is exactly the real-device step docs/STATUS.md
    // already calls out as needing a real iPhone, not this sandbox.
    const installIpaUrl = manifestUrl.replace(/manifest\.plist$/, 'install.ipa');
    const installIpaRes = await page.request.get(installIpaUrl, { maxRedirects: 0 });
    expect(installIpaRes.status()).toBe(302);
  } finally {
    await new Promise((resolve) => site.server.close(resolve));
  }
}

test.describe('repack ("Test on iPhone") build flow: queued -> building (grouped step_timings) -> done -> public install endpoints', () => {
  test('en locale', async ({ page }) => {
    test.setTimeout(90_000);
    await runRepackJourney(page, 'en');
  });

  test('ru locale', async ({ page }) => {
    test.setTimeout(90_000);
    await runRepackJourney(page, 'ru');
  });
});
