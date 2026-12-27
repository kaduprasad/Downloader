import AsyncStorage from '@react-native-async-storage/async-storage';
import { DownloadRecord, AppSettings } from '../types';

const DOWNLOADS_KEY = '@instagrab_downloads';
const SETTINGS_KEY = '@instagrab_settings';
const COOKIES_KEY = '@instagrab_cookies';

const DEFAULT_SETTINGS: AppSettings = {
  downloadFolder: null,
  safDirectoryUri: null,
  autoDownload: true,
  preferredQuality: '1080p',
};

export async function getDownloads(): Promise<DownloadRecord[]> {
  const data = await AsyncStorage.getItem(DOWNLOADS_KEY);
  if (!data) return [];
  return JSON.parse(data) as DownloadRecord[];
}

export async function addDownload(record: DownloadRecord): Promise<void> {
  const downloads = await getDownloads();
  downloads.unshift(record);
  await AsyncStorage.setItem(DOWNLOADS_KEY, JSON.stringify(downloads));
}

export async function removeDownload(id: string): Promise<void> {
  const downloads = await getDownloads();
  const filtered = downloads.filter((d) => d.id !== id);
  await AsyncStorage.setItem(DOWNLOADS_KEY, JSON.stringify(filtered));
}

export async function getSettings(): Promise<AppSettings> {
  const data = await AsyncStorage.getItem(SETTINGS_KEY);
  if (!data) return DEFAULT_SETTINGS;
  return { ...DEFAULT_SETTINGS, ...JSON.parse(data) };
}

export async function saveSettings(settings: Partial<AppSettings>): Promise<void> {
  const current = await getSettings();
  const merged = { ...current, ...settings };
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(merged));
}

export async function getInstagramCookies(): Promise<string | null> {
  return AsyncStorage.getItem(COOKIES_KEY);
}

export async function saveInstagramCookies(cookies: string): Promise<void> {
  await AsyncStorage.setItem(COOKIES_KEY, cookies);
}

export async function clearInstagramCookies(): Promise<void> {
  await AsyncStorage.removeItem(COOKIES_KEY);
}
