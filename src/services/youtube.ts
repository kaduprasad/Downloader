import type { YouTubeVideo } from '../types';

export function extractYouTubeId(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
  let id: string | null = null;
  if (url.hostname === 'youtu.be') {
    id = url.pathname.match(/^\/([^/]+)\/?$/)?.[1] ?? null;
  } else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(url.hostname)) {
    id = url.pathname === '/watch'
      ? url.searchParams.get('v')
      : url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)\/?$/)?.[1] ?? null;
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

interface StreamFormat {
  has_video: boolean;
  has_audio: boolean;
  width?: number;
  height?: number;
  fps?: number;
  bitrate: number;
  is_type_otf?: boolean;
  drm_families?: string[];
  drm_track_type?: string;
  audio_track?: { audio_is_default: boolean };
  is_original?: boolean;
  is_dubbed?: boolean;
  is_descriptive?: boolean;
  is_secondary?: boolean;
  is_auto_dubbed?: boolean;
}

export function selectHighestQualityStreams<T extends StreamFormat>(formats: readonly T[]): {
  video: T;
  audio?: T;
} {
  const downloadable = formats.filter((format) =>
    !format.is_type_otf && !format.drm_families?.length && !format.drm_track_type
  );
  const video = downloadable.filter((format) => format.has_video).sort((a, b) =>
    (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0) ||
    (b.fps ?? 0) - (a.fps ?? 0) ||
    b.bitrate - a.bitrate
  )[0];
  if (!video) throw new Error('No downloadable video stream was found.');
  if (video.has_audio) return { video };

  const audioFormats = downloadable.filter((format) => format.has_audio && !format.has_video);
  const original = audioFormats.filter((format) =>
    format.is_original && !format.is_dubbed && !format.is_descriptive &&
    !format.is_secondary && !format.is_auto_dubbed
  );
  const defaultAudio = audioFormats.filter((format) => format.audio_track?.audio_is_default);
  const audio = (original.length ? original : defaultAudio.length ? defaultAudio : audioFormats)
    .sort((a, b) => b.bitrate - a.bitrate)[0];
  if (!audio) throw new Error('No downloadable audio stream was found. A silent video will not be saved.');
  return { video, audio };
}

export async function fetchYouTubeVideo(input: string): Promise<YouTubeVideo> {
  const id = extractYouTubeId(input);
  if (!id) throw new Error('Please enter a valid YouTube video or Shorts link.');
  const { getYouTubeMediaModule } = await import('../../modules/youtube-media');
  const native = getYouTubeMediaModule();
  const [{ Innertube, Platform }, Crypto] = await Promise.all([
    import('youtubei.js/react-native'),
    import('expo-crypto'),
  ]);
  Platform.shim.uuidv4 = Crypto.randomUUID;
  Platform.shim.eval = async (script) => {
    const result: unknown = JSON.parse(await native.evaluate(script.output));
    if (typeof result !== 'object' || result === null || Array.isArray(result)) {
      throw new Error('YouTube returned an invalid URL resolution result.');
    }
    return result;
  };
  const youtube = await Innertube.create({ enable_session_cache: false });
  const info = await youtube.getBasicInfo(id, { client: 'ANDROID_VR' });
  if (info.playability_status?.status !== 'OK') {
    throw new Error(info.playability_status?.reason || 'This YouTube video is unavailable or requires authentication.');
  }
  if (info.basic_info.is_live || info.basic_info.is_upcoming || info.basic_info.is_post_live_dvr) {
    throw new Error('Live and upcoming streams are not supported. Please use a published video.');
  }
  const { video, audio } = selectHighestQualityStreams([
    ...(info.streaming_data?.formats ?? []),
    ...(info.streaming_data?.adaptive_formats ?? []),
  ]);
  const [videoUrl, audioUrl] = await Promise.all([
    video.decipher(youtube.session.player),
    audio?.decipher(youtube.session.player),
  ]);
  for (const streamUrl of [videoUrl, audioUrl].filter((url) => url !== undefined)) {
    if (!streamUrl || new URL(streamUrl).protocol !== 'https:') {
      throw new Error('YouTube did not provide a valid downloadable stream URL.');
    }
  }
  const thumbnail = [...(info.basic_info.thumbnail ?? [])]
    .sort((a, b) => b.width * b.height - a.width * a.height)[0];
  return {
    id,
    sourceUrl: `https://www.youtube.com/watch?v=${id}`,
    title: info.basic_info.title || 'YouTube video',
    author: info.basic_info.author,
    thumbnailUrl: thumbnail?.url,
    videoUrl,
    audioUrl,
    quality: video.quality_label || `${video.height ?? '?'}p`,
    videoBytes: video.content_length,
    audioBytes: audio?.content_length,
  };
}
