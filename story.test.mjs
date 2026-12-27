import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseStoryFeedResponse,
  parseStoryTarget,
} from '../src/story/storyParser.ts';

test('parses @usernames, plain usernames, profile URLs, story URLs, and highlight URLs', () => {
  assert.deepEqual(parseStoryTarget('@instagram'), {
    kind: 'user',
    username: 'instagram',
  });
  assert.deepEqual(parseStoryTarget('some.user_1'), {
    kind: 'user',
    username: 'some.user_1',
  });
  assert.deepEqual(parseStoryTarget('https://www.instagram.com/fruits_zipper/'), {
    kind: 'user',
    username: 'fruits_zipper',
  });
  assert.deepEqual(parseStoryTarget('https://www.instagram.com/stories/fruits_zipper/'), {
    kind: 'user',
    username: 'fruits_zipper',
  });
  assert.deepEqual(
    parseStoryTarget('https://www.instagram.com/stories/fruits_zipper/3570766765028588805/?igsh=abc'),
    { kind: 'story', username: 'fruits_zipper', storyId: '3570766765028588805' }
  );
  assert.deepEqual(
    parseStoryTarget('https://www.instagram.com/stories/highlights/18090946048123978/'),
    { kind: 'highlight', highlightId: '18090946048123978' }
  );
});

test('rejects post/reel URLs and invalid inputs as story targets', () => {
  assert.equal(parseStoryTarget(''), null);
  assert.equal(parseStoryTarget('https://www.instagram.com/reel/DJvkjAlvNc8/'), null);
  assert.equal(parseStoryTarget('https://www.instagram.com/p/aye83DjauH/'), null);
  assert.equal(parseStoryTarget('https://www.instagram.com/stories/highlights/'), null);
  assert.equal(parseStoryTarget('not a valid handle!'), null);
});

test('parses reels_media response items for both video and image stories', () => {
  const payload = {
    reels: {
      '12345': {
        user: { username: 'alice', full_name: 'Alice' },
        items: [
          {
            pk: '999001',
            taken_at: 1700000000,
            video_versions: [
              { url: 'https://cdn/low.mp4', width: 360, height: 640 },
              { url: 'https://cdn/hd.mp4', width: 1080, height: 1920 },
            ],
            image_versions2: {
              candidates: [{ url: 'https://cdn/thumb.jpg', width: 1080, height: 1920 }],
            },
          },
          {
            pk: '999002',
            taken_at: 1700000100,
            image_versions2: {
              candidates: [
                { url: 'https://cdn/small.jpg', width: 320, height: 568 },
                { url: 'https://cdn/full.jpg', width: 1080, height: 1920 },
              ],
            },
          },
        ],
      },
    },
  };

  const result = parseStoryFeedResponse(payload, '12345');
  assert.equal(result.username, 'alice');
  assert.equal(result.fullName, 'Alice');
  assert.equal(result.items.length, 2);

  assert.equal(result.items[0].id, '999001');
  assert.equal(result.items[0].type, 'video');
  assert.equal(result.items[0].url, 'https://cdn/hd.mp4');
  assert.equal(result.items[0].thumbnailUrl, 'https://cdn/thumb.jpg');
  assert.equal(result.items[0].sourceUrl, 'https://www.instagram.com/stories/alice/999001/');

  assert.equal(result.items[1].id, '999002');
  assert.equal(result.items[1].type, 'image');
  assert.equal(result.items[1].url, 'https://cdn/full.jpg');
});
