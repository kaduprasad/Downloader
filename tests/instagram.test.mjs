import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cleanInstagramUrl,
  extractInstagramShortcode,
  extractInstagramStoryId,
  extractPostUrlFromHtml,
  isInstagramShareUrl,
  isValidInstagramUrl,
  parseCrawlerMedia,
  parseEmbedContextMedia,
  shortcodeToMediaId,
  unwrapLoginRedirect,
} from '../src/services/instagramUrl.ts';

test('reads the shortcode from classic and username-prefixed post links', () => {
  for (const [link, code] of [
    ['https://www.instagram.com/reel/DJvkjAlvNc8/?igsh=MTd4bXQ5', 'DJvkjAlvNc8'],
    ['https://instagram.com/p/aye83DjauH/?foo=bar#abc', 'aye83DjauH'],
    ['https://www.instagram.com/reels/Cop84x6u7CP/', 'Cop84x6u7CP'],
    ['https://www.instagram.com/tv/BkfuX9UB-eK', 'BkfuX9UB-eK'],
    ['https://www.instagram.com/marvelskies.fc/reel/CWqAgUZgCku/', 'CWqAgUZgCku'],
    ['https://www.instagram.com/some_one/p/Chunk8-jurw/', 'Chunk8-jurw'],
    ['https://m.instagram.com/reel/DJvkjAlvNc8/', 'DJvkjAlvNc8'],
    ['instagram.com/reel/DJvkjAlvNc8', 'DJvkjAlvNc8'],
  ]) {
    assert.equal(extractInstagramShortcode(link), code, link);
    assert.equal(isValidInstagramUrl(link), true, link);
  }
});

test('never reads a share code or a sound page as a post shortcode', () => {
  for (const link of [
    'https://www.instagram.com/share/_gdkGEJBn',
    'https://www.instagram.com/share/reel/_gdkGEJBn/',
    'https://www.instagram.com/share/p/BBFVaX2n1Y/?igsh=abc',
    'https://www.instagram.com/reels/audio/1234567890123456/',
  ]) {
    assert.equal(extractInstagramShortcode(link), null, link);
  }
  assert.equal(isInstagramShareUrl('https://www.instagram.com/share/reel/_gdkGEJBn/'), true);
  assert.equal(isInstagramShareUrl('https://www.instagram.com/share/BAXu6QJqpG'), true);
  assert.equal(isValidInstagramUrl('https://www.instagram.com/share/BAXu6QJqpG'), true);
  assert.equal(isValidInstagramUrl('https://www.instagram.com/reels/audio/1234567890123456/'), false);
});

test('rejects lookalike hosts and non-post pages', () => {
  for (const link of [
    'https://instagram.com.evil.test/reel/DJvkjAlvNc8/',
    'https://evilinstagram.com/reel/DJvkjAlvNc8/',
    'https://www.instagram.com/someone/',
    'https://www.instagram.com/explore/tags/cats/',
    'not a URL',
  ]) {
    assert.equal(isValidInstagramUrl(cleanInstagramUrl(link)), false, link);
  }
});

test('cleans pasted text into a canonical link without tracking parameters', () => {
  assert.equal(
    cleanInstagramUrl('Check this out! https://www.instagram.com/share/reel/_gdkGEJBn?igsh=xyz '),
    'https://www.instagram.com/share/reel/_gdkGEJBn/'
  );
  assert.equal(
    cleanInstagramUrl('instagr.am/p/aye83DjauH'),
    'https://www.instagram.com/p/aye83DjauH/'
  );
});

test('reads story ids and unwraps login redirects of share links', () => {
  assert.equal(extractInstagramStoryId('https://www.instagram.com/stories/someone/3634284159800497980/'), '3634284159800497980');
  assert.equal(
    unwrapLoginRedirect('https://www.instagram.com/accounts/login/?next=%2Freel%2FDJvkjAlvNc8%2F&is_from_rle'),
    'https://www.instagram.com/reel/DJvkjAlvNc8/'
  );
  assert.equal(
    extractPostUrlFromHtml('<link rel="canonical" href="https://www.instagram.com/reel/DJvkjAlvNc8/" />'),
    'https://www.instagram.com/reel/DJvkjAlvNc8/'
  );
});

test('converts shortcodes to media ids, including long private shortcodes', () => {
  assert.equal(shortcodeToMediaId('DJvkjAlvNc8'), '3634284159800497980');
  assert.equal(shortcodeToMediaId(`DJvkjAlvNc8${'x'.repeat(28)}`), '3634284159800497980');
});

test('picks the requested post out of the crawler page, not a neighbouring post', () => {
  const blob = (pk, item, extra = '') =>
    `{"__bbox":{"result":{"data":{"xig_polaris_media":{"pk":"${pk}","if_not_gated_logged_out":${JSON.stringify(item)}${extra}}}}}}`;
  const other = { code: 'OTHER', video_versions: [{ url: 'https://cdn/other.mp4' }] };
  const wanted = { code: 'DJvkjAlvNc8', video_versions: [{ url: 'https://cdn/a.mp4?x=1&y="}"' }] };
  const html = `<script>${blob('1', other)}</script><script>${blob('3634284159800497980', wanted)}</script>`;
  assert.deepEqual(parseCrawlerMedia(html, '3634284159800497980'), { item: wanted, gated: false });

  const gatedHtml = `{"xig_polaris_media":{"pk":"5","if_not_gated_logged_out":null,"gating_ruling":{"title":"Restricted"}}}`;
  assert.deepEqual(parseCrawlerMedia(gatedHtml, '5'), { item: null, gated: true });
});

test('decodes the embed page contextJSON media', () => {
  const media = { __typename: 'GraphVideo', is_video: true, video_url: 'https://cdn/v.mp4?a=1&b=2' };
  const context = JSON.stringify({ context: {}, gql_data: { shortcode_media: media } });
  const html = `<script>s.handle({"contextJSON":${JSON.stringify(context)}})</script>`;
  assert.deepEqual(parseEmbedContextMedia(html), media);
});
