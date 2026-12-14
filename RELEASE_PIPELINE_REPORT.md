# Release Pipeline Report

## Workflow

File: `.github/workflows/release.yml`

Triggers:
- Push of a tag matching `v*`.
- Manual `workflow_dispatch` with an optional version input.

## Steps

1. Checkout repository.
2. Setup Node.js 22 with npm cache.
3. `npm ci`.
4. `npm run typecheck`.
5. `npm test`.
6. `npm run test:chaos`.
7. `npm audit --audit-level=high` (non-blocking).
8. `npm run build:web`.
9. `npm run build:all` (NSIS + portable).
10. `npm run release:checksums`.
11. Verify installer artifacts exist and are non-empty.
12. Create GitHub Release with `softprops/action-gh-release@v2`, attaching:
    - `release/Studyforge Setup *.exe`
    - `release/Studyforge Portable *.exe`
    - `release/SHA256SUMS.txt`
    - Auto-generated release notes.

## Permissions

- `contents: write` only.
- Uses the automatically provided `GITHUB_TOKEN`. No personal access tokens are stored.

## npm scripts

- `build:web`: `next build`
- `build:installer`: `npm run build:web && electron-builder --win nsis`
- `build:portable`: `npm run build:web && electron-builder --win portable`
- `build:all`: `npm run build:web && electron-builder --win`
- `build:dir`: `npm run build:web && electron-builder --win --dir`
- `release:checksums`: `node scripts/checksums.cjs`

## Developer flow

```bash
git clone https://github.com/kishoreprince51/studyforge.git
cd studyforge
npm ci
npm run build:installer
```

Output: `release/StudyForge-Setup-{version}-x64.exe`

## Release assets (v1.0.1)

- `Studyforge Setup 1.0.1.exe` (148,548,253 bytes)
- `Studyforge Portable 1.0.1.exe` (132,663,189 bytes)
- `SHA256SUMS.txt`
- Release notes (auto-generated)

## Status

- Workflow file created.
- Not yet executed on GitHub Actions (requires a tag push or manual dispatch by the repository owner).
- Local build verified (see INSTALLER_QA_REPORT.md).
