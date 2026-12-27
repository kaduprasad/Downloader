export interface DownloadRecord {
  id: string;
  url: string;
  filename: string;
  localUri: string;
  fileSize: number;
  mediaType: 'video' | 'image' | 'carousel';
  thumbnailUri?: string;
  downloadedAt: number;
  instagramUsername?: string;
  caption?: string;
  source?: 'instagram' | 'youtube';
  author?: string;
}

export interface DownloadableMedia {
  url: string;
  thumbnailUrl?: string;
  type: 'video' | 'image';
  width?: number;
  height?: number;
  caption?: string;
  username?: string;
  source?: 'instagram' | 'youtube';
  sourceUrl?: string;
  author?: string;
}

export interface InstagramMedia extends DownloadableMedia {}

export interface YouTubeVideo {
  id: string;
  sourceUrl: string;
  title: string;
  author?: string;
  thumbnailUrl?: string;
  videoUrl: string;
  audioUrl?: string;
  quality: string;
  videoBytes?: number;
  audioBytes?: number;
}

export interface InstagramPostData {
  shortcode: string;
  mediaItems: InstagramMedia[];
  username: string;
  caption: string;
  isPrivate: boolean;
}

export interface AppSettings {
  downloadFolder: string | null;
  safDirectoryUri: string | null;
  autoDownload: boolean;
  preferredQuality: '4k' | '1080p' | '720p';
}

export interface DownloadProgress {
  id: string;
  progress: number;
  status: 'pending' | 'downloading' | 'completed' | 'failed';
  error?: string;
}
