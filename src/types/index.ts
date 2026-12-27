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
}

export interface DownloadableMedia {
  url: string;
  thumbnailUrl?: string;
  type: 'video' | 'image';
  width?: number;
  height?: number;
  caption?: string;
  username?: string;
  sourceUrl?: string;
}

export interface InstagramMedia extends DownloadableMedia {}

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
