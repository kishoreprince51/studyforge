# Installer QA Report

## Build under test

- Version: 1.0.1
- Installer: `Studyforge Setup 1.0.1.exe` (148,548,253 bytes)
- Portable: `Studyforge Portable 1.0.1.exe` (132,663,189 bytes)
- SHA-256 (setup): `4d75e6e84d46e5025bb6ee3bfa1027eb76d1d1efc2d96349dadf89a904f8423a`
- SHA-256 (portable): `d0928f01cb511da54038d5bc0be9ddfe855b2a16a66db7ee20dd11ca1ded04f7`

## Automated checks

- `npm run typecheck`: PASS (exit 0).
- `npm test`: PASS (221 pass, 0 fail).
- `npm run test:chaos`: PASS (10 pass, 0 fail).
- `npm run build:web`: PASS.
- `npm run build:installer`: PASS (installer created, nonzero size).
- `npm run build:portable`: PASS (portable created, nonzero size).
- Packaged app smoke test: PASS (`SMOKE_READY`, all 8 migrations applied, `hasApi: true`, `nav: true`, `dark: true`).
- SHA-256 checksums: generated in `release/SHA256SUMS.txt`.
- Packaged resource validation: `out/` static export present; `electron/` main/preload/ipc present; `package.json` version 1.0.1.

## Installer format

Both artifacts are PE32 self-extracting archives (Nullsoft/NSIS). Confirmed via `file`.

## Clean Windows installation test

Status: VERIFICATION PENDING.

No clean Windows VM or isolated environment is available in this workspace. The packaged application (`release/win-unpacked/Studyforge.exe`) was smoke-tested with `STUDYFORGE_SMOKE=1` and passed. A full click-through installation test on a clean Windows machine is required before claiming release success. Procedure:

1. On a clean Windows 10/11 machine, download `Studyforge Setup 1.0.1.exe`.
2. Run the installer; choose a non-default directory.
3. Verify Start Menu and Desktop shortcuts are created.
4. Launch Studyforge; confirm Dashboard/Notes/Settings render.
5. Create a course, generate notes/quiz/summary/flashcards with Ollama.
6. Uninstall via Windows Settings; confirm user data directory is retained.
7. Reinstall; confirm existing data is still present.

## Security audit

`npm audit` reports 16 vulnerabilities (12 moderate, 4 high), all transitive. No safe fix without major upgrades. Deferred per SECURITY.md.

## Limitations

- No code signing: Windows SmartScreen may warn on first run.
- Portable build is a single-file self-extracting executable; first launch extracts to a temp directory.
