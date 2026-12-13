'use strict';
/**
 * Work-product export: Markdown, DOCX (OOXML via fflate) and PDF (hidden
 * BrowserWindow + printToPDF). Backup/restore uses SQLite's own VACUUM INTO
 * snapshot so the archive is consistent while the app is running.
 */

const fs = require('node:fs');
const path = require('node:path');
const { zipSync, unzipSync, strToU8 } = require('fflate');
const repo = require('./repo');
const { createLogger } = require('./log');

const log = createLogger('export');

function safeName(value) {
  return String(value || 'export').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 90) || 'export';
}

function stamp() {
  return new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
}

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildMarkdown(db, courseId, lessonId) {
  const course = repo.getCourse(db, courseId);
  if (!course) throw Object.assign(new Error('Course not found.'), { code: 'DB_ERROR' });
  const notes = repo.listNotes(db, { courseId });
  const lessons = lessonId ? course.lessons.filter((l) => l.id === lessonId) : course.lessons;
  const descriptionOnly = Boolean(course.videos?.length) && course.videos.every((v) => v.transcriptStatus === 'unavailable');
  const lines = [`# ${course.title}`, '', course.description || '', ''];
  if (descriptionOnly) {
    lines.push('> **Description only — not transcript-derived.** This course was built from the video description and chapters, not from captions.', '');
  }
  for (const lesson of lessons) {
    lines.push(`## ${lesson.title}`, '');
    lines.push(`> ${lesson.summary}`, '');
    lines.push(`_${clock(lesson.startSeconds)} – ${clock(lesson.endSeconds)} · ${Math.round(lesson.durationSeconds / 60)} min_`, '');
    if (lesson.notesMd) lines.push(lesson.notesMd, '');
    if (lesson.revisionMd) lines.push('**Revision**', '', lesson.revisionMd, '');
    if (lesson.takeaways?.length) lines.push('**Takeaways**', '', ...lesson.takeaways.map((t) => `- ${t}`), '');
    if (lesson.faq?.length) {
      lines.push('**FAQ**', '');
      for (const f of lesson.faq) lines.push(`**Q:** ${f.q}`, '', `**A:** ${f.a}`, '');
    }
    const own = notes.filter((n) => n.lessonId === lesson.id);
    if (own.length) {
      lines.push('**My notes**', '');
      for (const n of own) lines.push(`- ${n.timestampSeconds != null ? `[${clock(n.timestampSeconds)}] ` : ''}${n.body}`, '');
    }
  }
  if (!lessonId) {
    const courseNotes = notes.filter((n) => !n.lessonId);
    if (courseNotes.length) {
      lines.push('## General notes', '');
      courseNotes.forEach((n) => lines.push(`- ${n.body}`));
      lines.push('');
    }
  }
  lines.push('---', `Exported from Studyforge on ${new Date().toLocaleString()}.`);
  return lines.join('\n');
}

function clock(total) {
  const s = Math.max(0, Math.round(Number(total) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

/* --------------------------------- DOCX ---------------------------------- */

function markdownToParagraphs(markdown) {
  const out = [];
  let inCode = false;
  for (const rawLine of String(markdown).split(/\r?\n/)) {
    const line = rawLine.replace(/\t/g, '    ');
    if (/^```/.test(line)) {
      inCode = !inCode;
      continue;
    }
    if (!line.trim()) {
      out.push({ text: '', style: 'Normal' });
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      out.push({ text: heading[2], style: `Heading${heading[1].length}` });
      continue;
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      out.push({ text: `• ${line.replace(/^\s*[-*+]\s+/, '')}`, style: 'ListParagraph' });
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      out.push({ text: line.replace(/^\s*/, ''), style: 'ListParagraph' });
      continue;
    }
    if (/^>\s?/.test(line)) {
      out.push({ text: line.replace(/^>\s?/, ''), style: 'Quote' });
      continue;
    }
    out.push({ text: line.replace(/\*\*(.*?)\*\*/g, '$1').replace(/_(.*?)_/g, '$1').replace(/`(.*?)`/g, '$1'), style: inCode ? 'Code' : 'Normal' });
  }
  return out;
}

function docxParagraph({ text, style }) {
  const runProps = style === 'Code' ? '<w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/></w:rPr>' : '';
  return `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr><w:r>${runProps}<w:t xml:space="preserve">${xmlEscape(text)}</w:t></w:r></w:p>`;
}

function buildDocx(markdown) {
  const body = markdownToParagraphs(markdown).map(docxParagraph).join('');
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="40"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="30"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="heading 4"/><w:basedOn w:val="Normal"/><w:rPr><w:b/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/></w:pPr><w:rPr><w:i/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="20"/></w:rPr></w:style>
</w:styles>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;
  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;
  return Buffer.from(
    zipSync({
      '[Content_Types].xml': strToU8(contentTypes),
      '_rels/.rels': strToU8(rels),
      'word/document.xml': strToU8(documentXml),
      'word/styles.xml': strToU8(stylesXml),
      'word/_rels/document.xml.rels': strToU8(docRels),
    }),
  );
}

/* ---------------------------------- PDF ---------------------------------- */

function markdownToHtml(markdown, title) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const lines = String(markdown).split(/\r?\n/);
  const html = [];
  let inList = false;
  let inCode = false;
  const closeList = () => {
    if (inList) {
      html.push('</ul>');
      inList = false;
    }
  };
  for (const line of lines) {
    if (/^```/.test(line)) {
      closeList();
      html.push(inCode ? '</pre>' : '<pre>');
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      html.push(esc(line));
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      closeList();
      html.push(`<h${h[1].length}>${esc(h[2])}</h${h[1].length}>`);
      continue;
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      if (!inList) {
        html.push('<ul>');
        inList = true;
      }
      html.push(`<li>${esc(line.replace(/^\s*[-*+]\s+/, ''))}</li>`);
      continue;
    }
    closeList();
    if (!line.trim()) {
      html.push('');
      continue;
    }
    if (/^>\s?/.test(line)) {
      html.push(`<blockquote>${esc(line.replace(/^>\s?/, ''))}</blockquote>`);
      continue;
    }
    html.push(`<p>${esc(line).replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>').replace(/`(.*?)`/g, '<code>$1</code>')}</p>`);
  }
  closeList();
  if (inCode) html.push('</pre>');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
@page { margin: 20mm 18mm; }
body { font-family: Georgia, 'Times New Roman', serif; color: #14180f; font-size: 11.5pt; line-height: 1.55; }
h1 { font-size: 26pt; margin: 0 0 12pt; } h2 { font-size: 17pt; margin: 22pt 0 6pt; border-bottom: 1px solid #d9dccd; padding-bottom: 4pt; }
h3 { font-size: 13.5pt; margin: 16pt 0 4pt; } h4 { font-size: 12pt; }
p { margin: 0 0 8pt; } ul { margin: 0 0 8pt 16pt; padding: 0; } li { margin-bottom: 3pt; }
blockquote { margin: 0 0 10pt; padding: 6pt 10pt; border-left: 3px solid #4b5e1e; background: #f4f6ec; font-style: italic; }
code { font-family: Consolas, monospace; font-size: 10pt; background: #f1f3ea; padding: 1pt 3pt; }
pre { font-family: Consolas, monospace; font-size: 9.5pt; background: #f4f6ec; padding: 10pt; white-space: pre-wrap; page-break-inside: avoid; }
</style></head><body>${html.join('\n')}</body></html>`;
}

/** Rendered by the caller with a hidden BrowserWindow so it can be awaited. */
async function renderPdf(html, BrowserWindow) {
  const win = new BrowserWindow({
    show: false,
    webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  try {
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    return await win.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { top: 0.8, bottom: 0.8, left: 0.7, right: 0.7 },
    });
  } finally {
    win.destroy();
  }
}

/* -------------------------------- backup --------------------------------- */

function createBackup(db, paths) {
  const targetDir = paths.backups;
  fs.mkdirSync(targetDir, { recursive: true });
  const base = `studyforge-backup-${stamp()}`;
  const snapshot = path.join(targetDir, `${base}.db`);
  db.snapshotTo(snapshot);
  const integrity = db.checkIntegrity();
  if (!integrity.ok) {
    fs.rmSync(snapshot, { force: true });
    throw Object.assign(new Error('The database failed its integrity check, so no backup was written.'), { code: 'BACKUP_CORRUPT' });
  }
  const manifest = {
    format: 'studyforge.backup',
    version: 1,
    schemaVersion: db.get('SELECT MAX(version) AS v FROM schema_migrations')?.v || 0,
    createdAt: new Date().toISOString(),
    dbFile: `${base}.db`,
    courses: db.get('SELECT COUNT(*) AS n FROM courses')?.n || 0,
    lessons: db.get('SELECT COUNT(*) AS n FROM lessons')?.n || 0,
    integrity: integrity.result,
  };
  const zipPath = path.join(targetDir, `${base}.zip`);
  const zipped = zipSync({
    [manifest.dbFile]: new Uint8Array(fs.readFileSync(snapshot)),
    'manifest.json': strToU8(JSON.stringify(manifest, null, 2)),
  });
  fs.writeFileSync(zipPath, Buffer.from(zipped));
  fs.rmSync(snapshot, { force: true });
  const size = fs.statSync(zipPath).size;
  db.run('INSERT INTO backups (id, file_path, kind, size_bytes, created_at) VALUES (?, ?, ?, ?, ?)', repo.uid('bak'), zipPath, 'manual', size, repo.now());
  return { path: zipPath, sizeBytes: size, manifest };
}

/**
 * Restores into a staging file and validates it before the caller replaces the
 * live database. A corrupt archive leaves the current data untouched.
 */
function restoreBackup(db, archivePath, paths) {
  if (!fs.existsSync(archivePath)) throw Object.assign(new Error('That backup file does not exist.'), { code: 'BACKUP_CORRUPT' });
  let files;
  try {
    files = unzipSync(new Uint8Array(fs.readFileSync(archivePath)));
  } catch {
    throw Object.assign(new Error('That file is not a readable backup archive.'), { code: 'BACKUP_CORRUPT' });
  }
  const manifestBytes = files['manifest.json'];
  if (!manifestBytes) throw Object.assign(new Error('The backup has no manifest.'), { code: 'BACKUP_CORRUPT' });
  let manifest;
  try {
    manifest = JSON.parse(Buffer.from(manifestBytes).toString('utf8'));
  } catch {
    throw Object.assign(new Error('The backup manifest is unreadable.'), { code: 'BACKUP_CORRUPT' });
  }
  if (manifest.format !== 'studyforge.backup') throw Object.assign(new Error('This is not a Studyforge backup.'), { code: 'BACKUP_CORRUPT' });
  const currentSchema = db.get('SELECT MAX(version) AS v FROM schema_migrations')?.v || 0;
  if (Number(manifest.schemaVersion || 0) > currentSchema) {
    throw Object.assign(
      new Error(`This backup needs a newer app version (schema ${manifest.schemaVersion}; this app supports ${currentSchema}).`),
      { code: 'MIGRATION_REQUIRED' },
    );
  }
  const dbBytes = files[manifest.dbFile];
  if (!dbBytes) throw Object.assign(new Error('The backup does not contain its database.'), { code: 'BACKUP_CORRUPT' });

  const staging = path.join(paths.root, `restore-${Date.now()}.db`);
  fs.writeFileSync(staging, Buffer.from(dbBytes));

  // Validate with a throwaway connection before touching live data.
  const { DatabaseSync } = require('node:sqlite');
  let check;
  try {
    const probe = new DatabaseSync(staging, { readOnly: true });
    check = probe.prepare('PRAGMA integrity_check').all().map((r) => Object.values(r)[0]);
    probe.close();
  } catch (err) {
    fs.rmSync(staging, { force: true });
    throw Object.assign(new Error(`The backup database could not be opened: ${err.message}`), { code: 'BACKUP_CORRUPT' });
  }
  if (!(check.length === 1 && check[0] === 'ok')) {
    fs.rmSync(staging, { force: true });
    throw Object.assign(new Error('The backup database failed its integrity check.'), { code: 'BACKUP_CORRUPT' });
  }
  return { staging, manifest, check };
}

function backupPathFromName(paths, name) {
  return path.join(paths.backups, safeName(name));
}

module.exports = {
  buildMarkdown,
  buildDocx,
  buildHtml: markdownToHtml,
  renderPdf,
  createBackup,
  restoreBackup,
  safeName,
  stamp,
  clock,
  xmlEscape,
  markdownToHtml,
  backupPathFromName,
};
