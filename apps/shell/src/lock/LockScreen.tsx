import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { ProjectConfig } from '@mobilio/config';
import { resolveLocale, t } from '../i18n';

type Props = {
  config: ProjectConfig;
  onUnlock: () => void;
};

export function LockScreen({ config, onUnlock }: Props) {
  const strings = t('lock');
  const usageText = config.features.faceIdLock.usageText[resolveLocale()];

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.content}>
        <Ionicons name="lock-closed-outline" size={56} color={config.theme.primary} />
        <Text style={styles.title}>{config.name}</Text>
        <Text style={styles.text}>{usageText}</Text>
        <Pressable
          style={[styles.button, { backgroundColor: config.theme.primary }]}
          onPress={onUnlock}
          accessibilityRole="button"
        >
          <Text style={styles.buttonText}>{strings.unlock}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFFFFF' },
  content: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  title: { fontSize: 20, fontWeight: '700', textAlign: 'center', color: '#111827' },
  text: { fontSize: 15, textAlign: 'center', color: '#6B7280' },
  button: { marginTop: 16, paddingHorizontal: 28, paddingVertical: 12, borderRadius: 10 },
  buttonText: { color: '#FFFFFF', fontWeight: '600', fontSize: 15 },
});
