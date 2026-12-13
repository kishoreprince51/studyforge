'use strict';
/**
 * Transcript acquisition with honest provenance.
 *
 * Paths, in order:
 *   timedtext  — YouTube's public timed-text endpoint, only when it returns real
 *                data. A 0-byte body, 429 or any error marks it unavailable.
 *                No PO token, cookie or challenge solving, ever.
 *   imported   — the user supplies .srt / .vtt / .txt
 *   pasted     — the user pastes plain text; timings are synthesised evenly
 *   description— chapters/title only; the UI labels this permanently
 *
 * No path retries aggressively and nothing here downloads media.
 */

const MAX_TIMEDTEXT_ATTEMPTS = 2;
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
// The watch page's own player response. Its caption URLs do not carry the
// `exp=xpe` flag that now makes the plain timedtext URL return 0 bytes.
const INNERTUBE_CLIENT = { clientName: 'ANDROID', clientVersion: '20.10.38' };

/** Parses SRT, VTT or timestamped text (YouTube copy format) into cues. */
function parseTranscriptText(raw) {
  if (typeof raw !== 'string') return [];
  let text = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!text.trim()) return [];

  const cues = [];
  const blocks = text.split(/\n{2,}/);
  const timeRe = /((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\s*-->\s*((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)/;

  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim());
    if (!lines.length) continue;
    if (/^WEBVTT/i.test(lines[0]) && lines.length === 1) continue;
    const idx = lines.findIndex((l) => timeRe.test(l));
    if (idx === -1) continue;
    const m = lines[idx].match(timeRe);
    const start = cueSeconds(m[1]);
    const end = cueSeconds(m[2]);
    const body = lines.slice(idx + 1).join(' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (!body || end <= start) continue;
    cues.push({ start, end, text: body });
  }

  if (cues.length) return mergeCues(cues);

  // YouTube's "copy transcript" format: "0:12\ntext" pairs with no end times.
  const alt = [];
  const altLines = text.split('\n');
  for (let i = 0; i < altLines.length; i += 1) {
    const line = altLines[i].trim();
    const m = line.match(/^((?:\d{1,2}:)?\d{1,2}:\d{2})(?:\.\d+)?$/);
    if (!m) continue;
    const body = (altLines[i + 1] || '').trim();
    if (!body || /^((?:\d{1,2}:)?\d{1,2}:\d{2})$/.test(body)) continue;
    alt.push({ start: cueSeconds(m[1]), end: 0, text: body.replace(/\s+/g, ' ') });
    i += 1;
  }
  if (alt.length) {
    for (let i = 0; i < alt.length; i += 1) alt[i].end = i + 1 < alt.length ? alt[i + 1].start : alt[i].start + 8;
    return mergeCues(alt);
  }

  // Plain prose: split into sentence-ish chunks so it is still usable.
  const sentences = text.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/).filter((s) => s.length > 2);
  return sentences.map((s, i) => ({ start: i * 6, end: (i + 1) * 6, text: s.trim() }));
}

function cueSeconds(stamp) {
  const clean = stamp.replace(',', '.');
  const bits = clean.split(':');
  const nums = bits.map((n) => Number.parseFloat(n));
  if (nums.some((n) => !Number.isFinite(n))) return NaN;
  if (bits.length === 2) return nums[0] * 60 + nums[1];
  return nums[0] * 3600 + nums[1] * 60 + nums[2];
}

function mergeCues(cues) {
  const sorted = [...cues].sort((a, b) => a.start - b.start);
  return sorted.map((c, i) => {
    const nextStart = i + 1 < sorted.length ? sorted[i + 1].start : c.start + 8;
    const end = c.end && c.end > c.start ? Math.min(c.end, nextStart + 0.001) : nextStart;
    return { start: round(c.start), end: round(Math.max(end, c.start + 0.5)), text: c.text.trim() };
  });
}

function round(n) {
  return Math.round(n * 1000) / 1000;
}

/** Evenly distributes pasted prose across the video duration. */
function synthesiseCues(text, durationSeconds) {
  const sentences = String(text || '')
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!sentences.length) return [];
  const total = Math.max(1, Number(durationSeconds) || sentences.length * 6);
  const per = total / sentences.length;
  return sentences.map((s, i) => ({
    start: round(i * per),
    end: round((i + 1) * per),
    text: s,
  }));
}

function cuesToText(cues) {
  return (cues || []).map((c) => c.text).join(' ');
}

function JSON3ToCues(payload) {
  const events = (payload && payload.events) || [];
  const cues = [];
  for (const ev of events) {
    if (!ev.segs) continue;
    const text = ev.segs.map((s) => s.utf8 || '').join('').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const start = (ev.tStartMs || 0) / 1000;
    const end = start + Math.max(0.5, (ev.dDurationMs || 0) / 1000);
    cues.push({ start: round(start), end: round(end), text });
  }
  return mergeCues(cues);
}

/**
 * Public timed-text probe. Returns { ok, cues } or { ok:false, reason }.
 * Never solves a challenge and never retries more than once.
 */
/** Prefer English, then any manual track, then the first generated one. */
function pickCaptionTrack(tracks) {
  const usable = (tracks || []).filter((t) => t && typeof t.baseUrl === 'string' && !t.baseUrl.includes('exp=xpe'));
  const rank = (t) => (t.languageCode === 'en' ? 0 : 2) + (t.kind === 'asr' ? 1 : 0);
  return usable.sort((a, b) => rank(a) - rank(b))[0] || null;
}

/**
 * Asks the watch page's player endpoint for caption tracks. One watch page GET
 * and one POST, no cookie, proxy or challenge solving. Returns null when the
 * page or the response cannot be used.
 */
async function fetchInnertubeCaptions(videoId, fetchImpl) {
  const page = await fetchImpl(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, {
    headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9' },
    signal: AbortSignal.timeout(15000),
    redirect: 'follow',
  });
  if (page.status === 429) return { rateLimited: true };
  if (!page.ok) return null;
  const html = await page.text();
  const key = (html.match(/"INNERTUBE_API_KEY":\s*"([A-Za-z0-9_-]+)"/) || [])[1];
  if (!key) return null;

  const player = await fetchImpl(`https://www.youtube.com/youtubei/v1/player?key=${key}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9' },
    body: JSON.stringify({ context: { client: INNERTUBE_CLIENT }, videoId }),
    signal: AbortSignal.timeout(15000),
  });
  if (player.status === 429) return { rateLimited: true };
  if (!player.ok) return null;
  const data = await player.json().catch(() => null);
  const tracks = data?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
  return Array.isArray(tracks) ? { tracks } : null;
}

async function fetchTimedText(videoId, fetchImpl = fetch) {
  try {
    const meta = await fetchInnertubeCaptions(videoId, fetchImpl);
    if (meta?.rateLimited) return { ok: false, reason: 'rate-limited' };
    const track = pickCaptionTrack(meta?.tracks);
    if (track) {
      const captionUrl = `${track.baseUrl.replace('&fmt=srv3', '')}&fmt=json3`;
      const res = await fetchImpl(captionUrl, {
        headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9' },
        signal: AbortSignal.timeout(20000),
        redirect: 'follow',
      });
      if (res.status === 429) return { ok: false, reason: 'rate-limited' };
      if (res.ok) {
        const body = await res.text();
        const payload = body.trimStart().startsWith('{') ? (() => { try { return JSON.parse(body); } catch { return null; } })() : null;
        const cues = payload ? JSON3ToCues(payload) : [];
        if (cues.length) return { ok: true, cues };
      }
    }
  } catch {
    // Fall through to the plain timedtext probe below.
  }

  const variants = [
    `https://www.youtube.com/api/timedtext?v=${encodeURIComponent(videoId)}&lang=en&fmt=json3`,
    `https://www.youtube.com/api/timedtext?v=${encodeURIComponent(videoId)}&lang=en&kind=asr&fmt=json3`,
  ].slice(0, MAX_TIMEDTEXT_ATTEMPTS);

  for (const url of variants) {
    try {
      const res = await fetchImpl(url, {
        headers: { 'accept-language': 'en-US,en;q=0.8' },
        signal: AbortSignal.timeout(12000),
        redirect: 'follow',
      });
      if (!res.ok) {
        if (res.status === 429) return { ok: false, reason: 'rate-limited' };
        continue;
      }
      const body = await res.text();
      if (!body.trim()) continue;
      if (body.trimStart().startsWith('{')) {
        const cues = JSON3ToCues(JSON.parse(body));
        if (cues.length) return { ok: true, cues };
      }
      const parsed = parseTranscriptText(body);
      if (parsed.length) return { ok: true, cues: parsed };
      return { ok: false, reason: 'empty' };
    } catch (err) {
      if (err && err.name === 'TimeoutError') return { ok: false, reason: 'timeout' };
    }
  }
  return { ok: false, reason: 'empty' };
}

module.exports = {
  parseTranscriptText,
  synthesiseCues,
  cuesToText,
  JSON3ToCues,
  fetchTimedText,
  pickCaptionTrack,
  cueSeconds,
};
