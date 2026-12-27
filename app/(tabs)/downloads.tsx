import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  Alert,
  Image,
  Share,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy';
import { DownloadRecord } from '../../src/types';
import { getDownloads, removeDownload } from '../../src/services/storage';
import { formatFileSize, formatDate } from '../../src/services/download';

export default function DownloadsScreen() {
  const [downloads, setDownloads] = useState<DownloadRecord[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const loadDownloads = useCallback(async () => {
    const data = await getDownloads();
    // Already sorted by date (newest first from addDownload)
    setDownloads(data);
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadDownloads();
    }, [loadDownloads])
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadDownloads();
    setRefreshing(false);
  };

  const handleDelete = (item: DownloadRecord) => {
    Alert.alert(
      'Delete Download',
      `Remove "${item.filename}" from history?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await FileSystem.deleteAsync(item.localUri, { idempotent: true });
            } catch {
              // file may already be deleted
            }
            await removeDownload(item.id);
            await loadDownloads();
          },
        },
      ]
    );
  };

  const handleShare = async (item: DownloadRecord) => {
    try {
      await Share.share({
        url: item.localUri,
        message: item.caption || (item.source === 'youtube'
          ? `Downloaded from YouTube${item.author ? ` - ${item.author}` : ''}`
          : `Downloaded from @${item.instagramUsername}`),
      });
    } catch {
      // share cancelled
    }
  };

  const renderItem = ({ item }: { item: DownloadRecord }) => (
    <View style={styles.card}>
      <View style={styles.cardLeft}>
        {item.thumbnailUri ? (
          <Image source={{ uri: item.thumbnailUri }} style={styles.thumbnail} />
        ) : (
          <View style={[styles.thumbnail, styles.thumbnailPlaceholder]}>
            <Ionicons
              name={item.mediaType === 'video' ? 'videocam' : 'image'}
              size={24}
              color="#666"
            />
          </View>
        )}
        {item.mediaType === 'video' && (
          <View style={styles.videoBadge}>
            <Ionicons name="play" size={12} color="#fff" />
          </View>
        )}
      </View>

      <View style={styles.cardCenter}>
        <Text style={styles.filename} numberOfLines={1}>
          {item.filename}
        </Text>
        {item.instagramUsername ? (
          <Text style={styles.username} numberOfLines={1}>
            @{item.instagramUsername}
          </Text>
        ) : null}
        {item.source === 'youtube' && (
          <Text style={styles.username} numberOfLines={1}>
            YouTube{item.author ? ` - ${item.author}` : ''}
          </Text>
        )}
        <View style={styles.metaRow}>
          <Text style={styles.metaText}>{formatFileSize(item.fileSize)}</Text>
          <Text style={styles.metaDot}>•</Text>
          <Text style={styles.metaText}>{formatDate(item.downloadedAt)}</Text>
          <Text style={styles.metaDot}>•</Text>
          <Text style={[styles.metaText, styles.typeBadge]}>
            {item.mediaType.toUpperCase()}
          </Text>
        </View>
      </View>

      <View style={styles.cardActions}>
        <TouchableOpacity onPress={() => handleShare(item)} style={styles.actionBtn}>
          <Ionicons name="share-outline" size={20} color="#888" />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => handleDelete(item)} style={styles.actionBtn}>
          <Ionicons name="trash-outline" size={20} color="#E53935" />
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <View style={styles.container}>
      {downloads.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Ionicons name="download-outline" size={64} color="#333" />
          <Text style={styles.emptyTitle}>No Downloads Yet</Text>
          <Text style={styles.emptySubtitle}>
            Downloaded videos and images will appear here
          </Text>
        </View>
      ) : (
        <>
          <View style={styles.headerRow}>
            <Text style={styles.headerText}>
              {downloads.length} download{downloads.length !== 1 ? 's' : ''}
            </Text>
          </View>
          <FlatList
            data={downloads}
            keyExtractor={(item) => item.id}
            renderItem={renderItem}
            refreshing={refreshing}
            onRefresh={handleRefresh}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
          />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 20,
  },
  headerRow: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  headerText: {
    color: '#888',
    fontSize: 13,
  },
  card: {
    flexDirection: 'row',
    backgroundColor: '#1a1a1a',
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    alignItems: 'center',
  },
  cardLeft: {
    position: 'relative',
  },
  thumbnail: {
    width: 56,
    height: 56,
    borderRadius: 8,
    backgroundColor: '#222',
  },
  thumbnailPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoBadge: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    backgroundColor: 'rgba(0,0,0,0.7)',
    borderRadius: 10,
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardCenter: {
    flex: 1,
    marginLeft: 12,
  },
  filename: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  username: {
    color: '#6C63FF',
    fontSize: 12,
    marginTop: 2,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    gap: 4,
  },
  metaText: {
    color: '#666',
    fontSize: 11,
  },
  metaDot: {
    color: '#444',
    fontSize: 11,
  },
  typeBadge: {
    color: '#888',
    fontWeight: '600',
  },
  cardActions: {
    flexDirection: 'row',
    gap: 4,
  },
  actionBtn: {
    padding: 8,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 80,
  },
  emptyTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
    marginTop: 16,
  },
  emptySubtitle: {
    color: '#666',
    fontSize: 14,
    marginTop: 6,
  },
});
