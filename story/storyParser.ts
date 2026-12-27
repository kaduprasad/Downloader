import type { InstagramMedia } from '../types';

export type StoryTarget =
  | { kind: 'user'; username: string }
  | { kind: 'story'; username: string; storyId: string }
  | { kind: 'highlight'; highlightId: string };

export interface StoryMediaItem extends InstagramMedia {
  id: string;
  takenAt?: number;
  expiringAt?: number;
}

export interface StoryFeedResult {
  username: string;
  fullName?: string;
  title?: string;
  items: StoryMediaItem[];
}

const RESERVED_SEGMENTS = new Set([
  'p',
  'reel',
  'reels',
  'tv',
  'share',
  'stories',
  'explore',
  'accounts',
  'direct',
  'directory',
]);

const USERNAME_RE = /^[A-Za-z0-9._]{1,30}$/;

function largestRendition(list: any[]): any {
  const area = (r: any) => (r?.width || 0) * (r?.height || 0);
  return list.reduce((best, r) => (area(r) > area(best) ? r : best));
}

/**
 * Parses a story link, highlight link, profile link, or @username into a StoryTarget.
 */
export function parseStoryTarget(input: string): StoryTarget | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(
    /(?:https?:\/\/)?(?:(?:www|m)\.)?instagram\.com(\/[^\s"'<>]*)?/i
  );

  if (urlMatch) {
    const rawPath = (urlMatch[1] || '/').split(/[?#]/)[0];

    const highlightMatch = rawPath.match(/^\/stories\/highlights\/(\d+)/i);
    if (highlightMatch) {
      return { kind: 'highlight', highlightId: highlightMatch[1] };
    }

    const storyMatch = rawPath.match(/^\/stories\/([A-Za-z0-9._]+)(?:\/(\d+))?/i);
    if (storyMatch) {
      const username = storyMatch[1];
      if (username.toLowerCase() === 'highlights') return null;
      if (storyMatch[2]) {
        return { kind: 'story', username, storyId: storyMatch[2] };
      }
      return { kind: 'user', username };
    }

    const profileMatch = rawPath.match(/^\/([A-Za-z0-9._]+)\/?$/);
    if (profileMatch) {
      const username = profileMatch[1];
      if (!RESERVED_SEGMENTS.has(username.toLowerCase())) {
        return { kind: 'user', username };
      }
    }

    return null;
  }

  const handle = trimmed.startsWith('@') ? trimmed.slice(1) : trimmed;
  if (USERNAME_RE.test(handle) && !RESERVED_SEGMENTS.has(handle.toLowerCase())) {
    return { kind: 'user', username: handle };
  }

  return null;
}

export function mapApiItemToStoryMedia(
  item: any,
  fallbackUsername = ''
): StoryMediaItem | null {
  if (!item || typeof item !== 'object') return null;

  const username = item.user?.username || fallbackUsername;
  const rawId = String(item.pk || item.id || '').split('_')[0];
  const caption = item.caption?.text || '';
  const sourceUrl =
    username && rawId
      ? `https://www.instagram.com/stories/${username}/${rawId}/`
      : undefined;

  if (Array.isArray(item.video_versions) && item.video_versions.length > 0) {
    const best = largestRendition(item.video_versions);
    const thumb = item.image_versions2?.candidates?.length
      ? largestRendition(item.image_versions2.candidates)?.url
      : undefined;
    if (!best?.url) return null;
    return {
      id: rawId || String(Date.now()),
      url: best.url,
      type: 'video',
      width: best.width,
      height: best.height,
      thumbnailUrl: thumb,
      username,
      caption,
      sourceUrl,
      takenAt: typeof item.taken_at === 'number' ? item.taken_at : undefined,
      expiringAt: typeof item.expiring_at === 'number' ? item.expiring_at : undefined,
    };
  }

  if (Array.isArray(item.image_versions2?.candidates) && item.image_versions2.candidates.length > 0) {
    const best = largestRendition(item.image_versions2.candidates);
    if (!best?.url) return null;
    return {
      id: rawId || String(Date.now()),
      url: best.url,
      type: 'image',
      width: best.width,
      height: best.height,
      thumbnailUrl: best.url,
      username,
      caption,
      sourceUrl,
      takenAt: typeof item.taken_at === 'number' ? item.taken_at : undefined,
      expiringAt: typeof item.expiring_at === 'number' ? item.expiring_at : undefined,
    };
  }

  return null;
}

/**
 * Parses Instagram's /api/v1/feed/reels_media/ response into StoryMediaItem[].
 */
export function parseStoryFeedResponse(
  json: any,
  reelId: string
): StoryFeedResult {
  const reel =
    json?.reels?.[reelId] ||
    (Array.isArray(json?.reels_media)
      ? json.reels_media.find((r: any) => String(r?.id) === reelId) || json.reels_media[0]
      : null);

  const username: string = reel?.user?.username || '';
  const fullName: string | undefined = reel?.user?.full_name;
  const title: string | undefined = reel?.title;
  const rawItems: any[] = Array.isArray(reel?.items) ? reel.items : [];

  const items: StoryMediaItem[] = [];
  for (const rawItem of rawItems) {
    const mapped = mapApiItemToStoryMedia(rawItem, username);
    if (mapped) items.push(mapped);
  }

  return {
    username: username || (items[0]?.username ?? ''),
    fullName,
    title,
    items,
  };
}
