# Security Policy

Studyforge is a local-first desktop application. It stores all data under the user's local data directory and does not send telemetry or user data to any remote service. AI features talk only to a locally configured LLM endpoint (default Ollama on 127.0.0.1).

## Reporting a vulnerability

Please report security issues privately to the repository owner. Do not open a public issue for a suspected vulnerability.

## Supported versions

Only the latest release is supported.

## Notes

- Do not commit `.env` files or local databases.
- Electron runs with context isolation, sandbox and no node integration.
- A strict Content Security Policy is applied to all `app://` responses.
