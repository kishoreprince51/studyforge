# Ollama setup for Studyforge

Studyforge can write lesson articles, quizzes and placement questions with a
model that runs on your own computer. This guide uses Ollama. You do not need
an account, a cloud key or an internet connection for the model after the
first download.

## 1. Install Ollama

1. Open <https://ollama.com/download> and install the Windows build.
2. Start Ollama. On Windows it starts with the tray app. The service listens
   on `http://127.0.0.1:11434`.
3. To check it from a terminal:

   ```text
   curl http://127.0.0.1:11434/api/tags
   ```

   A JSON reply with `"models": [...]` means the service is running.

If the command fails with "connection refused", Ollama is not running. Start
the app again, or run `ollama serve` in a terminal.

## 2. Pull a model

Choose a tag that fits the memory of this computer. Small models are slower to
write long articles, but they need less memory.

```text
ollama pull qwen3:4b
```

Other examples: `qwen2.5-coder:1.5b` (small), `llama3.1:8b` (needs more
memory), `mistral:7b`. The exact tag matters: `qwen3:4b` and `qwen3` are
different names in Ollama.

List the tags you have:

```text
ollama list
```

## 3. Configure Studyforge

1. Open **Settings → AI provider**.
2. Choose **Ollama (local)**.
3. Base URL: `http://127.0.0.1:11434`. A saved `/v1` suffix is removed
   automatically, because Studyforge uses Ollama's native `/api` endpoints.
4. Press **Refresh installed models**. The installed tags appear as buttons.
   Click one, or type the exact tag.
5. Press **Validate model**. Studyforge asks Ollama's `/api/show` endpoint.
6. Press **Test connection**. A short request must return a reply.
7. Set **Request timeout**. A slow model may need 5–10 minutes for a long
   lesson. The default is 3 minutes.

No API key is needed for Ollama.

## 4. Common errors

| Message | Meaning | Action |
| --- | --- | --- |
| Nothing is listening at http://127.0.0.1:11434 | Ollama is not running | Start Ollama, or run `ollama serve` |
| The AI host could not be found | Wrong base URL | Use `http://127.0.0.1:11434` |
| The model "x" is not installed | The tag is missing | Run `ollama pull x` |
| Ollama did not find ... /api/chat | Wrong path in the base URL | Remove `/api` and `/v1`; use the root |
| The AI provider did not answer in time | Model too slow for the timeout | Use a smaller model, a shorter lesson, or a larger timeout |
| HTTP 404 with an OpenAI-compatible URL | Base URL path or model id is wrong | Include `/v1` in the base URL |

## 5. OpenAI-compatible servers

For a server that speaks the OpenAI API (hosted or local), choose
**OpenAI-compatible endpoint**:

- Base URL includes `/v1`, for example `https://api.openai.com/v1` or
  `http://127.0.0.1:1234/v1`.
- Model is the exact id, for example `gpt-4o-mini`.
- Hosted services need an API key. Local servers may accept an empty key.

Studyforge adds `/chat/completions` to the base URL. It does not mix the native
Ollama and OpenAI request formats.

## 6. Measured limits

Generation time depends on the model, the CPU or GPU, and the length of the
lesson slice. During the audit on this machine, `qwen2.5-coder:1.5b` wrote a
quiz for a 4-minute lesson in about 20 seconds. A 14-minute lesson did not
finish within 120 seconds. This is why the timeout is configurable and why the
lesson shows a live stage and a Cancel button. Studyforge does not claim a fixed
completion time for a three-hour course.

A lesson that fails keeps a persistent error on the lesson page. Press
**Retry** after you change the model or the timeout. Retrying does not create a
second quiz or a second article; it replaces the lesson's generation state.
