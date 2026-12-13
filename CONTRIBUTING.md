# Contributing

1. Fork the repository and create a feature branch.
2. Install dependencies with `npm install`.
3. Run `npm test` and `npm run typecheck` before submitting.
4. Keep changes focused; add tests for new behavior.
5. Do not commit generated build artifacts, local databases or secrets.

## Code style

- TypeScript strict mode for the renderer.
- CommonJS for the Electron main process.
- Tests use the Node.js test runner under `tests/`.
