'use client';

import { useEffect, useState } from 'react';
import { api, errorMessage, isPreview } from '@/lib/api';
import { useApiData } from '@/lib/hooks';
import { bytes, shortDate } from '@/lib/format';
import type { AppInfo, BackupInfo, Course, Stats } from '@/shared/contracts';
import { useToast } from '../Toast';
import { Badge, Button, Card, Divider, Modal, PageHeader, Select, Spinner, Stat } from '../ui';
import { Icon } from '../icons';

export default function DataView() {
  const { push } = useToast();
  const stats = useApiData<Stats>(() => api.data.stats(), []);
  const backups = useApiData<BackupInfo[]>(() => api.data.backups(), []);
  const courses = useApiData<Course[]>(() => api.courses.list(), []);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [integrity, setIntegrity] = useState<{ ok: boolean; result: string[] } | null>(null);
  const [busy, setBusy] = useState('');
  const [staging, setStaging] = useState('');
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [exportCourse, setExportCourse] = useState('');
  const [exportFormat, setExportFormat] = useState<'md' | 'docx' | 'pdf'>('md');

  useEffect(() => {
    api.app.info().then((result) => {
      if (result.ok) setInfo(result.data);
    });
  }, []);

  useEffect(() => {
    if (!exportCourse && courses.data?.length) setExportCourse(courses.data[0].id);
  }, [courses.data, exportCourse]);

  const check = async () => {
    setBusy('integrity');
    const response = await api.data.integrity();
    setBusy('');
    if (response.ok) setIntegrity({ ok: response.data.ok, result: response.data.result });
    else push(response.error.message, 'error');
  };

  const backup = async () => {
    setBusy('backup');
    try {
      const response = await api.data.backup();
      if (!response.ok) throw new Error(response.error.message);
      push(`Backup written: ${response.data.path}`, 'success');
      backups.reload();
    } catch (err) {
      push(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  };

  const restore = async () => {
    setBusy('restore');
    try {
      const response = await api.data.restore();
      if (!response.ok) throw new Error(response.error.message);
      if (response.data.cancelled) return;
      if (response.data.staging) {
        setStaging(response.data.staging);
        setConfirmRestore(true);
      }
    } catch (err) {
      push(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  };

  const applyRestore = async () => {
    setBusy('apply');
    try {
      const response = await api.data.applyRestore(staging);
      if (!response.ok) throw new Error(response.error.message);
      push('Restore applied. The app is restarting.', 'success');
    } catch (err) {
      push(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  };

  const runExport = async () => {
    setBusy('export');
    try {
      const response = await api.data.exportNotes({ courseId: exportCourse, format: exportFormat });
      if (!response.ok) throw new Error(response.error.message);
      if (!response.data.cancelled) push(`Exported to ${response.data.path}`, 'success');
    } catch (err) {
      push(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        eyebrow="Data & privacy"
        title="Your data, on this computer"
        description="One SQLite database, one folder. Export it, back it up, restore it or delete it. Nothing is uploaded."
        action={<Button variant="secondary" icon="folder" onClick={() => void api.app.openDataDir()} disabled={isPreview}>Open folder</Button>}
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Courses" value={stats.data?.courses ?? '—'} />
        <Stat label="Lessons" value={stats.data?.lessons ?? '—'} />
        <Stat label="Notes" value={stats.data?.notes ?? '—'} />
        <Stat label="Quiz attempts" value={stats.data?.attempts ?? '—'} />
      </div>

      <Card className="mt-5 p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Database integrity</h2>
            <p className="mt-1 text-sm text-muted">Runs SQLite's own <span className="font-mono text-[0.8em]">PRAGMA integrity_check</span> and foreign-key check.</p>
          </div>
          <Button variant="secondary" icon="shield" onClick={check} loading={busy === 'integrity'}>Check now</Button>
        </div>
        {integrity ? (
          <div className="mt-4 rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm">
            <Badge tone={integrity.ok ? 'moss' : 'danger'}>{integrity.ok ? 'Healthy' : 'Problems found'}</Badge>
            <pre className="mt-2 overflow-auto font-mono text-[0.7rem] text-muted">{integrity.result.join('\n')}</pre>
          </div>
        ) : null}
        {info ? (
          <p className="mt-4 break-all font-mono text-[0.68rem] leading-relaxed text-muted">{info.dbPath}</p>
        ) : null}
      </Card>

      <Card className="mt-5 p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Backups</h2>
            <p className="mt-1 text-sm text-muted">A consistent SQLite snapshot inside a zip archive. Restore validates it before replacing anything.</p>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" icon="download" onClick={backup} loading={busy === 'backup'} disabled={isPreview}>Back up now</Button>
            <Button variant="ghost" icon="upload" onClick={restore} loading={busy === 'restore'} disabled={isPreview}>Restore</Button>
          </div>
        </div>
        {backups.data?.length ? (
          <ul className="mt-4 divide-y divide-line">
            {backups.data.map((entry) => (
              <li key={entry.id} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
                <Icon name="file" size={15} className="text-muted" />
                <span className="break-all font-mono text-[0.7rem]">{entry.path}</span>
                <span className="ml-auto text-[0.7rem] text-muted">{bytes(entry.sizeBytes)} · {shortDate(entry.createdAt)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-xs text-muted">No backups yet. A backup is written to the backups folder inside your data directory.</p>
        )}
      </Card>

      <Card className="mt-5 p-6">
        <h2 className="text-lg font-semibold">Move a course</h2>
        <p className="mt-1 text-sm text-muted">Course exports include lessons, notes, transcripts and structure. They do not include video files, because there are none.</p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Select className="sm:w-72" value={exportCourse} onChange={(event) => setExportCourse(event.target.value)}>
            {(courses.data || []).map((course) => (
              <option key={course.id} value={course.id}>{course.title}</option>
            ))}
          </Select>
          <Button
            variant="secondary"
            icon="download"
            disabled={!exportCourse || isPreview}
            onClick={async () => {
              setBusy('course');
              try {
                const response = await api.data.exportCourse(exportCourse);
                if (!response.ok) throw new Error(response.error.message);
                if (!response.data.cancelled) push(`Course exported to ${response.data.path}`, 'success');
              } catch (err) {
                push(errorMessage(err), 'error');
              } finally {
                setBusy('');
              }
            }}
          >
            Export course
          </Button>
          <Button
            variant="ghost"
            icon="upload"
            disabled={isPreview}
            onClick={async () => {
              setBusy('import');
              try {
                const response = await api.data.importCourse();
                if (!response.ok) throw new Error(response.error.message);
                if (response.data.courseId) {
                  push('Course imported.', 'success');
                  window.location.hash = `#/course/${response.data.courseId}`;
                }
              } catch (err) {
                push(errorMessage(err), 'error');
              } finally {
                setBusy('');
              }
            }}
          >
            Import course
          </Button>
        </div>

        <Divider className="my-5" />
        <h3 className="text-sm font-semibold">Export study notes</h3>
        <p className="mt-1 text-xs text-muted">Markdown, Word (.docx) or PDF with selectable text.</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Select className="sm:w-72" value={exportCourse} onChange={(event) => setExportCourse(event.target.value)}>
            {(courses.data || []).map((course) => (
              <option key={course.id} value={course.id}>{course.title}</option>
            ))}
          </Select>
          <Select className="w-28" value={exportFormat} onChange={(event) => setExportFormat(event.target.value as 'md' | 'docx' | 'pdf')}>
            <option value="md">Markdown</option>
            <option value="docx">Word</option>
            <option value="pdf">PDF</option>
          </Select>
          <Button variant="secondary" icon="download" onClick={runExport} loading={busy === 'export'} disabled={!exportCourse || isPreview}>Export</Button>
        </div>
      </Card>

      <Card className="mt-5 p-6">
        <h2 className="text-lg font-semibold">Network calls</h2>
        <ul className="mt-3 space-y-2 text-sm text-muted">
          {[
            ['YouTube player', 'When you play a lesson, inside YouTube\'s own iframe.'],
            ['i.ytimg.com', 'Video thumbnails.'],
            ['www.youtube.com', 'oEmbed metadata, playlist expansion and optional public captions.'],
            ['Your AI endpoint', 'Only when you generate something, and only the text for that lesson.'],
          ].map(([host, reason]) => (
            <li key={host} className="flex flex-wrap gap-x-2">
              <span className="font-mono text-[0.72rem] text-ink">{host}</span>
              <span className="text-xs">— {reason}</span>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs leading-relaxed text-muted">
          There is no analytics, crash reporting, update ping, account check or advertising call. Blocking the network
          after a course is built leaves everything except video playback and new AI generation working.
        </p>
      </Card>

      <Modal
        open={confirmRestore}
        onClose={() => setConfirmRestore(false)}
        title="Replace local data with this backup?"
        description="The current database will be replaced by the backup and the app will restart. Export your current data first if you might want it back."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmRestore(false)}>Cancel</Button>
            <Button variant="danger" onClick={applyRestore} loading={busy === 'apply'}>Restore and restart</Button>
          </>
        }
      />

      {!info ? <div className="mt-5"><Spinner label="Reading app information" /></div> : null}
    </div>
  );
}
