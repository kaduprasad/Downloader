// Pure Instagram link and page helpers, kept free of React Native imports so they can be unit tested.

export const INSTAGRAM_ORIGIN = 'https://www.instagram.com';

// Instagram only resolves /share/ links (and serves full post data logged out) to link-preview crawlers.
export const INSTAGRAM_CRAWLER_UA =
  'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';

const SHORTCODE_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const LINK_RE =
  /(?:^|[^\w.@/-])((?:https?:\/\/)?(?:(?:www|m)\.)?(?:instagram\.com|instagr\.am)(?:\/[^\s"'<>]*)?)/i;
const HOST_PATH_RE =
  /^(?:https?:\/\/)?(?:(?:www|m)\.)?(?:instagram\.com|instagr\.am)(\/[^?#]*)?(?:[?#].*)?$/i;

// Supports both /reel/<code>/ and the newer /<username>/reel/<code>/ post links.
const POST_PATH_RE = /^\/(?:([A-Za-z0-9._]+)\/)?(p|reels?|tv)\/([A-Za-z0-9_-]+)/;
// Mobile "Copy link" now produces /share/<code>, /share/reel/<code> or /share/p/<code>.
// The code is NOT a post shortcode; it only resolves to the post through a redirect.
const SHARE_PATH_RE = /^\/share\/(?:(?:p|reels?|tv)\/)?[A-Za-z0-9_-]+/;
const STORY_PATH_RE = /^\/stories\/(?!highlights\/)[A-Za-z0-9._]+\/(\d+)/;
const RESERVED_USER_SEGMENTS = new Set(['share', 'stories', 'explore', 'accounts', 'reels', 'reel', 'p', 'tv']);

function instagramPath(url: string): string | null {
  const match = url.trim().match(HOST_PATH_RE);
  if (!match) return null;
  return match[1] || '/';
}

/**
 * Finds the Instagram link in pasted text and returns it as a canonical
 * https://www.instagram.com URL without tracking parameters (igsh, utm_*, ...).
 */
export function cleanInstagramUrl(input: string): string {
  const text = input.trim();
  const found = text.match(LINK_RE)?.[1];
  const path = found ? instagramPath(found) : null;
  if (path === null) return text;
  return `${INSTAGRAM_ORIGIN}${path.endsWith('/') ? path : `${path}/`}`;
}

export function isInstagramShareUrl(url: string): boolean {
  const path = instagramPath(url);
  return path !== null && SHARE_PATH_RE.test(path);
}

export function isInstagramStoryUrl(url: string): boolean {
  const path = instagramPath(url);
  return path !== null && STORY_PATH_RE.test(path);
}

/** The post shortcode, or null for share links, sound pages, stories and non-post URLs. */
export function extractInstagramShortcode(url: string): string | null {
  const path = instagramPath(url);
  if (path === null) return null;
  const match = path.match(POST_PATH_RE);
  if (!match) return null;
  const [, user, kind, code] = match;
  if (user && RESERVED_USER_SEGMENTS.has(user.toLowerCase())) return null;
  if (kind.startsWith('reel') && code === 'audio') return null;
  return code;
}

export function extractInstagramStoryId(url: string): string | null {
  const path = instagramPath(url);
  return path?.match(STORY_PATH_RE)?.[1] ?? null;
}

export function isValidInstagramUrl(url: string): boolean {
  return (
    extractInstagramShortcode(url) !== null ||
    isInstagramShareUrl(url) ||
    isInstagramStoryUrl(url)
  );
}

/** Numeric media id (pk) for a shortcode. Private post shortcodes carry 28 extra characters. */
export function shortcodeToMediaId(shortcode: string): string {
  const code = shortcode.length > 28 ? shortcode.slice(0, -28) : shortcode;
  let mediaId = BigInt(0);
  for (const char of code) {
    mediaId = mediaId * BigInt(64) + BigInt(SHORTCODE_ALPHABET.indexOf(char));
  }
  return mediaId.toString();
}

/** A logged-out share link may land on /accounts/login/?next=/reel/<code>/; return the post URL inside it. */
export function unwrapLoginRedirect(url: string): string {
  const next = url.match(/\/accounts\/login\/?\?(?:[^#]*&)?next=([^&#]+)/)?.[1];
  if (!next) return url;
  try {
    const target = decodeURIComponent(next);
    return target.startsWith('/') ? `${INSTAGRAM_ORIGIN}${target}` : target;
  } catch {
    return url;
  }
}

/** Post URL announced by a page's canonical link or og:url meta tag. */
export function extractPostUrlFromHtml(html: string): string | null {
  const candidates = [
    html.match(/<link[^>]+rel="canonical"[^>]+href="([^"]+)"/)?.[1],
    html.match(/<meta[^>]+property="og:url"[^>]+content="([^"]+)"/)?.[1],
  ];
  for (const candidate of candidates) {
    if (candidate && extractInstagramShortcode(candidate)) return cleanInstagramUrl(candidate);
  }
  return null;
}

/** String-aware brace matching; returns the JSON object text starting at `start`. */
function balancedJsonAt(text: string, start: number): string | null {
  if (text[start] !== '{') return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

export interface CrawlerMediaResult {
  item: any | null;
  gated: boolean;
}

/**
 * Reads the post page served to link crawlers. It embeds the logged-out
 * `xig_polaris_media` relay payload whose `if_not_gated_logged_out` field is an
 * API v1 media item (video_versions, image_versions2, carousel_media). The page
 * also embeds other posts, so the payload is matched on the post's media id.
 */
export function parseCrawlerMedia(html: string, mediaId: string): CrawlerMediaResult {
  const key = '"xig_polaris_media":';
  let gated = false;
  for (let at = html.indexOf(key); at !== -1; at = html.indexOf(key, at + key.length)) {
    const json = balancedJsonAt(html, at + key.length);
    if (!json) continue;
    try {
      const media = JSON.parse(json);
      if (String(media?.pk ?? '') !== mediaId) continue;
      const item = media.if_not_gated_logged_out;
      if (item && typeof item === 'object') return { item, gated: false };
      if (media.gating_ruling) gated = true;
    } catch {
      // malformed blob, keep scanning
    }
  }
  return { item: null, gated };
}

/** The `gql_data.shortcode_media` object from an embed page's double-encoded contextJSON blobs. */
export function parseEmbedContextMedia(html: string): any | null {
  const re = /"contextJSON":("(?:[^"\\]|\\.)*")/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html))) {
    try {
      const context = JSON.parse(JSON.parse(match[1]));
      const media = context?.gql_data?.shortcode_media;
      if (media) return media;
    } catch {
      // try the next blob
    }
  }
  return null;
}
