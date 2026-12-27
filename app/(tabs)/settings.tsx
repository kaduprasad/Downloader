import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  Switch,
  Platform,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { StorageAccessFramework } from 'expo-file-system/legacy';
import {
  getSettings,
  saveSettings,
  getInstagramCookies,
  clearInstagramCookies,
} from '../../src/services/storage';
import { AppSettings } from '../../src/types';

export default function SettingsScreen() {
  const [settings, setSettings] = useState<AppSettings>({
    downloadFolder: null,
    safDirectoryUri: null,
    autoDownload: true,
    preferredQuality: '1080p',
  });
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const router = useRouter();

  useFocusEffect(
    useCallback(() => {
      loadSettings();
    }, [])
  );

  const loadSettings = async () => {
    const s = await getSettings();
    setSettings(s);
    const cookies = await getInstagramCookies();
    setIsLoggedIn(!!cookies);
  };

  const handleToggleAutoDownload = async (value: boolean) => {
    setSettings((prev) => ({ ...prev, autoDownload: value }));
    await saveSettings({ autoDownload: value });
  };

  const handleQualityChange = async () => {
    const options: Array<'4k' | '1080p' | '720p'> = ['4k', '1080p', '720p'];
    const currentIndex = options.indexOf(settings.preferredQuality);
    const nextIndex = (currentIndex + 1) % options.length;
    const next = options[nextIndex];
    setSettings((prev) => ({ ...prev, preferredQuality: next }));
    await saveSettings({ preferredQuality: next });
  };

  const handlePickFolder = async () => {
    if (Platform.OS !== 'android') {
      Alert.alert('Info', 'Custom download folder is only available on Android. Files are saved to your photo library on iOS.');
      return;
    }

    try {
      const permissions =
        await StorageAccessFramework.requestDirectoryPermissionsAsync();
      if (permissions.granted) {
        setSettings((prev) => ({
          ...prev,
          safDirectoryUri: permissions.directoryUri,
          downloadFolder: permissions.directoryUri,
        }));
        await saveSettings({
          safDirectoryUri: permissions.directoryUri,
          downloadFolder: permissions.directoryUri,
        });
        Alert.alert('Success', 'Download folder has been set.');
      }
    } catch (error) {
      Alert.alert('Error', 'Failed to set download folder.');
    }
  };

  const handleResetFolder = async () => {
    setSettings((prev) => ({
      ...prev,
      safDirectoryUri: null,
      downloadFolder: null,
    }));
    await saveSettings({ safDirectoryUri: null, downloadFolder: null });
    Alert.alert('Reset', 'Downloads will be saved to the default media library.');
  };

  const handleLogin = () => {
    router.push('/login');
  };

  const handleLogout = () => {
    Alert.alert('Logout', 'Remove login session?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Logout',
        style: 'destructive',
        onPress: async () => {
          await clearInstagramCookies();
          setIsLoggedIn(false);
        },
      },
    ]);
  };

  const qualityLabel: Record<string, string> = {
    '4k': '4K (2160p)',
    '1080p': 'Full HD (1080p)',
    '720p': 'HD (720p)',
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Account */}
      <Text style={styles.sectionTitle}>Account</Text>
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.rowLeft}>
            <Ionicons name="person-circle" size={22} color="#6C63FF" />
            <View style={styles.rowTextGroup}>
              <Text style={styles.rowTitle}>
                {isLoggedIn ? 'Logged In' : 'Not Logged In'}
              </Text>
              <Text style={styles.rowSubtitle}>
                {isLoggedIn
                  ? 'You can download from private accounts'
                  : 'Login to download private content'}
              </Text>
            </View>
          </View>
          <TouchableOpacity
            style={[styles.smallBtn, isLoggedIn ? styles.logoutBtn : styles.loginBtn]}
            onPress={isLoggedIn ? handleLogout : handleLogin}
          >
            <Text style={styles.smallBtnText}>
              {isLoggedIn ? 'Logout' : 'Login'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Download Settings */}
      <Text style={styles.sectionTitle}>Download Settings</Text>
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.rowLeft}>
            <Ionicons name="flash" size={22} color="#FFC107" />
            <View style={styles.rowTextGroup}>
              <Text style={styles.rowTitle}>Auto Download</Text>
              <Text style={styles.rowSubtitle}>
                Start downloading when a valid link is detected in clipboard
              </Text>
            </View>
          </View>
          <Switch
            value={settings.autoDownload}
            onValueChange={handleToggleAutoDownload}
            trackColor={{ false: '#333', true: '#6C63FF' }}
            thumbColor="#fff"
          />
        </View>

        <View style={styles.divider} />

        <TouchableOpacity style={styles.row} onPress={handleQualityChange}>
          <View style={styles.rowLeft}>
            <Ionicons name="diamond" size={22} color="#2196F3" />
            <View style={styles.rowTextGroup}>
              <Text style={styles.rowTitle}>Preferred Quality</Text>
              <Text style={styles.rowSubtitle}>
                Always picks the best available quality
              </Text>
            </View>
          </View>
          <View style={styles.qualityBadge}>
            <Text style={styles.qualityText}>
              {qualityLabel[settings.preferredQuality]}
            </Text>
          </View>
        </TouchableOpacity>
      </View>

      {/* Storage */}
      <Text style={styles.sectionTitle}>Storage</Text>
      <View style={styles.card}>
        <TouchableOpacity style={styles.row} onPress={handlePickFolder}>
          <View style={styles.rowLeft}>
            <Ionicons name="folder" size={22} color="#4CAF50" />
            <View style={styles.rowTextGroup}>
              <Text style={styles.rowTitle}>Download Folder</Text>
              <Text style={styles.rowSubtitle} numberOfLines={1}>
                {settings.downloadFolder
                  ? 'Custom folder selected'
                  : Platform.OS === 'android'
                  ? 'Tap to choose folder (Phone/SD Card)'
                  : 'Saved to Photo Library'}
              </Text>
            </View>
          </View>
          <Ionicons name="chevron-forward" size={20} color="#444" />
        </TouchableOpacity>

        {settings.downloadFolder && (
          <>
            <View style={styles.divider} />
            <TouchableOpacity style={styles.row} onPress={handleResetFolder}>
              <View style={styles.rowLeft}>
                <Ionicons name="refresh" size={22} color="#FF9800" />
                <View style={styles.rowTextGroup}>
                  <Text style={styles.rowTitle}>Reset to Default</Text>
                  <Text style={styles.rowSubtitle}>
                    Use default media library location
                  </Text>
                </View>
              </View>
            </TouchableOpacity>
          </>
        )}
      </View>

      {/* About */}
      <Text style={styles.sectionTitle}>About</Text>
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.rowLeft}>
            <Ionicons name="information-circle" size={22} color="#888" />
            <View style={styles.rowTextGroup}>
              <Text style={styles.rowTitle}>SaveGrab v1.0.0</Text>
              <Text style={styles.rowSubtitle}>
                Download social media content in the highest quality
              </Text>
            </View>
          </View>
        </View>
      </View>

      {/* Legal Disclaimer */}
      <Text style={styles.sectionTitle}>Legal</Text>
      <View style={styles.card}>
        <View style={styles.disclaimerBox}>
          <Ionicons name="shield-checkmark" size={20} color="#666" style={{ marginBottom: 8 }} />
          <Text style={styles.disclaimerTitle}>Disclaimer & Terms of Use</Text>
          <Text style={styles.disclaimerBody}>
            This app is an independent project and is not affiliated with, endorsed by, or associated with Instagram or Meta Platforms, Inc. in any way.
          </Text>
          <Text style={styles.disclaimerBody}>
            All content downloaded through this app remains the intellectual property of its original creators. Users are solely responsible for ensuring they have the necessary rights or permissions before downloading, saving, or redistributing any content.
          </Text>
          <Text style={styles.disclaimerBody}>
            This app is intended strictly for personal, non-commercial use — such as saving your own posts or content you have explicit permission to download. Unauthorized downloading, reproduction, or distribution of copyrighted material may violate applicable laws and platform terms of service.
          </Text>
          <Text style={styles.disclaimerBody}>
            By using this app, you agree that the developer assumes no liability for any misuse, copyright infringement, or violation of third-party terms of service arising from your use of this app.
          </Text>
          <Text style={styles.disclaimerBody}>
            If you are a content creator and believe your rights are being infringed, please contact us and we will take appropriate action.
          </Text>
        </View>
      </View>

      <Text style={styles.footerNote}>
        © {new Date().getFullYear()} SaveGrab. All rights reserved.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  sectionTitle: {
    color: '#888',
    fontSize: 13,
    fontWeight: '600',
    textTransform: 'uppercase',
    marginTop: 20,
    marginBottom: 8,
    marginLeft: 4,
  },
  card: {
    backgroundColor: '#1a1a1a',
    borderRadius: 12,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 12,
  },
  rowTextGroup: {
    flex: 1,
  },
  rowTitle: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '500',
  },
  rowSubtitle: {
    color: '#666',
    fontSize: 12,
    marginTop: 2,
  },
  divider: {
    height: 1,
    backgroundColor: '#222',
    marginHorizontal: 14,
  },
  smallBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
  },
  loginBtn: {
    backgroundColor: '#6C63FF',
  },
  logoutBtn: {
    backgroundColor: '#333',
  },
  smallBtnText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '600',
  },
  qualityBadge: {
    backgroundColor: '#222',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  qualityText: {
    color: '#2196F3',
    fontSize: 12,
    fontWeight: '600',
  },
  disclaimer: {
    color: '#444',
    fontSize: 11,
    textAlign: 'center',
    marginTop: 24,
    lineHeight: 16,
    paddingHorizontal: 20,
  },
  disclaimerBox: {
    padding: 16,
    alignItems: 'center',
  },
  disclaimerTitle: {
    color: '#ccc',
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 10,
  },
  disclaimerBody: {
    color: '#777',
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
    marginBottom: 8,
  },
  footerNote: {
    color: '#333',
    fontSize: 11,
    textAlign: 'center',
    marginTop: 20,
    marginBottom: 40,
  },
});
