import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  ScrollView,
  Image,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  fetchStories,
  StoryLoginRequiredError,
  type StoryFetchResult,
  type StoryMediaItem,
} from '../../src/story';
import { downloadMedia } from '../../src/services/download';
import { getInstagramCookies } from '../../src/services/storage';

function formatTimeAgo(unixSeconds?: number): string {
  if (!unixSeconds) return '';
  const diffSec = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export default function StoriesScreen() {
  const [input, setInput] = useState('');
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadingAll, setDownloadingAll] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [downloadedIds, setDownloadedIds] = useState<Record<string, boolean>>({});
  const [result, setResult] = useState<StoryFetchResult | null>(null);
  const router = useRouter();

  useFocusEffect(
    useCallback(() => {
      getInstagramCookies().then((cookies) => setIsLoggedIn(!!cookies));
    }, [])
  );

  const handlePaste = async () => {
    try {
      const text = await Clipboard.getStringAsync();
      if (text) {
        setInput(text.trim());
      }
    } catch {
      Alert.alert('Error', 'Could not access clipboard.');
    }
  };

  const handleFetch = async () => {
    const trimmed = input.trim();
    if (!trimmed) {
      Alert.alert('Empty Input', 'Enter an @username, story link, or highlight link.');
      return;
    }

    setLoading(true);
    setResult(null);
    setDownloadedIds({});

    try {
      const data = await fetchStories(trimmed);
      setResult(data);
    } catch (error: any) {
      if (error instanceof StoryLoginRequiredError) {
        Alert.alert('Login Required', error.message, [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Log In', onPress: () => router.push('/login') },
        ]);
      } else {
        Alert.alert('Could Not Load Stories', error.message || 'Something went wrong.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadOne = async (item: StoryMediaItem, index: number) => {
    if (downloadingId || downloadingAll) return;

    setDownloadingId(item.id);
    setProgress(0);
    try {
      await downloadMedia(item, index, (p) => setProgress(p));
      setDownloadedIds((prev) => ({ ...prev, [item.id]: true }));
    } catch (error: any) {
      Alert.alert('Download Failed', error.message || 'Failed to download story.');
    } finally {
      setDownloadingId(null);
      setProgress(null);
    }
  };

  const handleDownloadAll = async () => {
    if (!result || result.items.length === 0 || downloadingAll || downloadingId) return;

    setDownloadingAll(true);
    let savedCount = 0;

    try {
      for (const [index, item] of result.items.entries()) {
        if (downloadedIds[item.id]) {
          savedCount++;
          continue;
        }
        setDownloadingId(item.id);
        setProgress(0);
        await downloadMedia(item, index, (p) => setProgress(p));
        setDownloadedIds((prev) => ({ ...prev, [item.id]: true }));
        savedCount++;
      }
      Alert.alert('Complete', `Saved ${savedCount} stor${savedCount === 1 ? 'y' : 'ies'}.`);
    } catch (error: any) {
      Alert.alert(
        'Download Stopped',
        error.message || `Saved ${savedCount} of ${result.items.length} stories.`
      );
    } finally {
      setDownloadingId(null);
      setDownloadingAll(false);
      setProgress(null);
    }
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      {/* Header */}
      <View style={styles.header}>
        <Ionicons name="albums" size={44} color="#6C63FF" />
        <Text style={styles.title}>Story Downloader</Text>
        <Text style={styles.subtitle}>
          Save active stories & highlights by @username or link
        </Text>
      </View>

      {/* Login Status Banner */}
      {!isLoggedIn ? (
        <TouchableOpacity
          style={styles.loginBanner}
          onPress={() => router.push('/login')}
        >
          <Ionicons name="lock-closed" size={20} color="#FF9800" />
          <View style={styles.loginBannerTextWrap}>
            <Text style={styles.loginBannerTitle}>Instagram Login Required</Text>
            <Text style={styles.loginBannerDesc}>
              Tap to log in so stories and highlights can be fetched
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color="#888" />
        </TouchableOpacity>
      ) : (
        <View style={styles.loggedInPill}>
          <Ionicons name="checkmark-circle" size={16} color="#4CAF50" />
          <Text style={styles.loggedInText}>Instagram session active</Text>
        </View>
      )}

      {/* Input */}
      <View style={styles.inputContainer}>
        <TextInput
          style={styles.input}
          placeholder="@username, story link, or highlight link..."
          placeholderTextColor="#666"
          value={input}
          onChangeText={setInput}
          autoCapitalize="none"
          autoCorrect={false}
          editable={!loading && !downloadingAll}
          selectTextOnFocus
          onSubmitEditing={handleFetch}
          returnKeyType="search"
        />
        {input.length > 0 && !loading && (
          <TouchableOpacity
            style={styles.clearButton}
            onPress={() => setInput('')}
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
          disabled={loading || downloadingAll}
        >
          <Ionicons name="clipboard" size={20} color="#fff" />
          <Text style={styles.buttonText}>Paste</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.button,
            styles.fetchButton,
            (loading || downloadingAll) && styles.buttonDisabled,
          ]}
          onPress={handleFetch}
          disabled={loading || downloadingAll}
        >
          {loading ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <Ionicons name="search" size={20} color="#fff" />
          )}
          <Text style={styles.buttonText}>
            {loading ? 'Loading...' : 'Fetch Stories'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Results */}
      {result && (
        <View style={styles.resultsSection}>
          <View style={styles.resultsHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.resultsTitle}>
                {result.title || `@${result.username}`}
              </Text>
              <Text style={styles.resultsSubtitle}>
                {result.items.length} stor{result.items.length === 1 ? 'y' : 'ies'} found
                {result.username && result.title ? ` • @${result.username}` : ''}
              </Text>
            </View>
            {result.items.length > 1 && (
              <TouchableOpacity
                style={[
                  styles.downloadAllButton,
                  (downloadingAll || !!downloadingId) && styles.buttonDisabled,
                ]}
                onPress={handleDownloadAll}
                disabled={downloadingAll || !!downloadingId}
              >
                {downloadingAll ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Ionicons name="download" size={16} color="#fff" />
                )}
                <Text style={styles.downloadAllText}>
                  {downloadingAll ? 'Saving...' : 'Save All'}
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {result.items.map((item, index) => {
            const isDownloading = downloadingId === item.id;
            const isDone = !!downloadedIds[item.id];
            const isFocused = result.focusedStoryId === item.id;

            return (
              <View
                key={`${item.id}-${index}`}
                style={[styles.storyCard, isFocused && styles.storyCardFocused]}
              >
                <View style={styles.thumbWrap}>
                  {item.thumbnailUrl ? (
                    <Image
                      source={{ uri: item.thumbnailUrl }}
                      style={styles.thumbnail}
                    />
                  ) : (
                    <View style={[styles.thumbnail, styles.thumbPlaceholder]}>
                      <Ionicons
                        name={item.type === 'video' ? 'videocam' : 'image'}
                        size={24}
                        color="#666"
                      />
                    </View>
                  )}
                  <View style={styles.typeBadge}>
                    <Ionicons
                      name={item.type === 'video' ? 'videocam' : 'image'}
                      size={11}
                      color="#fff"
                    />
                  </View>
                </View>

                <View style={styles.storyMeta}>
                  <View style={styles.storyTitleRow}>
                    <Text style={styles.storyIndex}>Story {index + 1}</Text>
                    {isFocused && (
                      <View style={styles.linkedBadge}>
                        <Text style={styles.linkedBadgeText}>Linked</Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.storySub}>
                    {item.type === 'video' ? 'Video' : 'Photo'}
                    {item.takenAt ? ` • ${formatTimeAgo(item.takenAt)}` : ''}
                  </Text>
                  {isDownloading && progress !== null && (
                    <View style={styles.miniProgressOuter}>
                      <View
                        style={[
                          styles.miniProgressInner,
                          { width: `${Math.round(progress * 100)}%` },
                        ]}
                      />
                    </View>
                  )}
                </View>

                <TouchableOpacity
                  style={[
                    styles.itemDownloadBtn,
                    isDone && styles.itemDownloadBtnDone,
                    (isDownloading || downloadingAll) && styles.buttonDisabled,
                  ]}
                  onPress={() => handleDownloadOne(item, index)}
                  disabled={!!downloadingId || downloadingAll}
                >
                  {isDownloading ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <Ionicons
                      name={isDone ? 'checkmark' : 'download-outline'}
                      size={20}
                      color="#fff"
                    />
                  )}
                </TouchableOpacity>
              </View>
            );
          })}
        </View>
      )}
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
    paddingBottom: 40,
  },
  header: {
    alignItems: 'center',
    marginTop: 12,
    marginBottom: 20,
  },
  title: {
    fontSize: 26,
    fontWeight: 'bold',
    color: '#fff',
    marginTop: 10,
  },
  subtitle: {
    fontSize: 13,
    color: '#888',
    marginTop: 4,
    textAlign: 'center',
  },
  loginBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1a1a1a',
    borderWidth: 1,
    borderColor: '#3a2b10',
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
    gap: 12,
  },
  loginBannerTextWrap: {
    flex: 1,
  },
  loginBannerTitle: {
    color: '#FF9800',
    fontSize: 14,
    fontWeight: '600',
  },
  loginBannerDesc: {
    color: '#999',
    fontSize: 12,
    marginTop: 2,
  },
  loggedInPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    backgroundColor: '#111',
    borderWidth: 1,
    borderColor: '#222',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginBottom: 16,
    gap: 6,
  },
  loggedInText: {
    color: '#4CAF50',
    fontSize: 12,
    fontWeight: '600',
  },
  inputContainer: {
    position: 'relative',
    marginBottom: 14,
  },
  input: {
    backgroundColor: '#1a1a1a',
    borderWidth: 1,
    borderColor: '#333',
    borderRadius: 12,
    padding: 16,
    paddingRight: 44,
    color: '#fff',
    fontSize: 15,
  },
  clearButton: {
    position: 'absolute',
    right: 14,
    top: '50%',
    marginTop: -10,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 24,
  },
  button: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 15,
    borderRadius: 12,
    gap: 8,
  },
  pasteButton: {
    backgroundColor: '#2a2a2a',
    flex: 0.4,
  },
  fetchButton: {
    backgroundColor: '#6C63FF',
    flex: 0.6,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
  resultsSection: {
    gap: 10,
  },
  resultsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
    gap: 12,
  },
  resultsTitle: {
    color: '#fff',
    fontSize: 17,
    fontWeight: '700',
  },
  resultsSubtitle: {
    color: '#888',
    fontSize: 13,
    marginTop: 2,
  },
  downloadAllButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#6C63FF',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    gap: 6,
  },
  downloadAllText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '600',
  },
  storyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1a1a1a',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#262626',
    padding: 10,
    gap: 12,
  },
  storyCardFocused: {
    borderColor: '#6C63FF',
  },
  thumbWrap: {
    position: 'relative',
  },
  thumbnail: {
    width: 56,
    height: 80,
    borderRadius: 8,
    backgroundColor: '#111',
  },
  thumbPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  typeBadge: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    backgroundColor: 'rgba(0,0,0,0.7)',
    borderRadius: 4,
    padding: 3,
  },
  storyMeta: {
    flex: 1,
    gap: 4,
  },
  storyTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  storyIndex: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
  linkedBadge: {
    backgroundColor: 'rgba(108, 99, 255, 0.25)',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  linkedBadgeText: {
    color: '#9c96ff',
    fontSize: 11,
    fontWeight: '600',
  },
  storySub: {
    color: '#888',
    fontSize: 12,
  },
  miniProgressOuter: {
    height: 4,
    backgroundColor: '#333',
    borderRadius: 2,
    overflow: 'hidden',
    marginTop: 4,
  },
  miniProgressInner: {
    height: '100%',
    backgroundColor: '#6C63FF',
  },
  itemDownloadBtn: {
    width: 42,
    height: 42,
    borderRadius: 10,
    backgroundColor: '#6C63FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemDownloadBtnDone: {
    backgroundColor: '#4CAF50',
  },
});
