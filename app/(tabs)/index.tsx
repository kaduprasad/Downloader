import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ScrollView,
  ActivityIndicator,
  AppState,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  isValidInstagramUrl,
  cleanInstagramUrl,
  fetchInstagramPost,
  resolveInstagramUrl,
  extractInstagramShortcode,
} from '../../src/services/instagram';
import { downloadMedia } from '../../src/services/download';
import { getInstagramCookies, getSettings, getDownloads } from '../../src/services/storage';
import { InstagramMedia, DownloadRecord } from '../../src/types';

export default function HomeScreen() {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [statusText, setStatusText] = useState('');
  const [downloadCount, setDownloadCount] = useState(0);
  const router = useRouter();
  const lastAutoDownloadedUrl = useRef<string | null>(null);
  const appStateRef = useRef(AppState.currentState);
  const isDownloading = useRef(false);

  const checkDuplicate = useCallback(async (cleanedUrl: string): Promise<boolean> => {
    try {
      const downloads = await getDownloads();
      const shortcode = extractInstagramShortcode(cleanedUrl);
      if (!shortcode) return false;
      return downloads.some((d: DownloadRecord) => d.url.includes(shortcode) || d.filename.includes(shortcode));
    } catch {
      return false;
    }
  }, []);

  const handleDownload = useCallback(
    async (inputUrl: string) => {
      if (isDownloading.current) return;
      if (!isValidInstagramUrl(cleanInstagramUrl(inputUrl))) {
        Alert.alert('Invalid URL', 'Please enter a valid post, reel, share, or story URL.');
        return;
      }

      // Share links (instagram.com/share/...) must be resolved to the post URL first.
      let cleanedUrl: string;
      isDownloading.current = true;
      setLoading(true);
      setStatusText('Opening link...');
      try {
        cleanedUrl = await resolveInstagramUrl(inputUrl);
      } catch (error: any) {
        Alert.alert('Download Failed', error.message || 'Could not open this link.');
        return;
      } finally {
        isDownloading.current = false;
        setLoading(false);
        setStatusText('');
      }

      // Check if already downloaded
      const isDuplicate = await checkDuplicate(cleanedUrl);
      if (isDuplicate) {
        return new Promise<void>((resolve) => {
          Alert.alert(
            'Already Downloaded',
            'This video has already been downloaded. Do you want to download it again?',
            [
              { text: 'Cancel', style: 'cancel', onPress: () => resolve() },
              {
                text: 'Download Again',
                onPress: async () => {
                  await performDownload(cleanedUrl);
                  resolve();
                },
              },
            ]
          );
        });
      }

      await performDownload(cleanedUrl);
    },
    [checkDuplicate]
  );

  const performDownload = useCallback(
    async (cleanedUrl: string) => {
      isDownloading.current = true;
      setLoading(true);
      setProgress(null);
      setStatusText('Fetching media info...');
      setDownloadCount(0);

      try {
        const postData = await fetchInstagramPost(cleanedUrl);

        if (postData.isPrivate) {
          const cookies = await getInstagramCookies();
          if (!cookies) {
            Alert.alert(
              'Private Account',
              'This content is from a private account. Please log in first.',
              [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Login', onPress: () => router.push('/login') },
              ]
            );
            setLoading(false);
            setStatusText('');
            return;
          }
        }

        if (postData.mediaItems.length === 0) {
          throw new Error('No downloadable media found in this post.');
        }

        const total = postData.mediaItems.length;
        let completed = 0;

        for (const [index, media] of postData.mediaItems.entries()) {
          setStatusText(
            total > 1
              ? `Downloading ${index + 1} of ${total}...`
              : 'Downloading...'
          );
          setProgress(0);

          await downloadMedia(media, total > 1 ? index : undefined, (p) => {
            setProgress(p);
          });

          completed++;
          setDownloadCount(completed);
        }

        setStatusText(`Done! ${completed} file${completed > 1 ? 's' : ''} saved.`);
        setProgress(null);

        setTimeout(() => {
          setStatusText('');
          setUrl('');
        }, 3000);
      } catch (error: any) {
        Alert.alert('Download Failed', error.message || 'Something went wrong.');
        setStatusText('');
        setProgress(null);
      } finally {
        setLoading(false);
        isDownloading.current = false;
      }
    },
    [router]
  );

  // Auto-detect clipboard on app focus — paste link and optionally auto-download
  useEffect(() => {
    const checkClipboard = async () => {
      if (isDownloading.current) return;

      try {
        const text = await Clipboard.getStringAsync();
        if (text && isValidInstagramUrl(cleanInstagramUrl(text))) {
          const trimmed = text.trim();
          // Skip if we already handled this exact URL
          if (lastAutoDownloadedUrl.current === trimmed) return;
          lastAutoDownloadedUrl.current = trimmed;

          // Always paste the link into the input field
          setUrl(trimmed);

          // Auto-download only if enabled in settings
          const settings = await getSettings();
          if (settings.autoDownload) {
            handleDownload(trimmed);
          }
        }
      } catch {
        // clipboard access denied
      }
    };

    const subscription = AppState.addEventListener('change', (nextState) => {
      // Only trigger on genuine background→active transition
      if (
        appStateRef.current.match(/inactive|background/) &&
        nextState === 'active'
      ) {
        checkClipboard();
      }
      appStateRef.current = nextState;
    });

    // Also check on initial mount
    checkClipboard();

    return () => subscription.remove();
  }, [handleDownload]);

  const handlePaste = async () => {
    try {
      const text = await Clipboard.getStringAsync();
      if (text) {
        setUrl(text.trim());
      }
    } catch {
      Alert.alert('Error', 'Could not access clipboard.');
    }
  };

  const handleGo = () => {
    if (!url.trim()) {
      Alert.alert('Empty URL', 'Please paste a link first.');
      return;
    }
    handleDownload(url.trim());
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      {/* Header */}
      <View style={styles.header}>
        <Ionicons name="download" size={48} color="#6C63FF" />
        <Text style={styles.title}>SaveGrab</Text>
        <Text style={styles.subtitle}>
          Download Reels, Posts & Stories in HD
        </Text>
      </View>

      {/* URL Input */}
      <View style={styles.inputContainer}>
        <TextInput
          style={styles.input}
          placeholder="Paste video link here..."
          placeholderTextColor="#666"
          value={url}
          onChangeText={setUrl}
          autoCapitalize="none"
          autoCorrect={false}
          editable={!loading}
          selectTextOnFocus
        />
        {url.length > 0 && !loading && (
          <TouchableOpacity
            style={styles.clearButton}
            onPress={() => setUrl('')}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="close-circle" size={20} color="#666" />
          </TouchableOpacity>
        )}
      </View>

      {/* Action Buttons */}
      <View style={styles.buttonRow}>
        <TouchableOpacity
          style={[styles.button, styles.pasteButton]}
          onPress={handlePaste}
          disabled={loading}
        >
          <Ionicons name="clipboard" size={20} color="#fff" />
          <Text style={styles.buttonText}>Paste</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.button, styles.goButton, loading && styles.buttonDisabled]}
          onPress={handleGo}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <Ionicons name="download" size={20} color="#fff" />
          )}
          <Text style={styles.buttonText}>{loading ? 'Downloading...' : 'Download'}</Text>
        </TouchableOpacity>
      </View>

      {/* Progress */}
      {loading && (
        <View style={styles.progressContainer}>
          {progress !== null && (
            <View style={styles.progressBarOuter}>
              <View
                style={[
                  styles.progressBarInner,
                  { width: `${Math.round(progress * 100)}%` },
                ]}
              />
            </View>
          )}
          <Text style={styles.progressText}>
            {statusText || 'Processing...'}
          </Text>
          {progress !== null && (
            <Text style={styles.progressPercent}>
              {Math.round(progress * 100)}%
            </Text>
          )}
        </View>
      )}

      {/* Status */}
      {!loading && statusText !== '' && (
        <View style={styles.statusContainer}>
          <Ionicons name="checkmark-circle" size={24} color="#4CAF50" />
          <Text style={styles.statusText}>{statusText}</Text>
        </View>
      )}

      {/* Info Cards */}
      <View style={styles.infoSection}>
        <View style={styles.infoCard}>
          <Ionicons name="videocam" size={28} color="#6C63FF" />
          <Text style={styles.infoTitle}>Reels & Videos</Text>
          <Text style={styles.infoDesc}>Download in highest quality up to 4K</Text>
        </View>
        <View style={styles.infoCard}>
          <Ionicons name="images" size={28} color="#5B8DEF" />
          <Text style={styles.infoTitle}>Posts & Carousels</Text>
          <Text style={styles.infoDesc}>Save all images from carousel posts</Text>
        </View>
        <View style={styles.infoCard}>
          <Ionicons name="time" size={28} color="#FF6B6B" />
          <Text style={styles.infoTitle}>Stories</Text>
          <Text style={styles.infoDesc}>Download stories before they expire</Text>
        </View>
      </View>

      {/* Tips */}
      <View style={styles.tipSection}>
        <Text style={styles.tipHeader}>How to use</Text>
        <View style={styles.tipRow}>
          <Text style={styles.tipNumber}>1</Text>
          <Text style={styles.tipText}>Copy the video link from the app</Text>
        </View>
        <View style={styles.tipRow}>
          <Text style={styles.tipNumber}>2</Text>
          <Text style={styles.tipText}>Come back here — it auto-detects!</Text>
        </View>
        <View style={styles.tipRow}>
          <Text style={styles.tipNumber}>3</Text>
          <Text style={styles.tipText}>Or paste manually and tap Download</Text>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  content: {
    padding: 20,
    paddingTop: 10,
  },
  header: {
    alignItems: 'center',
    marginBottom: 30,
    marginTop: 10,
  },
  title: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#fff',
    marginTop: 8,
  },
  subtitle: {
    fontSize: 14,
    color: '#888',
    marginTop: 4,
  },
  inputContainer: {
    marginBottom: 16,
    position: 'relative',
    justifyContent: 'center',
  },
  input: {
    backgroundColor: '#1a1a1a',
    borderRadius: 12,
    padding: 16,
    paddingRight: 44,
    fontSize: 15,
    color: '#fff',
    borderWidth: 1,
    borderColor: '#333',
  },
  clearButton: {
    position: 'absolute',
    right: 14,
    padding: 4,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 20,
  },
  button: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 14,
    borderRadius: 12,
    gap: 8,
  },
  pasteButton: {
    backgroundColor: '#333',
  },
  goButton: {
    backgroundColor: '#6C63FF',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  progressContainer: {
    backgroundColor: '#1a1a1a',
    borderRadius: 12,
    padding: 16,
    marginBottom: 20,
    alignItems: 'center',
  },
  progressBarOuter: {
    width: '100%',
    height: 6,
    backgroundColor: '#333',
    borderRadius: 3,
    marginBottom: 10,
    overflow: 'hidden',
  },
  progressBarInner: {
    height: '100%',
    backgroundColor: '#6C63FF',
    borderRadius: 3,
  },
  progressText: {
    color: '#ccc',
    fontSize: 14,
  },
  progressPercent: {
    color: '#6C63FF',
    fontSize: 18,
    fontWeight: 'bold',
    marginTop: 4,
  },
  statusContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#1a2e1a',
    borderRadius: 12,
    padding: 14,
    marginBottom: 20,
  },
  statusText: {
    color: '#4CAF50',
    fontSize: 15,
    fontWeight: '600',
  },
  infoSection: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 24,
  },
  infoCard: {
    flex: 1,
    backgroundColor: '#1a1a1a',
    borderRadius: 12,
    padding: 14,
    alignItems: 'center',
  },
  infoTitle: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 6,
    textAlign: 'center',
  },
  infoDesc: {
    color: '#666',
    fontSize: 10,
    textAlign: 'center',
    marginTop: 2,
  },
  tipSection: {
    backgroundColor: '#1a1a1a',
    borderRadius: 12,
    padding: 16,
    marginBottom: 40,
  },
  tipHeader: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 12,
  },
  tipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
    gap: 12,
  },
  tipNumber: {
    backgroundColor: '#6C63FF',
    color: '#fff',
    width: 24,
    height: 24,
    borderRadius: 12,
    textAlign: 'center',
    lineHeight: 24,
    fontSize: 13,
    fontWeight: 'bold',
  },
  tipText: {
    color: '#aaa',
    fontSize: 14,
    flex: 1,
  },
});
