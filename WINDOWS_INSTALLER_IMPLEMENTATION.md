# Windows Installer Implementation

## Overview

StudyForge is packaged as a fully standalone Windows desktop application using Electron and electron-builder with the NSIS target. No developer tools are required on the end-user machine.

## Architecture

- Renderer: Next.js 15 static export (`output: 'export'`), served from disk via a custom `app://` protocol.
- Main process: Electron 37, Node 22 (bundled with Electron).
- Database: `node:sqlite` (built into Node, no native module rebuild).
- AI: local Ollama over HTTP.

## Packaging configuration

`package.json` `build` field:

- `appId`: `local.studyforge.desktop`
- `productName`: `Studyforge`
- `directories.output`: `release`
- `directories.buildResources`: `build`
- `files`: `electron/**/*`, `out/**/*`, `package.json` (no source maps)
- `win.target`: `nsis` (x64) and `portable` (x64)
- `win.icon`: `build/icon.ico`
- `nsis.oneClick`: false (wizard with directory selection)
- `nsis.allowToChangeInstallationDirectory`: true
- `nsis.createDesktopShortcut`: true
- `nsis.createStartMenuShortcut`: true
- `nsis.deleteAppDataOnUninstall`: false
- `nsis.artifactName`: `${productName} Setup ${version}.${ext}`
- `portable.artifactName`: `${productName} Portable ${version}.${ext}`

## Data persistence

All user data lives under `app.getPath('userData')/data` (see `electron/lib/env.js`). The installer never touches this directory. Upgrades and uninstalls preserve data.

## Build command

```bash
npm run build:installer
```

Expected output: `release/StudyForge-Setup-{version}-x64.exe`

## Verification

- `npm run typecheck` passed.
- `npm test` passed (221 tests).
- `npm run test:chaos` passed (10 tests).
- `npm run build:web` passed.
- `npm run build:installer` produced `release/Studyforge Setup 1.0.1.exe` (148,548,253 bytes).
- `npm run build:portable` produced `release/Studyforge Portable 1.0.1.exe` (132,663,189 bytes).
- Packaged app smoke test passed: all 8 DB migrations applied, `SMOKE_READY`, `hasApi: true`, `nav: true`.
- SHA-256 checksums written to `release/SHA256SUMS.txt`.

## Known limitations

- No code signing certificate; Windows SmartScreen may warn on first run.
- NSIS installer is not a single-file portable; use the portable artifact for no-install usage.
