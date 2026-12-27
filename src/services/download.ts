import * as FileSystem from 'expo-file-system/legacy';
import { StorageAccessFramework } from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library';
import { Platform } from 'react-native';
import { DownloadableMedia, DownloadRecord, YouTubeVideo } from '../types';
import { addDownload, getSettings } from './storage';
import { getYouTubeMediaModule, YouTubeTransferProgress } from '../../modules/youtube-media';

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function getExtension(media: DownloadableMedia): string {
  return media.type === 'video' ? 'mp4' : 'jpg';
}

function generateFilename(media: DownloadableMedia, index?: number): string {
  const timestamp = Date.now();
  const ext = getExtension(media);
  const prefix = media.source === 'youtube' ? 'youtube_' : media.username ? `${media.username}_` : '';
  const suffix = index !== undefined ? `_${index + 1}` : '';
  return `${prefix}${timestamp}${suffix}.${ext}`;
}

async function ensurePermissions(): Promise<void> {
  const { status } = await MediaLibrary.requestPermissionsAsync();
  if (status !== 'granted') {
    throw new Error('Media library permission is required to save downloads. Please grant permission in Settings.');
  }
}

export async function downloadMedia(
  media: DownloadableMedia,
  index?: number,
  onProgress?: (progress: number) => void
): Promise<DownloadRecord> {
  await ensurePermissions();

  const filename = generateFilename(media, index);
  const localUri = `${FileSystem.cacheDirectory}${filename}`;

  const downloadResumable = FileSystem.createDownloadResumable(
    media.url,
    localUri,
    {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
      },
    },
    (downloadProgress) => {
      const progress =
        downloadProgress.totalBytesWritten /
        downloadProgress.totalBytesExpectedToWrite;
      onProgress?.(progress);
    }
  );

  const result = await downloadResumable.downloadAsync();
  if (!result || !result.uri) {
    throw new Error('Download failed. Please try again.');
  }
  if (result.status < 200 || result.status >= 300) {
    await removeCacheFile(localUri);
    throw new Error(`Download failed (HTTP ${result.status}). Please try again.`);
  }

  try {
    return await saveDownloadedMedia(result.uri, media, filename);
  } finally {
    await removeCacheFile(result.uri);
  }
}

async function removeCacheFile(uri: string): Promise<void> {
  try {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch (error) {
    console.warn('Could not remove download cache file.', error);
  }
}

async function saveDownloadedMedia(
  localUri: string,
  media: DownloadableMedia,
  filename: string
): Promise<DownloadRecord> {
  const settings = await getSettings();
  const fileInfo = await FileSystem.getInfoAsync(localUri);
  if (!fileInfo.exists || fileInfo.isDirectory || fileInfo.size === 0) {
    throw new Error('The downloaded media file is missing or empty.');
  }
  const fileSize = fileInfo.size;
  let savedUri: string;

  if (settings.safDirectoryUri && Platform.OS === 'android') {
    try {
      const destination = await StorageAccessFramework.createFileAsync(
        settings.safDirectoryUri,
        filename,
        media.type === 'video' ? 'video/mp4' : 'image/jpeg'
      );
      await StorageAccessFramework.copyAsync({
        from: localUri,
        to: destination,
      });
      savedUri = destination;
    } catch (error) {
      console.warn('Could not save to the selected folder; saving to the media library.', error);
      const asset = await MediaLibrary.createAssetAsync(localUri);
      savedUri = asset.uri;
    }
  } else {
    const asset = await MediaLibrary.createAssetAsync(localUri);
    savedUri = asset.uri;
  }

  const record: DownloadRecord = {
    id: generateId(),
    url: media.sourceUrl ?? media.url,
    filename,
    localUri: savedUri,
    fileSize,
    mediaType: media.type,
    thumbnailUri: media.thumbnailUrl,
    downloadedAt: Date.now(),
    instagramUsername: media.username,
    caption: media.caption,
    source: media.source ?? 'instagram',
    author: media.author,
  };

  await addDownload(record);
  return record;
}

export async function downloadYouTubeVideo(
  video: YouTubeVideo,
  onProgress: (progress: number | null, status: string) => void
): Promise<DownloadRecord> {
  const native = getYouTubeMediaModule();
  await ensurePermissions();
  if (!FileSystem.cacheDirectory) throw new Error('Download cache is unavailable.');

  const media: DownloadableMedia = {
    type: 'video',
    url: video.videoUrl,
    sourceUrl: video.sourceUrl,
    source: 'youtube',
    caption: video.title,
    author: video.author,
    thumbnailUrl: video.thumbnailUrl,
  };
  const filename = generateFilename(media);
  const prefix = `${FileSystem.cacheDirectory}${generateId()}`;
  const videoUri = video.audioUrl ? `${prefix}_video` : `${FileSystem.cacheDirectory}${filename}`;
  const audioUri = `${prefix}_audio`;
  const outputUri = `${FileSystem.cacheDirectory}${filename}`;
  if (!video.videoBytes || (video.audioUrl && !video.audioBytes)) {
    throw new Error('YouTube did not provide complete stream sizes. This video cannot be downloaded reliably.');
  }
  const expectedTotal = video.videoBytes + (video.audioBytes ?? 0);
  let downloadedBytes = 0;

  const downloadStream = async (url: string, uri: string, status: string, expectedBytes?: number) => {
    if (!expectedBytes) throw new Error('YouTube did not provide a valid stream size.');
    onProgress(downloadedBytes / expectedTotal, status);
    const subscription = native.addListener('onDownloadProgress', (progress: YouTubeTransferProgress) => {
      if (progress.uri === uri) {
        onProgress(Math.min(1, (downloadedBytes + progress.bytesWritten) / expectedTotal), status);
      }
    });
    try {
      await native.download(url, uri, expectedBytes);
    } finally {
      subscription.remove();
    }
    downloadedBytes += expectedBytes;
  };

  try {
    await downloadStream(video.videoUrl, videoUri, `Downloading ${video.quality} video...`, video.videoBytes);
    if (video.audioUrl) {
      await downloadStream(video.audioUrl, audioUri, 'Downloading audio...', video.audioBytes);
      onProgress(null, 'Combining video and audio without quality loss...');
      await native.merge(videoUri, audioUri, outputUri);
    }
    onProgress(null, 'Saving video...');
    return await saveDownloadedMedia(outputUri, media, filename);
  } finally {
    await Promise.all([...new Set([videoUri, audioUri, outputUri])].map(removeCacheFile));
  }
}

export function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

export function formatDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;

  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  });
}
