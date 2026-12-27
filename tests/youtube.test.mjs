import assert from 'node:assert/strict';
import test from 'node:test';
import { extractYouTubeId, selectHighestQualityStreams } from '../src/services/youtube.ts';

const id = 'Abc_123-xyz';
const format = (overrides) => ({
  has_video: false,
  has_audio: false,
  bitrate: 100,
  ...overrides,
});

test('normalizes watch, short, embed, mobile and shared links without accepting lookalike hosts', () => {
  for (const link of [
    `https://www.youtube.com/watch?v=${id}&t=30`,
    ` https://youtu.be/${id}?si=tracking `,
    `https://m.youtube.com/shorts/${id}`,
    `https://youtube.com/embed/${id}`,
    `https://music.youtube.com/watch?v=${id}`,
  ]) {
    assert.equal(extractYouTubeId(link), id);
  }
  for (const link of [
    `https://youtube.com.evil.test/watch?v=${id}`,
    `https://notyoutube.com/watch?v=${id}`,
    `https://youtube.com@evil.test/watch?v=${id}`,
    `https://user@youtube.com/watch?v=${id}`,
    'https://youtube.com/watch?v=short',
    `https://youtu.be/${id}/extra`,
    'https://youtube.com/playlist?list=abc',
    `ftp://youtube.com/watch?v=${id}`,
    'not a URL',
  ]) {
    assert.equal(extractYouTubeId(link), null);
  }
});

test('selects 4K adaptive video and original audio instead of a lower-quality combined stream', () => {
  const progressive = format({ has_video: true, has_audio: true, width: 1280, height: 720 });
  const best = format({ has_video: true, width: 3840, height: 2160, fps: 60, bitrate: 20_000 });
  const dubbed = format({ has_audio: true, is_dubbed: true, bitrate: 400 });
  const original = format({ has_audio: true, is_original: true, bitrate: 200 });
  const formats = [progressive, dubbed, original, best];
  const before = [...formats];
  assert.deepEqual(selectHighestQualityStreams(formats), { video: best, audio: original });
  assert.deepEqual(formats, before);
});

test('breaks equal-resolution ties by frame rate and then bitrate, including portrait video', () => {
  const video30 = format({ has_video: true, has_audio: true, width: 1080, height: 1920, fps: 30, bitrate: 1000 });
  const video60 = format({ ...video30, fps: 60, bitrate: 500 });
  const best = format({ ...video60, bitrate: 800 });
  assert.deepEqual(selectHighestQualityStreams([video30, video60, best]), { video: best });
});

test('selects default audio by bitrate when original-track metadata is absent', () => {
  const video = format({ has_video: true, width: 1920, height: 1080 });
  const secondary = format({ has_audio: true, bitrate: 1000 });
  const low = format({ has_audio: true, bitrate: 100, audio_track: { audio_is_default: true } });
  const best = format({ ...low, bitrate: 200 });
  assert.deepEqual(selectHighestQualityStreams([video, secondary, low, best]), { video, audio: best });
});

test('rejects protected or live-only streams and never saves silent adaptive video', () => {
  const video = format({ has_video: true, width: 3840, height: 2160 });
  assert.throws(() => selectHighestQualityStreams([
    format({ ...video, drm_families: ['WIDEVINE'] }),
    format({ ...video, is_type_otf: true }),
  ]), /No downloadable video/);
  assert.throws(() => selectHighestQualityStreams([video]), /silent video will not be saved/);
});
