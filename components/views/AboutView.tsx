'use client';

import { useEffect, useState } from 'react';
import { api, isPreview } from '@/lib/api';
import type { AppInfo } from '@/shared/contracts';
import { Badge, Button, Card, Divider, PageHeader } from '../ui';
import { BrandMark, Icon } from '../icons';

export default function AboutView() {
  const [info, setInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    api.app.info().then((result) => {
      if (result.ok) setInfo(result.data);
    });
  }, []);

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-8 flex items-center gap-4">
        <BrandMark size={46} />
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">Studyforge</h1>
          <p className="text-sm text-muted">Local-first learning from public video · v{info?.version || '1.0.0'}</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Badge tone="moss">No account</Badge>
        <Badge tone="moss">No payments</Badge>
        <Badge tone="moss">No telemetry</Badge>
        <Badge>Runs offline after a build</Badge>
      </div>

      <Card className="mt-5 p-7">
        <h2 className="text-lg font-semibold">Independence</h2>
        <p className="mt-2 text-[0.95rem] leading-relaxed text-muted">
          This is an independent, local-first learning tool inspired by publicly observable product mechanics.
          It is not affiliated with CourseIt or any other service. YouTube videos play in YouTube's own player;
          creators retain their views and rights. The app contains no third-party brand assets, marketing copy or
          course catalogue.
        </p>
        <p className="mt-3 text-[0.95rem] leading-relaxed text-muted">
          Product mechanics — timed lessons, a daily plan, timestamped notes, replay-linked quiz explanations — are
          reimplemented from observation. The design language is re-derived from computed values and rebuilt with
          original markup, type and spacing.
        </p>
      </Card>

      <Card className="mt-5 p-7">
        <h2 className="text-lg font-semibold">What it does with a video</h2>
        <ol className="mt-3 space-y-3 text-sm leading-relaxed text-muted">
          <li><span className="font-medium text-ink">1. Resolve.</span> A YouTube link is read for its id and public metadata (title, channel, description, chapters). Playlists are expanded into their public video ids.</li>
          <li><span className="font-medium text-ink">2. Transcript.</span> Public timed captions are requested once. If they are unavailable, the app stops and asks you to import a file, paste text, or build from the description — it never presents description-only content as a transcript.</li>
          <li><span className="font-medium text-ink">3. Segment.</span> An AI model (or, with no provider, a deterministic local segmenter) proposes lesson boundaries over the single video. Ranges are validated and repaired: monotonic, non-overlapping, full coverage, split if too long, merged if too short, snapped to caption cues.</li>
          <li><span className="font-medium text-ink">4. Write.</span> Each lesson's article, concepts, takeaways, FAQ and quiz are generated from that lesson's slice only. A quiz explanation carries a timestamp inside the lesson so a wrong answer can replay the moment.</li>
          <li><span className="font-medium text-ink">5. Plan.</span> Lessons are packed into days sized to your minutes budget. A placement test can skip lessons whose concepts you already know.</li>
        </ol>
        <p className="mt-4 rounded-xl border border-line bg-surface-2 px-4 py-3 text-xs leading-relaxed text-muted">
          No video or audio is downloaded, re-encoded, proxied or stored. A lesson is a pair of timestamps into the
          original video, played by YouTube's own player with start and end values.
        </p>
      </Card>

      <Card className="mt-5 p-7">
        <h2 className="text-lg font-semibold">Your responsibilities</h2>
        <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-muted">
          <li className="flex gap-2.5"><Icon name="check" size={16} className="mt-0.5 shrink-0 text-moss" /> Only import transcripts and material you have the right to use.</li>
          <li className="flex gap-2.5"><Icon name="check" size={16} className="mt-0.5 shrink-0 text-moss" /> Follow YouTube's Terms of Service and the rights of the creators whose videos you study.</li>
          <li className="flex gap-2.5"><Icon name="check" size={16} className="mt-0.5 shrink-0 text-moss" /> Follow your AI provider's terms. You pay for your own requests; requests are sent only when you generate something.</li>
          <li className="flex gap-2.5"><Icon name="check" size={16} className="mt-0.5 shrink-0 text-moss" /> Back up your data. It lives in one folder on this computer and nothing syncs it.</li>
        </ul>
      </Card>

      <Card className="mt-5 p-7">
        <h2 className="text-lg font-semibold">Data & privacy</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          All courses, notes, quizzes and progress are stored in a local SQLite database. There is no telemetry, no
          crash reporting, no analytics, no update ping and no account. The only network destinations are YouTube
          (player, thumbnails, metadata, optional public captions) and the AI endpoint you configure. AI keys are held
          locally, masked in the interface and redacted from logs.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="secondary" icon="data" onClick={() => (window.location.hash = '#/data')}>Manage data</Button>
          <Button variant="ghost" icon="settings" onClick={() => (window.location.hash = '#/settings')}>Settings</Button>
          <Button variant="ghost" icon="folder" onClick={() => void api.app.openDataDir()} disabled={isPreview}>Open data folder</Button>
        </div>
      </Card>

      <Card className="mt-5 p-7">
        <h2 className="text-lg font-semibold">Built with</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Electron with a sandboxed renderer, Next.js static export served over a custom local protocol, React,
          TypeScript, Tailwind CSS and SQLite through Node's built-in driver. No native modules. Fonts: Familjen
          Grotesk, Instrument Sans and JetBrains Mono, vendored locally under the SIL Open Font License.
        </p>
        <Divider className="my-4" />
        <dl className="grid gap-2 text-xs text-muted sm:grid-cols-2">
          <div><dt className="text-ink">Data folder</dt><dd className="break-all font-mono">{info?.dataRoot || '—'}</dd></div>
          <div><dt className="text-ink">Version</dt><dd className="font-mono">{info?.version || '1.0.0'}</dd></div>
        </dl>
        <p className="mt-4 text-[0.7rem] leading-relaxed text-muted">
          This application is provided as-is, without warranty. It is a personal study tool, not a substitute for the
          course or video it helps you work through.
        </p>
      </Card>
    </div>
  );
}
