import type { InstagramPostData, InstagramMedia } from '../types';
import { getInstagramCookies } from './storage';
import {
  INSTAGRAM_CRAWLER_UA,
  INSTAGRAM_ORIGIN,
  cleanInstagramUrl,
  extractInstagramShortcode,
  extractInstagramStoryId,
  extractPostUrlFromHtml,
  isInstagramShareUrl,
  isInstagramStoryUrl,
  isValidInstagramUrl,
  parseCrawlerMedia,
  parseEmbedContextMedia,
  shortcodeToMediaId,
  unwrapLoginRedirect,
} from './instagramUrl';

export { cleanInstagramUrl, extractInstagramShortcode, isValidInstagramUrl };

const INSTAGRAM_BASE = INSTAGRAM_ORIGIN;
const BROWSER_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const REQUEST_TIMEOUT_MS = 20000;

class InstagramRateLimitError extends Error {}

function extractCsrfToken(cookies: string): string | null {
  const match = cookies.match(/csrftoken=([^;]+)/);
  return match ? match[1] : null;
}

async function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { redirect: 'follow', ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchWithCookies(url: string): Promise<Response> {
  const cookies = await getInstagramCookies();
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
  };
  if (cookies) {
    headers['Cookie'] = cookies;
    const csrfToken = extractCsrfToken(cookies);
    if (csrfToken) {
      headers['X-CSRFToken'] = csrfToken;
    }
  }
  return fetchWithTimeout(url, { headers });
}

function fetchAsCrawler(url: string, method: 'GET' | 'HEAD' = 'GET'): Promise<Response> {
  return fetchWithTimeout(url, {
    method,
    headers: {
      'User-Agent': INSTAGRAM_CRAWLER_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });
}

function postUrlFromResponse(resp: Response): string | null {
  const landed = unwrapLoginRedirect(resp.url || '');
  return extractInstagramShortcode(landed) ? cleanInstagramUrl(landed) : null;
}

/**
 * Turns any supported link into a canonical post URL. Share links
 * (instagram.com/share/...) carry a share code, not the post shortcode, and
 * Instagram only redirects them to the post for link-preview crawlers.
 */
export async function resolveInstagramUrl(url: string): Promise<string> {
  const cleaned = cleanInstagramUrl(url);
  if (!isInstagramShareUrl(cleaned)) return cleaned;

  let rateLimited = false;
  const attempts: Array<() => Promise<Response>> = [
    () => fetchAsCrawler(cleaned, 'HEAD'),
    () => fetchAsCrawler(cleaned, 'GET'),
    () => fetchWithCookies(cleaned),
  ];
  for (const attempt of attempts) {
    try {
      const resp = await attempt();
      if (resp.status === 429) rateLimited = true;
      const fromRedirect = postUrlFromResponse(resp);
      if (fromRedirect) return fromRedirect;
      if (resp.ok && resp.headers.get('content-type')?.includes('text/html')) {
        const fromHtml = extractPostUrlFromHtml(await resp.text());
        if (fromHtml) return fromHtml;
      }
    } catch {
      // try the next request shape
    }
  }

  if (rateLimited) {
    throw new InstagramRateLimitError(
      'Instagram is rate-limiting requests right now. Please wait a minute and try again.'
    );
  }
  throw new Error(
    'Could not open this share link. The post may be private or the link may have expired. Try copying the link again.'
  );
}

function isComplete(result: InstagramPostData | null): result is InstagramPostData {
  return !!result && result.mediaItems.length > 0 && result.mediaItems.every((m) => !!m.url);
}

async function fetchViaMediaInfo(mediaId: string): Promise<InstagramPostData | null> {
  const resp = await fetchWithCookies(`${INSTAGRAM_BASE}/api/v1/media/${mediaId}/info/`);
  if (resp.status === 429) throw new InstagramRateLimitError('rate limited');
  if (!resp.ok) return null;

  try {
    const json = await resp.json();
    const items = json?.items;
    if (items && items.length > 0) {
      return parseApiV1Response(items[0]);
    }
  } catch {
    // not valid JSON
  }
  return null;
}

/**
 * The post page as served to link crawlers carries the full logged-out media
 * item (video_versions, image_versions2, carousel_media) without login.
 */
async function fetchViaCrawlerView(
  shortcode: string
): Promise<{ result: InstagramPostData | null; gated: boolean }> {
  const resp = await fetchAsCrawler(`${INSTAGRAM_BASE}/p/${shortcode}/`);
  if (resp.status === 429) throw new InstagramRateLimitError('rate limited');
  if (!resp.ok) return { result: null, gated: false };

  const { item, gated } = parseCrawlerMedia(await resp.text(), shortcodeToMediaId(shortcode));
  if (!item) return { result: null, gated };
  const result = parseApiV1Response(item);
  if (!result.shortcode) result.shortcode = shortcode;
  return { result, gated: false };
}

async function fetchViaGraphQL(shortcode: string): Promise<InstagramPostData | null> {
  const variables = JSON.stringify({
    shortcode,
    fetch_tagged_user_count: null,
    hoisted_comment_id: null,
    hoisted_reply_id: null,
  });

  const url = `${INSTAGRAM_BASE}/graphql/query/?doc_id=8845758582119845&variables=${encodeURIComponent(variables)}`;

  const resp = await fetchWithCookies(url);
  if (!resp.ok) {
    // Fallback to legacy query hash
    const legacyUrl = `${INSTAGRAM_BASE}/graphql/query/?query_hash=b3055c01b4b222b8a47dc12b090e4e64&variables=${encodeURIComponent(
      JSON.stringify({ shortcode, child_comment_count: 0, fetch_comment_count: 0, parent_comment_count: 0, has_threaded_comments: false })
    )}`;
    const legacyResp = await fetchWithCookies(legacyUrl);
    if (!legacyResp.ok) return null;

    const legacyJson = await legacyResp.json();
    const legacyMedia = legacyJson?.data?.shortcode_media;
    if (!legacyMedia) return null;
    return parseGraphQLMedia(legacyMedia);
  }

  const json = await resp.json();
  const media =
    json?.data?.xdt_shortcode_media ||
    json?.data?.shortcode_media;
  if (!media) return null;

  return parseGraphQLMedia(media);
}

async function fetchViaOEmbed(postUrl: string, shortcode: string): Promise<InstagramPostData | null> {
  // oEmbed only returns thumbnail images, never video URLs.
  // Only use it for image posts, not reels/videos.
  if (/\/(reel|reels|tv)\//.test(postUrl)) return null;

  const url = `${INSTAGRAM_BASE}/api/v1/oembed/?url=${encodeURIComponent(postUrl)}`;
  const resp = await fetchWithTimeout(url, { headers: { 'User-Agent': BROWSER_UA } });
  if (!resp.ok) return null;
  const data = await resp.json();
  return {
    shortcode,
    username: data.author_name || '',
    caption: data.title || '',
    isPrivate: false,
    mediaItems: [
      {
        url: data.thumbnail_url || '',
        type: 'image',
        username: data.author_name,
      },
    ],
  };
}

async function fetchViaPageScrape(postUrl: string, shortcode: string): Promise<InstagramPostData | null> {
  // Instagram's ?__a=1&__d=dis only works with /p/ paths, not /reel/ or /tv/
  const apiUrl = `${INSTAGRAM_BASE}/p/${shortcode}/?__a=1&__d=dis`;
  const resp = await fetchWithCookies(apiUrl);

  if (!resp.ok) {
    return fetchViaFullPage(postUrl, shortcode);
  }

  try {
    const json = await resp.json();
    const items = json?.items;
    if (items && items.length > 0) {
      return parseApiV1Response(items[0]);
    }
  } catch {
    // Response was not JSON, try full page HTML parsing
    return fetchViaFullPage(postUrl, shortcode);
  }

  return null;
}

async function fetchViaFullPage(postUrl: string, shortcode: string): Promise<InstagramPostData | null> {
  const pageUrl = `${INSTAGRAM_BASE}/p/${shortcode}/`;
  const htmlResp = await fetchWithCookies(pageUrl);
  if (!htmlResp.ok) return null;
  const html = await htmlResp.text();

  // Logged-in pages ship the same relay payload as the crawler view.
  const { item } = parseCrawlerMedia(html, shortcodeToMediaId(shortcode));
  if (item) return parseApiV1Response(item);

  const additionalDataMatch = html.match(
    /window\.__additionalDataLoaded\s*\([^,]*,\s*(\{.+?\})\s*\)\s*;/s
  );
  if (additionalDataMatch) {
    try {
      const data = JSON.parse(additionalDataMatch[1]);
      const items = data?.items;
      if (items && items.length > 0) {
        return parseApiV1Response(items[0]);
      }
      const media = data?.graphql?.shortcode_media;
      if (media) {
        return parseGraphQLMedia(media);
      }
    } catch {
      // JSON parse failed, continue
    }
  }

  const xdtMatch = html.match(
    /"xdt_api__v1__media__shortcode__web_info"\s*:\s*\{"items"\s*:\s*(\[.+?\])\s*\}/s
  );
  if (xdtMatch) {
    try {
      const items = JSON.parse(xdtMatch[1]);
      if (items.length > 0) {
        return parseApiV1Response(items[0]);
      }
    } catch {
      // parse failed
    }
  }

  return parseFromHtml(html, postUrl);
}

async function fetchViaEmbedPage(shortcode: string): Promise<InstagramPostData | null> {
  const embedUrls = [
    `${INSTAGRAM_BASE}/p/${shortcode}/embed/captioned/`,
    `${INSTAGRAM_BASE}/p/${shortcode}/embed/`,
  ];

  for (const embedUrl of embedUrls) {
    // Instagram answers 403 to embed requests without browser Sec-Fetch headers.
    const resp = await fetchWithTimeout(embedUrl, {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'none',
      },
    });
    if (resp.status === 429) throw new InstagramRateLimitError('rate limited');
    if (!resp.ok) continue;

    const html = await resp.text();

    const contextMedia = parseEmbedContextMedia(html);
    if (contextMedia) {
      const parsed = parseGraphQLMedia(contextMedia);
      if (isComplete(parsed)) return parsed;
    }

    const usernameMatch = html.match(/"username"\s*:\s*"([^"]+)"/) ||
      html.match(/data-owner-username="([^"]+)"/);
    const username = usernameMatch?.[1] || '';
    const isVideo = html.match(/data-media-type="([^"]+)"/)?.[1] === 'GraphVideo';

    const videoUrlMatch = html.match(/"video_url"\s*:\s*"([^"]+)"/) ||
      html.match(/property="og:video"\s+content="([^"]+)"/) ||
      html.match(/source\s+src="([^"]+)"\s+type="video\/mp4"/);
    const imageMatch = html.match(/"display_url"\s*:\s*"([^"]+)"/) ||
      html.match(/class="EmbeddedMediaImage"[^>]+src="([^"]+)"/);
    const unescape = (value: string) =>
      value.replace(/\\u0026/g, '&').replace(/&amp;/g, '&').replace(/\\\//g, '/');

    if (videoUrlMatch) {
      return {
        shortcode,
        mediaItems: [{
          url: unescape(videoUrlMatch[1]),
          type: 'video',
          thumbnailUrl: imageMatch ? unescape(imageMatch[1]) : undefined,
          username,
        }],
        username,
        caption: '',
        isPrivate: false,
      };
    }
    // A video post's poster is not the post; only return stills for image posts.
    if (imageMatch && !isVideo) {
      return {
        shortcode,
        mediaItems: [{ url: unescape(imageMatch[1]), type: 'image', username }],
        username,
        caption: '',
        isPrivate: false,
      };
    }
  }

  return null;
}

// Renditions are listed largest first; logged-out payloads may omit width/height, so ties keep the earlier one.
function largestRendition(list: any[]): any {
  const area = (r: any) => (r?.width || 0) * (r?.height || 0);
  return list.reduce((best, r) => (area(r) > area(best) ? r : best));
}

function parseApiV1Response(item: any): InstagramPostData {
  const mediaItems: InstagramMedia[] = [];
  const username = item.user?.username || '';
  const caption = item.caption?.text || '';
  const shortcode = item.code || '';

  if (item.carousel_media) {
    for (const cm of item.carousel_media) {
      if (cm.video_versions && cm.video_versions.length > 0) {
        const best = largestRendition(cm.video_versions);
        mediaItems.push({
          url: best.url,
          type: 'video',
          width: best.width,
          height: best.height,
          thumbnailUrl: cm.image_versions2?.candidates?.[0]?.url,
          username,
          caption,
        });
      } else if (cm.image_versions2?.candidates) {
        const best = largestRendition(cm.image_versions2.candidates);
        mediaItems.push({
          url: best.url,
          type: 'image',
          width: best.width,
          height: best.height,
          username,
          caption,
        });
      }
    }
  } else if (item.video_versions && item.video_versions.length > 0) {
    const best = largestRendition(item.video_versions);
    mediaItems.push({
      url: best.url,
      type: 'video',
      width: best.width,
      height: best.height,
      thumbnailUrl: item.image_versions2?.candidates?.[0]?.url,
      username,
      caption,
    });
  } else if (item.image_versions2?.candidates) {
    const best = largestRendition(item.image_versions2.candidates);
    mediaItems.push({
      url: best.url,
      type: 'image',
      width: best.width,
      height: best.height,
      username,
      caption,
    });
  }

  return {
    shortcode,
    mediaItems,
    username,
    caption,
    isPrivate: item.user?.is_private || false,
  };
}

function parseGraphQLMedia(media: any): InstagramPostData {
  const mediaItems: InstagramMedia[] = [];
  const username = media.owner?.username || '';
  const caption =
    media.edge_media_to_caption?.edges?.[0]?.node?.text || '';

  if (media.edge_sidecar_to_children?.edges) {
    for (const edge of media.edge_sidecar_to_children.edges) {
      const node = edge.node;
      if (node.is_video) {
        mediaItems.push({
          url: node.video_url,
          type: 'video',
          width: node.dimensions?.width,
          height: node.dimensions?.height,
          thumbnailUrl: node.display_url,
          username,
          caption,
        });
      } else {
        mediaItems.push({
          url: node.display_url,
          type: 'image',
          width: node.dimensions?.width,
          height: node.dimensions?.height,
          username,
          caption,
        });
      }
    }
  } else if (media.is_video) {
    mediaItems.push({
      url: media.video_url,
      type: 'video',
      width: media.dimensions?.width,
      height: media.dimensions?.height,
      thumbnailUrl: media.display_url,
      username,
      caption,
    });
  } else {
    mediaItems.push({
      url: media.display_url,
      type: 'image',
      width: media.dimensions?.width,
      height: media.dimensions?.height,
      username,
      caption,
    });
  }

  return {
    shortcode: media.shortcode || '',
    mediaItems,
    username,
    caption,
    isPrivate: media.owner?.is_private || false,
  };
}

function parseFromHtml(html: string, url: string): InstagramPostData | null {
  const mediaItems: InstagramMedia[] = [];

  // Try multiple patterns for video URLs — Instagram embeds them differently in various contexts
  const videoMatch =
    html.match(/"video_url"\s*:\s*"([^"]+)"/) ||
    html.match(/"contentUrl"\s*:\s*"([^"]+\.mp4[^"]*)"/i) ||
    html.match(/property="og:video(?::secure_url)?"\s+content="([^"]+)"/) ||
    html.match(/"video_versions"\s*:\s*\[\s*\{[^}]*"url"\s*:\s*"([^"]+)"/);
  const imageMatch =
    html.match(/"display_url"\s*:\s*"([^"]+)"/) ||
    html.match(/property="og:image"\s+content="([^"]+)"/);
  const usernameMatch = html.match(/"username"\s*:\s*"([^"]+)"/);
  const captionMatch = html.match(/"text"\s*:\s*"([^"]*?)(?<!\\)"/);

  const username = usernameMatch?.[1] || '';
  const caption = captionMatch?.[1] || '';

  if (videoMatch) {
    const videoUrl = videoMatch[1].replace(/\\u0026/g, '&');
    const thumbUrl = imageMatch
      ? imageMatch[1].replace(/\\u0026/g, '&')
      : undefined;
    mediaItems.push({
      url: videoUrl,
      type: 'video',
      thumbnailUrl: thumbUrl,
      username,
      caption,
    });
  } else if (imageMatch) {
    mediaItems.push({
      url: imageMatch[1].replace(/\\u0026/g, '&'),
      type: 'image',
      username,
      caption,
    });
  }

  if (mediaItems.length === 0) return null;

  return {
    shortcode: extractInstagramShortcode(url) || '',
    mediaItems,
    username,
    caption,
    isPrivate: false,
  };
}

export async function fetchInstagramPost(
  url: string
): Promise<InstagramPostData> {
  if (!isValidInstagramUrl(cleanInstagramUrl(url))) {
    throw new Error('Invalid Instagram URL. Please provide a valid post, reel, share, or story link.');
  }

  const postUrl = await resolveInstagramUrl(url);
  const cookies = await getInstagramCookies();

  if (isInstagramStoryUrl(postUrl)) {
    const storyId = extractInstagramStoryId(postUrl);
    if (!cookies || !storyId) {
      return { shortcode: '', mediaItems: [], username: '', caption: '', isPrivate: true };
    }
    const story = await fetchViaMediaInfo(storyId).catch(() => null);
    if (isComplete(story)) return story;
    throw new Error('Could not fetch this story. It may have expired or your login may have expired.');
  }

  const shortcode = extractInstagramShortcode(postUrl);
  if (!shortcode) {
    throw new Error('Invalid Instagram URL. Please provide a valid post, reel, share, or story link.');
  }

  let rateLimited = false;
  let gated = false;
  const attempt = async (method: () => Promise<InstagramPostData | null>) => {
    try {
      const result = await method();
      return isComplete(result) ? result : null;
    } catch (e) {
      if (e instanceof InstagramRateLimitError) rateLimited = true;
      return null;
    }
  };

  const methods: Array<() => Promise<InstagramPostData | null>> = [
    // Logged in: the private media info API returns every rendition, including private posts.
    ...(cookies ? [() => fetchViaMediaInfo(shortcodeToMediaId(shortcode))] : []),
    // Logged out: the crawler view of the post page (reels, photos and carousels).
    async () => {
      const crawler = await fetchViaCrawlerView(shortcode);
      if (crawler.gated) gated = true;
      return crawler.result;
    },
    () => fetchViaEmbedPage(shortcode),
    () => fetchViaPageScrape(postUrl, shortcode),
    () => fetchViaGraphQL(shortcode),
    () => fetchViaOEmbed(postUrl, shortcode),
  ];

  for (const method of methods) {
    const result = await attempt(method);
    if (result) return result;
  }

  if (gated && !cookies) {
    return { shortcode, mediaItems: [], username: '', caption: '', isPrivate: true };
  }
  if (rateLimited) {
    throw new Error('Instagram is rate-limiting requests right now. Please wait a minute and try again.');
  }
  throw new Error(
    'Could not fetch media. The post may be private (try logging in) or Instagram may be blocking requests. Please try again.'
  );
}
