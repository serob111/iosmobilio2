import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';
import { useProjectConfig } from '../src/config/ConfigContext';
import { TabBar } from '../src/components/TabBar';
import { WebViewScreen } from '../src/components/WebViewScreen';
import { ContactsScreen } from '../src/components/ContactsScreen';
import { useRegisterPushOnMount } from '../src/notifications/useRegisterPushOnMount';
import { ScannerScreen } from '../src/scanner/ScannerScreen';
import type { ScannedCodeAction } from '../src/scanner/resolveScannedCode';

const TRIAL_BANNER_KEY = 'mobilio.trial_banner_last_shown';

export default function MainScreen() {
  const config = useProjectConfig();
  const router = useRouter();
  const [activeIndex, setActiveIndex] = useState(0);
  const [showTrialBanner, setShowTrialBanner] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [pendingScanUrl, setPendingScanUrl] = useState<string | null>(null);
  const scanner = config.features.scanner.enabled ? config.features.scanner : null;

  useRegisterPushOnMount(config);

  function handleScanResolved(action: ScannedCodeAction) {
    setScannerOpen(false);
    if (action.type === 'safari') {
      void WebBrowser.openBrowserAsync(action.url);
      return;
    }
    if (action.type === 'in-app') {
      const urlTabIndex = config.tabs.findIndex((tab) => !tab.native);
      if (urlTabIndex >= 0) setActiveIndex(urlTabIndex);
      setPendingScanUrl(action.url);
    }
  }

  useEffect(() => {
    if (!config.trial) return;
    (async () => {
      const today = new Date().toISOString().slice(0, 10);
      const lastShown = await AsyncStorage.getItem(TRIAL_BANNER_KEY);
      if (lastShown !== today) {
        setShowTrialBanner(true);
        await AsyncStorage.setItem(TRIAL_BANNER_KEY, today);
      }
    })();
  }, [config.trial]);

  const activeTab = config.tabs[activeIndex] ?? config.tabs[0];

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      {showTrialBanner ? (
        <View style={[styles.banner, { backgroundColor: config.theme.primary }]}>
          <Text style={styles.bannerText}>
            Пробная версия Mobilio. Полная версия с пуш-уведомлениями и публикацией в App Store:
            mobilio.am
          </Text>
          <Pressable onPress={() => setShowTrialBanner(false)} accessibilityRole="button">
            <Text style={styles.bannerClose}>×</Text>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.content}>
        {activeTab.native === 'contacts' ? (
          <ContactsScreen contacts={config.nativeScreens?.contacts} primaryColor={config.theme.primary} />
        ) : (
          <WebViewScreen
            tab={activeTab}
            config={config}
            pendingUrl={pendingScanUrl}
            onPendingUrlConsumed={() => setPendingScanUrl(null)}
          />
        )}
        {scanner && scanner.placement === 'button' ? (
          <Pressable
            style={[styles.scannerFab, { backgroundColor: config.theme.primary }]}
            onPress={() => setScannerOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Сканер"
          >
            <Ionicons name="scan-outline" size={26} color="#FFFFFF" />
          </Pressable>
        ) : null}
      </View>

      <TabBar
        tabs={config.tabs}
        activeIndex={activeIndex}
        primaryColor={config.theme.primary}
        onChange={setActiveIndex}
        onSettingsPress={() => router.push('/settings')}
        onScannerPress={scanner && scanner.placement === 'tab' ? () => setScannerOpen(true) : undefined}
      />

      {scanner ? (
        <Modal visible={scannerOpen} animationType="slide" onRequestClose={() => setScannerOpen(false)}>
          <ScannerScreen config={config} onClose={() => setScannerOpen(false)} onResolved={handleScanResolved} />
        </Modal>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFFFFF' },
  content: { flex: 1 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  bannerText: { flex: 1, color: '#FFFFFF', fontSize: 12 },
  bannerClose: { color: '#FFFFFF', fontSize: 18, fontWeight: '700', paddingHorizontal: 4 },
  scannerFab: {
    position: 'absolute',
    right: 20,
    bottom: 20,
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 4,
  },
});
