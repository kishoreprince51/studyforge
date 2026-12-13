'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage, isPreview } from '@/lib/api';
import type { OllamaModel, SettingsInfo } from '@/shared/contracts';
import { useToast } from '../Toast';
import { Badge, Button, Card, Divider, Field, PageHeader, Select, Spinner, TextInput } from '../ui';
import { Icon } from '../icons';

type Theme = 'light' | 'dark' | 'system';

const TIMEOUT_OPTIONS = [
  { value: 60000, label: '60 seconds' },
  { value: 120000, label: '2 minutes' },
  { value: 180000, label: '3 minutes' },
  { value: 300000, label: '5 minutes' },
  { value: 600000, label: '10 minutes' },
];

export default function SettingsView({ theme, onTheme }: { theme: Theme; onTheme: (theme: Theme) => void }) {
  const { push } = useToast();
  const [settings, setSettings] = useState<SettingsInfo | null>(null);
  const [provider, setProvider] = useState('none');
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [timeoutMs, setTimeoutMs] = useState(180000);
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState('');
  const [logs, setLogs] = useState<Record<string, unknown>[] | null>(null);
  const [models, setModels] = useState<OllamaModel[] | null>(null);
  const [modelError, setModelError] = useState('');
  const [modelStatus, setModelStatus] = useState('');
  const [savedAt, setSavedAt] = useState('');

  useEffect(() => {
    api.settings.get().then((result) => {
      if (!result.ok) return;
      setSettings(result.data);
      setProvider(result.data.ai.provider);
      setBaseUrl(result.data.ai.baseUrl);
      setModel(result.data.ai.model);
      setTimeoutMs(result.data.ai.timeoutMs || 180000);
    });
  }, []);

  useEffect(() => {
    if (provider === 'ollama' && !baseUrl) setBaseUrl('http://127.0.0.1:11434');
    if (provider === 'openai-compatible' && (!baseUrl || baseUrl.includes('11434'))) setBaseUrl('https://api.openai.com/v1');
  }, [provider, baseUrl]);

  const loadModels = useCallback(async (quiet = false) => {
    setBusy('models');
    setModelError('');
    setModelStatus('');
    try {
      const response = await api.ai.models(baseUrl.trim() || 'http://127.0.0.1:11434');
      if (!response.ok) throw new Error(response.error.message);
      setModels(response.data.models);
      setModelStatus(
        response.data.models.length
          ? `${response.data.models.length} installed model${response.data.models.length === 1 ? '' : 's'} at ${response.data.baseUrl}.`
          : `Ollama answered at ${response.data.baseUrl}, but no models are installed. Run: ollama pull qwen3:4b`,
      );
      if (!quiet) push(response.data.models.length ? 'Installed models refreshed.' : 'Ollama is running, but it has no models yet.', 'info');
    } catch (err) {
      setModels(null);
      setModelError(errorMessage(err));
      if (!quiet) push(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  }, [push]);

  useEffect(() => {
    if (provider === 'ollama' && models === null && !modelError && !isPreview) void loadModels(true);
    // Only probe once per provider switch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider]);

  const saveAI = async () => {
    setBusy('save');
    try {
      const response = await api.settings.setAI({ provider, baseUrl: baseUrl.trim(), model: model.trim(), apiKey: apiKey.trim() || undefined, timeoutMs });
      if (!response.ok) throw new Error(response.error.message);
      setSettings((current) => (current ? { ...current, ai: response.data } : current));
      setBaseUrl(response.data.baseUrl);
      setModel(response.data.model);
      setApiKey('');
      setSavedAt(new Date().toLocaleTimeString());
      push('AI settings saved locally.', 'success');
    } catch (err) {
      push(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  };

  const validateModel = async () => {
    if (!model.trim()) {
      push('Type or choose a model tag first.', 'error');
      return;
    }
    setBusy('validate');
    try {
      const response = await api.ai.validateModel(model.trim(), baseUrl.trim() || 'http://127.0.0.1:11434');
      if (!response.ok) throw new Error(response.error.message);
      setModelStatus(`Ollama confirmed the model "${response.data.model}".`);
      push(`"${response.data.model}" is installed and ready.`, 'success');
    } catch (err) {
      setModelStatus('');
      setModelError(errorMessage(err));
      push(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  };

  const test = async () => {
    setBusy('test');
    try {
      const response = await api.settings.testAI();
      if (!response.ok) throw new Error(response.error.message);
      push('The provider answered. Generation is ready.', 'success');
    } catch (err) {
      push(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  };

  const loadLogs = async () => {
    setBusy('logs');
    const response = await api.settings.logs();
    setBusy('');
    if (response.ok) setLogs(response.data);
    else push(response.error.message, 'error');
  };

  const saveMinutes = async (value: number) => {
    const response = await api.settings.set('defaults.minutesPerDay', String(value));
    if (response.ok) {
      setSettings((current) => (current ? { ...current, defaultMinutesPerDay: value } : current));
      push('Default saved.', 'success');
    } else push(response.error.message, 'error');
  };

  if (!settings) return <div className="py-20 text-center"><Spinner label="Loading settings" /></div>;

  const ollama = provider === 'ollama';
  const modelReady = Boolean(settings.ai.provider !== 'none' && settings.ai.model);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Settings"
        title="Preferences"
        description="Everything here is stored in the local database on this computer. No account, no sync."
      />

      <Card className="p-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold">AI provider</h2>
            <p className="mt-1 text-sm text-muted">Used for segmentation, notes, quizzes and placement questions. Optional — the app works without it.</p>
          </div>
          <Badge tone={modelReady ? 'moss' : 'warn'}>
            {settings.ai.provider === 'none' ? 'Not configured' : settings.ai.model ? 'Configured' : 'Model missing'}
          </Badge>
        </div>

        <div className="mt-5 grid gap-4">
          <Field label="Provider" hint="Ollama runs on this computer. An OpenAI-compatible endpoint can be local or remote.">
            <Select value={provider} onChange={(event) => setProvider(event.target.value)} disabled={isPreview}>
              <option value="none">None — manual study only</option>
              <option value="ollama">Ollama (local)</option>
              <option value="openai-compatible">OpenAI-compatible endpoint</option>
            </Select>
          </Field>
          {provider !== 'none' ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Base URL"
                  hint={ollama ? 'Use the Ollama root, for example http://127.0.0.1:11434. A trailing /v1 is removed.' : 'Include /v1, for example https://api.openai.com/v1. The app adds /chat/completions.'}
                >
                  <TextInput value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder={ollama ? 'http://127.0.0.1:11434' : 'https://api.openai.com/v1'} spellCheck={false} />
                </Field>
                <Field label="Model" hint={ollama ? 'The exact installed tag, for example qwen3:4b. Tags are case-sensitive.' : 'The exact model id the endpoint expects, for example gpt-4o-mini.'}>
                  <TextInput
                    value={model}
                    onChange={(event) => setModel(event.target.value)}
                    placeholder={ollama ? 'qwen3:4b' : 'gpt-4o-mini'}
                    spellCheck={false}
                    list={ollama && models?.length ? 'ollama-model-tags' : undefined}
                  />
                  {ollama && models?.length ? (
                    <datalist id="ollama-model-tags">
                      {models.map((entry) => (
                        <option key={entry.name} value={entry.name}>
                          {entry.parameters ? `${entry.parameters} · ${entry.family}` : entry.family}
                        </option>
                      ))}
                    </datalist>
                  ) : null}
                </Field>
              </div>

              {ollama && models?.length ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-muted">Installed:</span>
                  {models.map((entry) => (
                    <button
                      key={entry.name}
                      type="button"
                      onClick={() => setModel(entry.name)}
                      className={`chip hover:border-moss hover:text-moss ${model === entry.name ? 'border-moss text-moss' : ''}`}
                      title={entry.modifiedAt ? `Updated ${entry.modifiedAt}` : undefined}
                    >
                      {entry.name}
                    </button>
                  ))}
                </div>
              ) : null}

              {provider === 'openai-compatible' ? (
                <Field label="API key" hint={settings.ai.hasKey ? 'A key is saved. Leave blank to keep it; type a new one to replace it.' : 'Required by most hosted endpoints. Stored locally, masked, never logged.'}>
                  <div className="relative">
                    <TextInput type={showKey ? 'text' : 'password'} value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder={settings.ai.hasKey ? '••••••••  saved' : 'sk-…'} autoComplete="off" spellCheck={false} />
                    <button type="button" className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-ink" aria-label={showKey ? 'Hide key' : 'Show key'} onClick={() => setShowKey((visible) => !visible)}>
                      <Icon name={showKey ? 'eyeOff' : 'eye'} size={16} />
                    </button>
                  </div>
                </Field>
              ) : null}

              <Field label="Request timeout" hint="How long one generation may run before it stops with an error. A slow local model may need 5–10 minutes for a long lesson.">
                <Select value={timeoutMs} onChange={(event) => setTimeoutMs(Number(event.target.value))}>
                  {TIMEOUT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </Select>
              </Field>

              {modelStatus ? <p className="rounded-xl border border-moss/40 bg-surface-2 px-3.5 py-2.5 text-xs leading-relaxed" role="status">{modelStatus}</p> : null}
              {modelError ? <p className="rounded-xl border border-warn/40 bg-warn/10 px-3.5 py-2.5 text-xs leading-relaxed" role="alert">{modelError}</p> : null}

              <div className="flex flex-wrap gap-2">
                <Button onClick={saveAI} loading={busy === 'save'} disabled={isPreview}>Save provider</Button>
                {ollama ? (
                  <>
                    <Button variant="secondary" icon="refresh" onClick={() => void loadModels()} loading={busy === 'models'} disabled={isPreview}>Refresh installed models</Button>
                    <Button variant="secondary" icon="check" onClick={validateModel} loading={busy === 'validate'} disabled={isPreview || !model.trim()}>Validate model</Button>
                  </>
                ) : null}
                <Button variant="secondary" icon="sparkles" onClick={test} loading={busy === 'test'} disabled={isPreview || !model}>Test connection</Button>
              </div>
              {savedAt ? <p className="text-xs text-muted">Saved at {savedAt}. Test the connection to confirm the model answers.</p> : null}

              <div className="rounded-xl border border-line bg-surface-2 px-4 py-3 text-xs leading-relaxed text-muted">
                {ollama ? (
                  <div className="space-y-1">
                    <p className="font-medium text-ink">How to set up Ollama</p>
                    <p>1. Install Ollama from ollama.com and start it. On Windows it runs in the background; the command is <code>ollama serve</code>.</p>
                    <p>2. Pull one model: <code>ollama pull qwen3:4b</code>. Use a tag that fits this computer&apos;s memory.</p>
                    <p>3. Check tags with <code>ollama list</code>, then press <strong>Refresh installed models</strong> here.</p>
                    <p>4. Base URL is <code>http://127.0.0.1:11434</code>. No API key is needed. A saved URL ending in /v1 is corrected to the native API.</p>
                    <p>5. Press <strong>Validate model</strong>, then <strong>Test connection</strong>.</p>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <p className="font-medium text-ink">How to set up an OpenAI-compatible endpoint</p>
                    <p>1. Base URL includes the API version, for example <code>https://api.openai.com/v1</code> or <code>http://127.0.0.1:1234/v1</code>.</p>
                    <p>2. Model is the exact id from the provider, for example <code>gpt-4o-mini</code>.</p>
                    <p>3. An API key is required by hosted services. Some local servers accept any key or none; if yours accepts none, leave the field empty.</p>
                    <p>4. Press <strong>Test connection</strong>. A 404 usually means the base URL path or the model id is wrong.</p>
                  </div>
                )}
              </div>
            </>
          ) : (
            <p className="rounded-xl border border-line bg-surface-2 px-3.5 py-3 text-xs leading-relaxed text-muted">
              Without a provider, courses are segmented locally from chapter timestamps and caption cues. Articles, quizzes and placement questions stay disabled with an explanation.
            </p>
          )}
        </div>

        <Divider className="my-5" />
        <p className="text-xs leading-relaxed text-muted">
          You are responsible for complying with your AI provider's terms of service and for the cost of any requests you make.
          Studyforge sends the transcript slice of the lesson being generated and nothing else.
        </p>
      </Card>

      <Card className="mt-5 p-6">
        <h2 className="text-lg font-semibold">Appearance</h2>
        <div className="mt-3 flex gap-2">
          {(['light', 'dark', 'system'] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => onTheme(option)}
              aria-pressed={theme === option}
              className={`flex flex-1 flex-col items-start gap-2 rounded-2xl border px-4 py-3 text-sm capitalize transition-colors ${theme === option ? 'border-moss bg-surface-2' : 'border-line hover:bg-surface-2'}`}
            >
              <Icon name={option === 'light' ? 'sun' : option === 'dark' ? 'moon' : 'monitor'} size={18} />
              {option}
            </button>
          ))}
        </div>

        <Divider className="my-5" />
        <Field label="Default minutes per day" hint="Used when a new course is created. Existing plans are unaffected.">
          <Select value={settings.defaultMinutesPerDay} onChange={(event) => saveMinutes(Number(event.target.value))}>
            {[15, 20, 25, 30, 45, 60, 90].map((value) => (
              <option key={value} value={value}>{value} minutes</option>
            ))}
          </Select>
        </Field>
      </Card>

      <Card className="mt-5 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">Logs</h2>
            <p className="mt-1 text-sm text-muted">Structured local logs. Secrets are redacted before they are written.</p>
          </div>
          <Button variant="secondary" icon="file" onClick={loadLogs} loading={busy === 'logs'}>Read log tail</Button>
        </div>
        {logs ? (
          <div className="mt-4 max-h-72 overflow-auto rounded-xl border border-line bg-surface-2 p-3">
            {logs.length ? (
              logs.slice(-80).map((entry, index) => (
                <div key={index} className="border-b border-line py-1.5 font-mono text-[0.68rem] leading-relaxed last:border-0">
                  <span className="text-muted">{String(entry.ts || '')}</span>{' '}
                  <span className={entry.level === 'error' ? 'text-danger' : 'text-moss'}>{String(entry.level || 'info')}</span>{' '}
                  <span>{String(entry.message || '')}</span>
                </div>
              ))
            ) : (
              <p className="text-xs text-muted">No log entries yet.</p>
            )}
          </div>
        ) : null}
      </Card>

      <Card className="mt-5 p-6">
        <h2 className="text-lg font-semibold">Local data</h2>
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-muted">Data folder</dt>
            <dd className="break-all font-mono text-[0.72rem]">{settings.dataRoot}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-muted">Log file</dt>
            <dd className="break-all font-mono text-[0.72rem]">{settings.logFile}</dd>
          </div>
        </dl>
        <div className="mt-4 flex gap-2">
          <Button variant="secondary" icon="folder" onClick={() => void api.app.openDataDir()} disabled={isPreview}>Open data folder</Button>
          <Button variant="ghost" icon="data" onClick={() => (window.location.hash = '#/data')}>Data & privacy</Button>
        </div>
      </Card>
    </div>
  );
}
