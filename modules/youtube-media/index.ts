import { NativeModule, requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

export interface YouTubeTransferProgress {
  uri: string;
  bytesWritten: number;
  totalBytes: number;
}

interface YouTubeMediaModule extends NativeModule<{
  onDownloadProgress: (progress: YouTubeTransferProgress) => void;
}> {
  evaluate(script: string): Promise<string>;
  download(url: string, uri: string, expectedBytes: number): Promise<void>;
  merge(videoUri: string, audioUri: string, outputUri: string): Promise<void>;
}

export function getYouTubeMediaModule(): YouTubeMediaModule {
  if (Platform.OS !== 'android') {
    throw new Error('YouTube downloads are currently available on Android only.');
  }
  const module = requireOptionalNativeModule<YouTubeMediaModule>('YouTubeMedia');
  if (!module) {
    throw new Error('YouTube downloads require a new SaveGrab Android build. They are not available in Expo Go or older APKs.');
  }
  return module;
}
