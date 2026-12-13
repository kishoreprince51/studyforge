'use strict';
/**
 * All outbound HTTP for source metadata, playlists and captions.
 * Only YouTube hosts are contacted here. Each call has a timeout and a clear
 * error code; nothing retries in a loop.
 */

const { parseSource, extractPlaylistVideoIds, parseWatchPage } = require('./youtube-parse');
const { fetchTimedText } = require('./transcripts');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function fail(code, message) {
  const err = new Error(message);
  err.code = code;
  throw err;
}

/**
 * Plain-language classification for a YouTube HTTP status. The caller keeps
 * the status in `err.status` so a 404 is not confused with a 403 or a 429.
 */
function classifyHttp(status, step) {
  if (status === 404) {
    return {
      code: 'SOURCE_UNAVAILABLE',
      message: `YouTube returned 404 while loading the ${step}. The video may be private, removed, age-restricted or region-blocked.`,
    };
  }
  if (status === 401 || status === 403) {
    return { code: 'SOURCE_UNAVAILABLE', message: `YouTube refused the ${step} (HTTP ${status}). Sign-in or consent may be required for this video.` };
  }
  if (status === 429) {
    return { code: 'SOURCE_UNAVAILABLE', message: 'YouTube is rate limiting requests. Wait a minute, then try again.' };
  }
  if (status >= 500) {
    return { code: 'SOURCE_UNAVAILABLE', message: `YouTube is unavailable right now (HTTP ${status}). Try again later.` };
  }
  return { code: 'SOURCE_UNAVAILABLE', message: `YouTube returned HTTP ${status} for the ${step}.` };
}

async function getText(url, timeoutMs = 15000, step = 'video page') {
  let res;
  try {
    res = await fetch(url, {
      headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9' },
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'follow',
    });
  } catch (err) {
    const timeout = err && err.name === 'TimeoutError';
    const error = new Error(timeout ? `YouTube did not answer while loading the ${step}.` : `YouTube could not be reached while loading the ${step}.`);
    error.code = 'SOURCE_UNAVAILABLE';
    throw error;
  }
  if (!res.ok) {
    const info = classifyHttp(res.status, step);
    const error = new Error(info.message);
    error.code = info.code;
    error.status = res.status;
    throw error;
  }
  return res.text();
}

async function oembed(videoId) {
  const url = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { 'user-agent': UA } });
    if (!res.ok) return { status: res.status };
    const data = await res.json();
    return { title: data.title || '', channel: data.author_name || '', thumbnail: data.thumbnail_url || '' };
  } catch {
    return null;
  }
}

async function inspectVideo(videoId) {
  const meta = await oembed(videoId);
  let page = null;
  let pageError = null;
  try {
    const html = await getText(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, 15000, 'video page');
    page = parseWatchPage(html, meta && meta.title);
  } catch (err) {
    pageError = err;
  }
  const durationSeconds = Number(page?.lengthSeconds) || 0;
  const title = page?.title && page.title !== 'Untitled video' ? page.title : meta?.title || '';

  // A watch URL can answer 200 with a consent/removed page and no details.
  // Treat that as unavailable instead of inventing a course for video 0 s long.
  if (!durationSeconds) {
    if (pageError) {
      const error = new Error(pageError.message);
      error.code = pageError.code || 'SOURCE_UNAVAILABLE';
      error.status = pageError.status;
      throw error;
    }
    if (meta && meta.status === 404) {
      const error = new Error('YouTube returned 404 for this video. It may be private, removed or region-blocked.');
      error.code = 'SOURCE_UNAVAILABLE';
      error.status = 404;
      throw error;
    }
    if (meta && meta.status === 401) {
      const error = new Error('YouTube refused this video (HTTP 401). It may be private or age-restricted.');
      error.code = 'SOURCE_UNAVAILABLE';
      error.status = 401;
      throw error;
    }
    const error = new Error(
      'YouTube did not return this video’s duration. It may be a live stream, private, removed, or blocked in this region.',
    );
    error.code = 'SOURCE_UNAVAILABLE';
    throw error;
  }

  return {
    youtubeId: videoId,
    title: title || `YouTube video ${videoId}`,
    channel: page?.channel || meta?.channel || '',
    durationSeconds,
    description: page?.description || '',
    chapters: page?.chapters || [],
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };
}

async function inspectPlaylist(playlistId) {
  const url = `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}&hl=en`;
  const html = await getText(url, 20000, 'playlist page');
  const ids = extractPlaylistVideoIds(html);
  const titleMatch = html.match(/"title":"((?:[^"\\]|\\.)*)"/);
  const title = titleMatch ? titleMatch[1].replace(/\\u0026/g, '&').replace(/\\"/g, '"') : `YouTube playlist ${playlistId}`;
  if (!ids.length) fail('SOURCE_UNAVAILABLE', 'No videos were found on that playlist page. It may be private or empty.');
  return { playlistId, title, videoIds: ids.slice(0, 100) };
}

async function inspect(url) {
  const parsed = parseSource(url);
  if (parsed.kind === 'playlist') {
    const playlist = await inspectPlaylist(parsed.playlistId);
    return { ...parsed, playlist };
  }
  const video = await inspectVideo(parsed.videoId);
  return { ...parsed, video };
}

async function transcriptFor(videoId) {
  const result = await fetchTimedText(videoId);
  if (!result.ok) {
    return {
      ok: false,
      outcome: result.reason === 'rate-limited' ? 'rate_limited' : result.reason === 'timeout' ? 'error' : 'empty_body',
      reason: result.reason,
      message:
        result.reason === 'rate-limited'
          ? 'YouTube is rate limiting caption requests. Import or paste the transcript instead.'
          : 'No public caption track was returned. Import a .srt/.vtt file or paste the transcript.',
    };
  }
  return { ok: true, cues: result.cues, source: 'timedtext', outcome: 'ok' };
}

module.exports = { inspect, inspectVideo, inspectPlaylist, transcriptFor, oembed, getText, classifyHttp };
