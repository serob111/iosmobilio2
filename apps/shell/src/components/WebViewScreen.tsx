import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Platform, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { File, Paths } from 'expo-file-system';
import * as WebBrowser from 'expo-web-browser';
import { useNetworkState } from 'expo-network';
import type { ProjectConfig } from '@mobilio/config';
import { OfflineScreen } from './OfflineScreen';
import { BRIDGE_INJECTED_JS, handleBridgeMessage } from '../bridge/nativeBridge';
import { buildWebApiGuardJs } from '../bridge/webApiGuards';
import { handleSocialSignInNavigation, shouldInterceptForSocialSignIn, type SocialSignInDeps } from '../auth/socialSignIn';
import { apiBaseUrl, isWeb } from '../lib/env';
import { pushLog } from '../lib/debugLog';
import { t } from '../i18n';

type Tab = ProjectConfig['tabs'][number];

type Props = {
  tab: Tab;
  config: ProjectConfig;
  /** A one-shot URL to load into this WebView instead of the tab's own target — e.g. a scanned code resolved to an in-app URL (see app/main.tsx). */
  pendingUrl?: string | null;
  onPendingUrlConsumed?: () => void;
};

function isAllowedHost(hostname: string, allowedDomains: string[]): boolean {
  return allowedDomains.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`));
}

function resolveUrlTarget(config: ProjectConfig, tab: Tab): string | null {
  if (config.source.type !== 'url' || !tab.path) return null;
  try {
    return new URL(tab.path, config.source.url).toString();
  } catch {
    return null;
  }
}

/**
 * `preferUniversalLinks: true` is what makes expo-web-browser's `openAuthSessionAsync`
 * use `ASWebAuthenticationSession.Callback.https` on iOS 17.4+ instead of a
 * custom-URL-scheme callback — see node_modules/expo-web-browser/ios/WebAuthSession.swift.
 * No bespoke native module needed; expo-web-browser is already a shell dependency.
 */
function buildSocialSignInDeps(onCallbackUrl: (url: string) => void): SocialSignInDeps {
  return {
    authenticateWithHttpsCallback: async (authUrl, callbackUrl, preferEphemeralSession) => {
      const result = await WebBrowser.openAuthSessionAsync(authUrl, callbackUrl, {
        preferUniversalLinks: true,
        preferEphemeralSession,
      });
      return result.type === 'success' ? result.url : null;
    },
    openInSafari: async (url) => {
      await WebBrowser.openBrowserAsync(url);
    },
    loadUrlInWebView: onCallbackUrl,
    showUnsupportedMessage: () => {
      const strings = t('socialSignIn');
      Alert.alert(strings.unsupportedTitle, strings.unsupportedMessage);
    },
    platformOS: Platform.OS,
    platformVersion: Platform.Version,
  };
}

export function WebViewScreen({ tab, config, pendingUrl, onPendingUrlConsumed }: Props) {
  const webviewRef = useRef<WebView>(null);
  const network = useNetworkState();
  const [retryKey, setRetryKey] = useState(0);
  const [loadError, setLoadError] = useState(false);
  // undefined = still checking the bundle, null = not found, string = resolved file:// uri
  const [htmlUri, setHtmlUri] = useState<string | null | undefined>(undefined);
  // An externally-resolved URL to load into this WebView instead of the tab's own
  // target — set either by a completed socialSignIn round-trip (the client's site
  // finishing sign-in in its own session) or by a scanned code resolving to an in-app
  // URL (see `pendingUrl` below). Reset on tab change (React's "adjusting state when a
  // prop changes" pattern, not an effect) so switching tabs doesn't carry a stale
  // value over.
  const [overrideUri, setOverrideUri] = useState<string | null>(null);
  const [lastTab, setLastTab] = useState(tab);
  if (tab !== lastTab) {
    setLastTab(tab);
    setOverrideUri(null);
  }
  // Same "adjust state during render" pattern as the tab-change reset above, just
  // crossing into the parent's state (MainScreen owns pendingUrl, clearing it once
  // consumed so it stays a one-shot hand-off, not a value WebViewScreen keeps reapplying).
  const [lastPendingUrl, setLastPendingUrl] = useState(pendingUrl);
  if (pendingUrl && pendingUrl !== lastPendingUrl) {
    setLastPendingUrl(pendingUrl);
    setOverrideUri(pendingUrl);
    onPendingUrlConsumed?.();
  }

  const urlTarget = useMemo(() => resolveUrlTarget(config, tab), [config, tab]);
  const injectedJs = useMemo(
    () => BRIDGE_INJECTED_JS + buildWebApiGuardJs(config.features),
    [config.features],
  );

  useEffect(() => {
    if (isWeb || config.source.type !== 'html') return undefined;
    const entry = config.source.entry;
    let cancelled = false;
    (async () => {
      const file = new File(Paths.bundle, 'mobilio', 'www', entry);
      if (!cancelled) setHtmlUri(file.exists ? file.uri : null);
    })();
    return () => {
      cancelled = true;
    };
  }, [config.source, retryKey]);

  const offline = config.features.offline && network.isInternetReachable === false;

  if (offline) {
    return <OfflineScreen primaryColor={config.theme.primary} onRetry={() => setRetryKey((k) => k + 1)} />;
  }

  if (loadError) {
    return (
      <OfflineScreen
        primaryColor={config.theme.primary}
        onRetry={() => {
          setLoadError(false);
          setRetryKey((k) => k + 1);
        }}
      />
    );
  }

  if (config.source.type === 'html' && isWeb) {
    return (
      <OfflineScreen
        primaryColor={config.theme.primary}
        title="Предпросмотр HTML пока недоступен"
        subtitle="Появится вместе с веб-приложением Mobilio"
        onRetry={() => setRetryKey((k) => k + 1)}
      />
    );
  }

  if (config.source.type === 'html' && htmlUri === null) {
    return (
      <OfflineScreen
        primaryColor={config.theme.primary}
        title="Содержимое не найдено"
        subtitle="HTML-режим будет доступен после сборки шаблона приложения"
        onRetry={() => setRetryKey((k) => k + 1)}
      />
    );
  }

  if (config.source.type === 'html' && htmlUri === undefined) {
    return <View style={styles.flex} />;
  }

  if (config.source.type === 'url' && !urlTarget) {
    return (
      <OfflineScreen
        primaryColor={config.theme.primary}
        title="Не удалось открыть страницу"
        subtitle="Проверьте настройки вкладки"
        onRetry={() => setRetryKey((k) => k + 1)}
      />
    );
  }

  if (isWeb && urlTarget) {
    const proxied = `${apiBaseUrl}/api/proxy?url=${encodeURIComponent(urlTarget)}`;
    return (
      <View style={styles.flex} key={retryKey}>
        {React.createElement('iframe', {
          src: proxied,
          title: config.name,
          style: { flex: 1, border: 'none', width: '100%', height: '100%' },
        })}
      </View>
    );
  }

  const source = overrideUri
    ? { uri: overrideUri }
    : config.source.type === 'html' && htmlUri
      ? { uri: htmlUri, baseUrl: htmlUri.replace(/[^/]+$/, '') }
      : { uri: urlTarget ?? '' };

  return (
    <WebView
      key={retryKey}
      ref={webviewRef}
      source={source}
      allowingReadAccessToURL={config.source.type === 'html' ? Paths.bundle.uri : undefined}
      pullToRefreshEnabled={config.features.pullToRefresh}
      injectedJavaScriptBeforeContentLoaded={injectedJs}
      onMessage={(event) => {
        void handleBridgeMessage(event.nativeEvent.data, webviewRef);
      }}
      onShouldStartLoadWithRequest={(request) => {
        if (config.source.type !== 'url') return true;
        if (shouldInterceptForSocialSignIn(request.url, config)) {
          void handleSocialSignInNavigation(request.url, config, buildSocialSignInDeps(setOverrideUri));
          return false;
        }
        try {
          const hostname = new URL(request.url).hostname;
          if (isAllowedHost(hostname, config.allowedDomains)) return true;
          pushLog('info', 'webview', `Opening external host in browser: ${hostname}`);
          void WebBrowser.openBrowserAsync(request.url);
          return false;
        } catch {
          return true;
        }
      }}
      onError={() => setLoadError(true)}
      onHttpError={() => setLoadError(true)}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
});
