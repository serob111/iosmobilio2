import type { ProjectConfig } from '@mobilio/config';

/**
 * WKWebView already implements `<input type="file">` (camera + photo library) and
 * `navigator.geolocation` natively, without any shell code, as long as the signed
 * .app's Info.plist carries the matching usage-description key — which
 * packages/repacker's permissions.ts only writes for a project's *enabled* features.
 * A disabled feature means that key is absent from this build, so if either web API
 * fired anyway, iOS would abort the process instead of silently failing (a missing
 * usage-description string is a hard crash, not a denied permission) — so a disabled
 * feature must never be allowed to even attempt the native prompt.
 *
 * Injected (via injectedJavaScriptBeforeContentLoaded, before any page script runs)
 * only for the features this project's config has turned off; an enabled feature gets
 * no guard at all; WKWebView's own implementation is used as-is.
 */
export function buildWebApiGuardJs(features: Pick<ProjectConfig['features'], 'cameraUploads' | 'location'>): string {
  const parts: string[] = [];

  if (!features.cameraUploads.enabled) {
    parts.push(`
  document.addEventListener('click', function (event) {
    var target = event.target;
    if (target && target.tagName === 'INPUT' && target.getAttribute('type') === 'file') {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);
  document.addEventListener('focus', function (event) {
    var target = event.target;
    if (target && target.tagName === 'INPUT' && target.getAttribute('type') === 'file') {
      target.blur();
    }
  }, true);`);
  }

  if (!features.location.enabled) {
    parts.push(`
  if (window.navigator && window.navigator.geolocation) {
    var deniedError = { code: 1, message: 'User denied Geolocation', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 };
    window.navigator.geolocation.getCurrentPosition = function (_success, error) {
      if (error) setTimeout(function () { error(deniedError); }, 0);
    };
    window.navigator.geolocation.watchPosition = function (_success, error) {
      if (error) setTimeout(function () { error(deniedError); }, 0);
      return 0;
    };
    window.navigator.geolocation.clearWatch = function () {};
  }`);
  }

  if (parts.length === 0) return '';

  return `
(function () {${parts.join('')}
  true;
})();
`;
}
