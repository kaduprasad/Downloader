import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { downloadYouTubeVideo } from '../../src/services/download';
import { extractYouTubeId, fetchYouTubeVideo } from '../../src/services/youtube';
import { getDownloads } from '../../src/services/storage';

export default function YouTubeScreen() {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [status, setStatus] = useState('');
  const busy = useRef(false);

  const handlePaste = async () => {
    try {
      setUrl((await Clipboard.getStringAsync()).trim());
    } catch {
      Alert.alert('Error', 'Could not access clipboard.');
    }
  };

  const handleDownload = async () => {
    if (busy.current) return;
    const id = extractYouTubeId(url);
    if (!id) {
      Alert.alert('Invalid URL', 'Please paste a valid YouTube video or Shorts link.');
      return;
    }
    busy.current = true;
    setLoading(true);
    setProgress(null);
    setStatus('Checking download history...');
    try {
      const sourceUrl = `https://www.youtube.com/watch?v=${id}`;
      const downloads = await getDownloads();
      if (downloads.some((record) => record.source === 'youtube' && record.url === sourceUrl)) {
        const repeat = await new Promise<boolean>((resolve) => {
          Alert.alert('Already Downloaded', 'Download this YouTube video again?', [
            { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
            { text: 'Download Again', onPress: () => resolve(true) },
          ], { cancelable: false });
        });
        if (!repeat) {
          setStatus('');
          return;
        }
      }
      setStatus('Finding the highest-quality video and audio...');
      const video = await fetchYouTubeVideo(sourceUrl);
      await downloadYouTubeVideo(video, (value, message) => {
        setProgress(value);
        setStatus(message);
      });
      setProgress(null);
      setStatus(`Done! ${video.quality} video saved with audio.`);
      setUrl('');
    } catch (error) {
      Alert.alert('Download Failed', error instanceof Error ? error.message : 'Could not download this YouTube video.');
      setStatus('');
      setProgress(null);
    } finally {
      busy.current = false;
      setLoading(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.header}>
        <Ionicons name="logo-youtube" size={48} color="#FF4444" />
        <Text style={styles.title}>YouTube Downloader</Text>
        <Text style={styles.subtitle}>Highest available quality, with audio</Text>
      </View>
      <View style={styles.inputContainer}>
        <TextInput
          style={styles.input}
          placeholder="Paste YouTube video link here..."
          placeholderTextColor="#666"
          accessibilityLabel="YouTube video URL"
          value={url}
          onChangeText={setUrl}
          autoCapitalize="none"
          autoCorrect={false}
          editable={!loading}
          selectTextOnFocus
        />
        {!!url && !loading && (
          <TouchableOpacity onPress={() => setUrl('')} accessibilityLabel="Clear YouTube URL">
            <Ionicons name="close-circle" size={20} color="#666" />
          </TouchableOpacity>
        )}
      </View>
      <View style={styles.buttonRow}>
        <TouchableOpacity style={[styles.button, styles.pasteButton]} onPress={handlePaste} disabled={loading}>
          <Ionicons name="clipboard" size={20} color="#fff" />
          <Text style={styles.buttonText}>Paste</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.button, styles.downloadButton, loading && styles.disabled]}
          onPress={handleDownload}
          disabled={loading}
        >
          {loading ? <ActivityIndicator color="#fff" size="small" /> : <Ionicons name="download" size={20} color="#fff" />}
          <Text style={styles.buttonText}>{loading ? 'Downloading...' : 'Download'}</Text>
        </TouchableOpacity>
      </View>
      {!!status && (
        <View style={styles.statusContainer} accessibilityLiveRegion="polite">
          {progress !== null && (
            <>
              <View style={styles.progressOuter}>
                <View style={[styles.progressInner, { width: `${Math.round(progress * 100)}%` }]} />
              </View>
              <Text style={styles.status}>{Math.round(progress * 100)}%</Text>
            </>
          )}
          <Text style={[styles.status, !loading && styles.success]}>{status}</Text>
        </View>
      )}
      <View style={styles.infoCard}>
        <Text style={styles.infoTitle}>How to use</Text>
        <Text style={styles.infoText}>Copy a YouTube video or Shorts link, paste it above, and tap Download.</Text>
        <Text style={styles.infoText}>The best available video and audio are combined on your phone. Files use your existing save location and appear in Downloads.</Text>
        <Text style={styles.infoText}>Large, high-resolution videos need additional storage while combining audio and video. Keep the app open until saving finishes.</Text>
        <Text style={styles.infoText}>Requires a SaveGrab Android build with YouTube support, not Expo Go. Download only videos you own or have permission to download.</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  content: { padding: 20, paddingTop: 10 },
  header: { alignItems: 'center', marginTop: 10, marginBottom: 30 },
  title: { color: '#fff', fontSize: 26, fontWeight: 'bold', marginTop: 12 },
  subtitle: { color: '#888', fontSize: 14, marginTop: 8 },
  inputContainer: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#111', borderWidth: 1, borderColor: '#333', borderRadius: 12, paddingHorizontal: 16, marginBottom: 16 },
  input: { flex: 1, color: '#fff', fontSize: 15, paddingVertical: 16 },
  buttonRow: { flexDirection: 'row', gap: 12 },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 16, borderRadius: 12 },
  pasteButton: { flex: 1, backgroundColor: '#222' },
  downloadButton: { flex: 2, backgroundColor: '#6C63FF' },
  disabled: { opacity: 0.5 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  statusContainer: { marginTop: 24 },
  status: { color: '#aaa', textAlign: 'center', marginTop: 8 },
  success: { color: '#4CAF50' },
  progressOuter: { height: 6, backgroundColor: '#222', borderRadius: 3, overflow: 'hidden' },
  progressInner: { height: 6, backgroundColor: '#6C63FF' },
  infoCard: { marginTop: 30, padding: 20, borderRadius: 12, backgroundColor: '#111' },
  infoTitle: { color: '#fff', fontSize: 18, fontWeight: '600', marginBottom: 4 },
  infoText: { color: '#888', fontSize: 14, lineHeight: 21, marginTop: 12 },
});
