'use strict';
/**
 * Pure YouTube URL parsing. No network access here, so it is fully unit-testable.
 * Supports watch, youtu.be, shorts, live, embed, /playlist and watch URLs that
 * also carry a &list= parameter (those are treated as playlists).
 */

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

function fail(message) {
  const err = new Error(message);
  err.code = 'INVALID_URL';
  throw err;
}

function parseSource(input) {
  if (typeof input !== 'string') fail('A URL is required.');
  let raw = input.trim();
  if (!raw) fail('A URL is required.');
  if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;

  let url;
  try {
    url = new URL(raw);
  } catch {
    fail('That does not look like a valid URL.');
  }

  const host = url.hostname.replace(/^www\./i, '').toLowerCase();
  if (!['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'youtube-nocookie.com'].includes(host)) {
    fail('Only YouTube video and playlist links are supported.');
  }

  const list = url.searchParams.get('list');
  if (host === 'youtu.be') {
    const id = url.pathname.split('/').filter(Boolean)[0] || '';
    if (!VIDEO_ID.test(id)) fail('That YouTube link has no valid video id.');
    if (list && /^(PL|UU|OL|FL|RD|LL)/.test(list)) return { kind: 'playlist', playlistId: list, videoId: id };
    return { kind: 'video', videoId: id };
  }

  const parts = url.pathname.split('/').filter(Boolean);
  if (parts[0] === 'playlist') {
    if (!list) fail('That playlist link has no playlist id.');
    return { kind: 'playlist', playlistId: list };
  }
  if (parts[0] === 'watch') {
    if (list && /^(PL|UU|OL|FL|RD|LL)/.test(list)) {
      const id = url.searchParams.get('v') || '';
      return { kind: 'playlist', playlistId: list, ...(VIDEO_ID.test(id) ? { videoId: id } : {}) };
    }
    const id = url.searchParams.get('v') || '';
    if (!VIDEO_ID.test(id)) fail('That YouTube link has no valid video id.');
    return { kind: 'video', videoId: id };
  }
  if (['shorts', 'live', 'embed', 'v'].includes(parts[0])) {
    const id = parts[1] || '';
    if (!VIDEO_ID.test(id)) fail('That YouTube link has no valid video id.');
    return { kind: 'video', videoId: id };
  }
  fail('Copy the address of a YouTube watch page or playlist.');
}

/** Extracts ordered, de-duplicated video ids from a public playlist page. */
function extractPlaylistVideoIds(html) {
  if (typeof html !== 'string' || !html) return [];
  const ids = [];
  const seen = new Set();
  const re = /"videoId":"([A-Za-z0-9_-]{11})"/g;
  let m;
  while ((m = re.exec(html))) {
    if (!seen.has(m[1])) {
      seen.add(m[1]);
      ids.push(m[1]);
    }
  }
  // playlistVideoRenderer entries appear in playlist order; the fallback scan
  // above can also pick up recommendations, so prefer the ordered blocks.
  const ordered = [];
  const blockRe = /playlistVideoRenderer":\{[\s\S]{0,2000}?"videoId":"([A-Za-z0-9_-]{11})"/g;
  const seenOrdered = new Set();
  while ((m = blockRe.exec(html))) {
    if (!seenOrdered.has(m[1])) {
      seenOrdered.add(m[1]);
      ordered.push(m[1]);
    }
  }
  return ordered.length >= 2 ? ordered : ids;
}

function decodeJsonString(value) {
  try {
    return JSON.parse(`"${value.replace(/"/g, '\\"').replace(/\\\\"/g, '\\"')}"`);
  } catch {
    return value
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '')
      .replace(/\\t/g, '\t')
      .replace(/\\u0026/g, '&')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\');
  }
}

/** Parses chapter-style timestamps out of a description. */
function parseChapters(description) {
  if (!description) return [];
  const out = [];
  const seen = new Set();
  for (const line of description.split(/\r?\n/)) {
    const m = line.match(/^\s*[-*•]?\s*\(?((?:\d{1,2}:)?\d{1,2}:\d{2})\)?\s*[-–—:|]?\s*(.+?)\s*$/);
    if (!m) continue;
    const seconds = toSeconds(m[1]);
    const title = m[2].replace(/\s+/g, ' ').trim();
    if (!Number.isFinite(seconds) || seconds < 0 || !title || seen.has(seconds)) continue;
    if (/https?:\/\//i.test(title)) continue;
    seen.add(seconds);
    out.push({ seconds, title });
  }
  return out.sort((a, b) => a.seconds - b.seconds);
}

function toSeconds(stamp) {
  const bits = stamp.split(':').map((n) => Number.parseInt(n, 10));
  if (bits.some((n) => !Number.isFinite(n))) return NaN;
  if (bits.length === 2) return bits[0] * 60 + bits[1];
  if (bits.length === 3) return bits[0] * 3600 + bits[1] * 60 + bits[2];
  return NaN;
}

/** Reads the fields the app needs from a public watch page. */
function parseWatchPage(html, fallbackTitle) {
  if (typeof html !== 'string' || !html) return null;
  const title =
    match(html, /"videoDetails":\{[\s\S]{0,4000}?"title":"((?:[^"\\]|\\.)*)"/) ||
    match(html, /<meta name="title" content="([^"]*)"/) ||
    fallbackTitle ||
    'Untitled video';
  const lengthRaw =
    match(html, /"lengthSeconds":"(\d+)"/) || match(html, /itemprop="duration" content="PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?"/);
  let lengthSeconds = 0;
  if (typeof lengthRaw === 'string') lengthSeconds = Number.parseInt(lengthRaw, 10) || 0;
  if (!lengthSeconds) {
    const dur = html.match(/itemprop="duration" content="PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?"/);
    if (dur) lengthSeconds = (Number(dur[1]) || 0) * 3600 + (Number(dur[2]) || 0) * 60 + (Number(dur[3]) || 0);
  }
  const descriptionRaw =
    match(html, /"shortDescription":"((?:[^"\\]|\\.)*)"/) ||
    match(html, /"attributedDescription":\{"content":"((?:[^"\\]|\\.)*)"/) ||
    '';
  const description = decodeJsonString(descriptionRaw);
  const channel = match(html, /"ownerChannelName":"((?:[^"\\]|\\.)*)"/) || match(html, /"author":"((?:[^"\\]|\\.)*)"/) || '';
  const thumbnail = `https://i.ytimg.com/vi/${match(html, /"videoId":"([A-Za-z0-9_-]{11})"/) || ''}/hqdefault.jpg`;
  return {
    title: decodeJsonString(title),
    lengthSeconds,
    description,
    channel: decodeJsonString(channel),
    chapters: parseChapters(description),
    thumbnail,
  };
}

function match(text, re) {
  const m = text.match(re);
  return m ? m[1] : '';
}

module.exports = {
  parseSource,
  extractPlaylistVideoIds,
  parseWatchPage,
  parseChapters,
  toSeconds,
  decodeJsonString,
  VIDEO_ID,
};
