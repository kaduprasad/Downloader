import { getInstagramCookies } from '../services/storage';
import {
  mapApiItemToStoryMedia,
  parseStoryFeedResponse,
  parseStoryTarget,
  type StoryMediaItem,
  type StoryTarget,
} from './storyParser';

const INSTAGRAM_BASE = 'https://www.instagram.com';
const BROWSER_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const REQUEST_TIMEOUT_MS = 20000;

export class StoryLoginRequiredError extends Error {
  constructor(
    message = 'Please log in to Instagram to download stories.'
  ) {
    super(message);
    this.name = 'StoryLoginRequiredError';
  }
}

export interface StoryFetchResult {
  username: string;
  fullName?: string;
  title?: string;
  targetKind: StoryTarget['kind'];
  focusedStoryId?: string;
  items: StoryMediaItem[];
}

function extractCsrfToken(cookies: string): string | null {
  const match = cookies.match(/csrftoken=([^;]+)/);
  return match ? match[1] : null;
}

async function fetchWithCookies(url: string, cookies: string): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = {
      'User-Agent': BROWSER_UA,
      Accept: '*/*',
      'Accept-Language': 'en-US,en;q=0.9',
      'X-IG-App-ID': '936619743392459',
      'X-ASBD-ID': '359341',
      'X-IG-WWW-Claim': '0',
      'X-Requested-With': 'XMLHttpRequest',
      Referer: `${INSTAGRAM_BASE}/`,
      Origin: INSTAGRAM_BASE,
      Cookie: cookies,
    };
    const csrfToken = extractCsrfToken(cookies);
    if (csrfToken) {
      headers['X-CSRFToken'] = csrfToken;
    }
    return await fetch(url, {
      headers,
      redirect: 'follow',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function assertAuthResponse(resp: Response): void {
  if (resp.status === 429) {
    throw new Error(
      'Instagram is rate-limiting requests right now. Please wait a minute and try again.'
    );
  }
  if (
    resp.status === 401 ||
    resp.status === 403 ||
    resp.url.includes('/accounts/login')
  ) {
    throw new StoryLoginRequiredError(
      'Your Instagram session expired or is not logged in. Please log in again.'
    );
  }
}

async function resolveUserId(username: string, cookies: string): Promise<string> {
  // 1. Web profile info API
  try {
    const resp = await fetchWithCookies(
      `${INSTAGRAM_BASE}/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`,
      cookies
    );
    assertAuthResponse(resp);
    if (resp.ok) {
      const json = await resp.json();
      const id = json?.data?.user?.id;
      if (id) return String(id);
    }
  } catch (e) {
    if (e instanceof StoryLoginRequiredError) throw e;
  }

  // 2. Legacy usernameinfo endpoint
  try {
    const resp = await fetchWithCookies(
      `${INSTAGRAM_BASE}/api/v1/users/${encodeURIComponent(username)}/usernameinfo/`,
      cookies
    );
    assertAuthResponse(resp);
    if (resp.ok) {
      const json = await resp.json();
      const pk = json?.user?.pk;
      if (pk) return String(pk);
    }
  } catch (e) {
    if (e instanceof StoryLoginRequiredError) throw e;
  }

  // 3. Profile page HTML fallback
  const htmlResp = await fetchWithCookies(
    `${INSTAGRAM_BASE}/${encodeURIComponent(username)}/`,
    cookies
  );
  assertAuthResponse(htmlResp);
  if (htmlResp.ok) {
    const html = await htmlResp.text();
    const match =
      html.match(/"profile_id":"(\d+)"/) ||
      html.match(/"user":\{"pk":"(\d+)"/) ||
      html.match(/"id":"(\d+)","is_business_account"/);
    if (match?.[1]) return match[1];
  }

  throw new Error(`Could not find Instagram user "@${username}".`);
}

async function fetchReelsMedia(
  reelId: string,
  cookies: string
): Promise<ReturnType<typeof parseStoryFeedResponse>> {
  const resp = await fetchWithCookies(
    `${INSTAGRAM_BASE}/api/v1/feed/reels_media/?reel_ids=${encodeURIComponent(reelId)}`,
    cookies
  );
  assertAuthResponse(resp);
  if (!resp.ok) {
    throw new Error(`Failed to fetch stories (HTTP ${resp.status}).`);
  }
  const json = await resp.json();
  if (json?.require_login) {
    throw new StoryLoginRequiredError(
      'Your Instagram session expired. Please log in again.'
    );
  }
  return parseStoryFeedResponse(json, reelId);
}

/**
 * Fetches active stories or highlights for a username, story URL, or highlight URL.
 */
export async function fetchStories(input: string): Promise<StoryFetchResult> {
  const target = parseStoryTarget(input);
  if (!target) {
    throw new Error(
      'Enter a valid Instagram @username, story link, or highlight link.'
    );
  }

  const cookies = await getInstagramCookies();
  if (!cookies) {
    throw new StoryLoginRequiredError();
  }

  if (target.kind === 'highlight') {
    const reelId = `highlight:${target.highlightId}`;
    const feed = await fetchReelsMedia(reelId, cookies);
    if (feed.items.length === 0) {
      throw new Error('No stories found in this highlight.');
    }
    return {
      username: feed.username,
      fullName: feed.fullName,
      title: feed.title || 'Highlight',
      targetKind: 'highlight',
      items: feed.items,
    };
  }

  if (target.kind === 'story') {
    // Try fetching the single story item directly first, then fall back to user's story tray
    try {
      const resp = await fetchWithCookies(
        `${INSTAGRAM_BASE}/api/v1/media/${target.storyId}/info/`,
        cookies
      );
      if (resp.ok) {
        const json = await resp.json();
        const item = json?.items?.[0];
        const mapped = mapApiItemToStoryMedia(item, target.username);
        if (mapped) {
          return {
            username: mapped.username || target.username,
            targetKind: 'story',
            focusedStoryId: target.storyId,
            items: [mapped],
          };
        }
      }
    } catch {
      // fall through to user tray
    }

    const userId = await resolveUserId(target.username, cookies);
    const feed = await fetchReelsMedia(userId, cookies);
    if (feed.items.length === 0) {
      throw new Error(
        `No active stories found for @${target.username}. The story may have expired.`
      );
    }
    return {
      username: feed.username || target.username,
      fullName: feed.fullName,
      targetKind: 'story',
      focusedStoryId: target.storyId,
      items: feed.items,
    };
  }

  // target.kind === 'user'
  const userId = await resolveUserId(target.username, cookies);
  const feed = await fetchReelsMedia(userId, cookies);
  if (feed.items.length === 0) {
    throw new Error(
      `No active stories found for @${target.username}. They may not have any active stories or their account is private.`
    );
  }

  return {
    username: feed.username || target.username,
    fullName: feed.fullName,
    targetKind: 'user',
    items: feed.items,
  };
}
