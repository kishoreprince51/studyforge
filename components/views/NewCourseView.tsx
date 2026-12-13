'use client';

import { useEffect, useState } from 'react';
import { api, errorMessage, isPreview } from '@/lib/api';
import { useToast } from '../Toast';
import { durationLabel } from '@/lib/format';
import type { Inspection, SettingsInfo } from '@/shared/contracts';
import { Badge, Button, Card, ErrorNote, Field, PageHeader, Select, Spinner } from '../ui';
import { Icon } from '../icons';

export default function NewCourseView() {
  const { push } = useToast();
  const [url, setUrl] = useState('');
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [minutes, setMinutes] = useState(30);
  const [generateNotes, setGenerateNotes] = useState(true);
  const [settings, setSettings] = useState<SettingsInfo | null>(null);

  useEffect(() => {
    api.settings.get().then((result) => {
      if (result.ok) {
        setSettings(result.data);
        setMinutes(result.data.defaultMinutesPerDay || 30);
      }
    });
  }, []);

  const aiReady = Boolean(settings && settings.ai.provider !== 'none' && settings.ai.model);

  const inspect = async () => {
    setError('');
    setInspection(null);
    if (!url.trim()) {
      setError('Paste a YouTube video or playlist link first.');
      return;
    }
    setInspecting(true);
    try {
      const result = await api.source.inspect(url.trim());
      if (!result.ok) throw new Error(result.error.message);
      setInspection(result.data);
      if (!result.data.video && !result.data.playlist) setError('That link did not resolve to a video or playlist.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setInspecting(false);
    }
  };

  const create = async () => {
    setError('');
    setCreating(true);
    try {
      const result = await api.courses.createFromSource({ url: url.trim(), minutesPerDay: minutes, generateNotes: aiReady ? generateNotes : false });
      if (!result.ok) throw new Error(result.error.message);
      push('Course created. Building lessons now.', 'success');
      window.location.hash = `#/course/${result.data.courseId}`;
    } catch (err) {
      setError(errorMessage(err));
      setCreating(false);
    }
  };

  const video = inspection?.video;
  const playlist = inspection?.playlist;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="New course"
        title="Turn a video into a course"
        description="Paste a YouTube link. Studyforge reads public metadata and captions; the video itself always plays on YouTube."
        action={<Button variant="ghost" icon="arrowLeft" onClick={() => (window.location.hash = '#/')}>Back</Button>}
      />

      <Card className="p-6 md:p-8">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="flex-1">
            <label className="label" htmlFor="source-url">YouTube link</label>
            <input
              id="source-url"
              className="input font-mono text-[0.82rem]"
              placeholder="https://www.youtube.com/watch?v=…"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void inspect();
              }}
              spellCheck={false}
            />
          </div>
          <div className="flex items-end">
            <Button variant="secondary" onClick={inspect} loading={inspecting} icon="search" className="h-[42px]">
              Inspect
            </Button>
          </div>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-muted">
          Works with watch links, youtu.be, Shorts, live, embeds, and playlists. No downloads, no re-hosting.
        </p>

        {error ? <div className="mt-4"><ErrorNote message={error} /></div> : null}

        {inspecting ? <div className="mt-6 border-t border-line pt-5"><Spinner label="Reading YouTube metadata" /></div> : null}

        {video ? (
          <div className="mt-6 animate-rise border-t border-line pt-6">
            <div className="flex flex-col gap-5 sm:flex-row">
              <div className="w-full shrink-0 overflow-hidden rounded-2xl bg-surface-2 sm:w-56">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={video.thumbnail || `https://i.ytimg.com/vi/${video.youtubeId}/hqdefault.jpg`} alt="" className="aspect-video w-full object-cover" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone="moss">Video</Badge>
                  {video.durationSeconds ? <Badge>{durationLabel(video.durationSeconds)}</Badge> : <Badge tone="warn">Duration unknown</Badge>}
                  {video.chapters.length ? <Badge>{video.chapters.length} chapter hints</Badge> : null}
                </div>
                <h2 className="mt-2.5 text-lg font-semibold leading-snug">{video.title}</h2>
                <p className="mt-1 text-xs text-muted">{video.channel || 'YouTube'} · {video.youtubeId}</p>
                {video.description ? <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-muted">{video.description}</p> : null}
              </div>
            </div>
          </div>
        ) : null}

        {playlist ? (
          <div className="mt-6 animate-rise border-t border-line pt-6">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone="moss">Playlist</Badge>
              <Badge>{playlist.videoIds.length} videos</Badge>
            </div>
            <h2 className="mt-2.5 text-lg font-semibold leading-snug">{playlist.title}</h2>
            <p className="mt-1 text-xs text-muted">Each video becomes its own set of timed lessons inside one course.</p>
            <p className="mt-2 line-clamp-2 font-mono text-[0.7rem] text-muted">{playlist.videoIds.join(' · ')}</p>
          </div>
        ) : null}

        {(video || playlist) ? (
          <div className="mt-6 border-t border-line pt-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Study minutes per day" hint="Used to pack lessons into days. You can repack later.">
                <Select value={minutes} onChange={(event) => setMinutes(Number(event.target.value))}>
                  {[15, 20, 25, 30, 45, 60, 90].map((value) => (
                    <option key={value} value={value}>{value} minutes</option>
                  ))}
                </Select>
              </Field>
              <div className="flex flex-col justify-end">
                {aiReady ? (
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-line px-3.5 py-2.5 text-sm">
                    <input type="checkbox" checked={generateNotes} onChange={(event) => setGenerateNotes(event.target.checked)} className="accent-[var(--moss)]" />
                    Write study notes with AI after segmenting
                  </label>
                ) : (
                  <div className="rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-xs leading-relaxed text-muted">
                    No AI provider configured. Lessons will be segmented locally from chapters and transcript cues; notes and quizzes stay off until you add one in Settings.
                  </div>
                )}
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Button onClick={create} loading={creating} icon="sparkles">
                Create and build
              </Button>
              <span className="text-xs text-muted">
                {isPreview
                  ? 'This browser preview reads metadata only. Run the desktop app to build and save the course.'
                  : 'You can cancel the build at any point; finished lessons are kept.'}
              </span>
            </div>
          </div>
        ) : null}
      </Card>

      <div className="mt-5 rounded-card border border-line bg-surface-2 p-5">
        <div className="flex items-start gap-3">
          <Icon name="shield" size={18} className="mt-0.5 text-moss" />
          <div className="text-xs leading-relaxed text-muted">
            <p className="font-medium text-ink">Only add material you have the right to study.</p>
            <p className="mt-1">
              Playback stays in YouTube's own player, so creators keep their views. Studyforge stores text and timestamps only —
              never video or audio. Transcripts you import remain your responsibility.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
