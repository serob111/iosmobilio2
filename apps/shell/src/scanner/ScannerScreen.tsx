import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import type { ProjectConfig } from '@mobilio/config';
import { resolveLocale, t } from '../i18n';
import { resolveScannedCode, type ScannedCodeAction } from './resolveScannedCode';

type Props = {
  config: ProjectConfig;
  onClose: () => void;
  onResolved: (action: ScannedCodeAction) => void;
};

export function ScannerScreen({ config, onClose, onResolved }: Props) {
  const [permission, requestPermission] = useCameraPermissions();
  // Guards against expo-camera firing onBarcodeScanned repeatedly for the same code
  // while the modal closes — the hand-off to onResolved/onClose only ever happens once.
  const [scanned, setScanned] = useState(false);
  const strings = t('scanner');
  const usageText = config.features.scanner.usageText[resolveLocale()];

  function handleBarcodeScanned(result: BarcodeScanningResult) {
    if (scanned) return;
    setScanned(true);
    onResolved(resolveScannedCode(result.data, config));
  }

  return (
    <View style={styles.container}>
      {permission?.granted ? (
        <CameraView
          style={styles.camera}
          barcodeScannerSettings={{ barcodeTypes: ['qr', 'ean13', 'ean8', 'code128', 'code39', 'upc_a', 'upc_e'] }}
          onBarcodeScanned={handleBarcodeScanned}
        />
      ) : (
        <View style={styles.permissionContainer}>
          <Text style={styles.permissionText}>{usageText}</Text>
          <Pressable
            style={[styles.permissionButton, { backgroundColor: config.theme.primary }]}
            onPress={() => void requestPermission()}
            accessibilityRole="button"
          >
            <Text style={styles.permissionButtonText}>{strings.grantAccess}</Text>
          </Pressable>
        </View>
      )}
      <Pressable style={styles.closeButton} onPress={onClose} accessibilityRole="button" accessibilityLabel={strings.close}>
        <Ionicons name="close" size={28} color="#FFFFFF" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000000' },
  camera: { flex: 1 },
  permissionContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 },
  permissionText: { color: '#FFFFFF', fontSize: 15, textAlign: 'center' },
  permissionButton: { paddingHorizontal: 24, paddingVertical: 12, borderRadius: 10 },
  permissionButtonText: { color: '#FFFFFF', fontWeight: '600', fontSize: 15 },
  closeButton: {
    position: 'absolute',
    top: 48,
    right: 20,
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderRadius: 20,
    padding: 6,
  },
});
