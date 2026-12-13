'use client';

import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from 'react';
import { useEffect, useId } from 'react';
import { Icon, type IconName } from './icons';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md';

export function Button({
  variant = 'primary',
  size = 'md',
  icon,
  children,
  className = '',
  loading = false,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; icon?: IconName; loading?: boolean }) {
  return (
    <button
      type="button"
      className={`btn btn-${variant} ${size === 'sm' ? 'text-[0.8rem] px-3 py-2' : ''} ${className}`}
      disabled={rest.disabled || loading}
      {...rest}
    >
      {loading ? <Icon name="loader" size={15} className="animate-spin" /> : icon ? <Icon name={icon} size={15} /> : null}
      {children}
    </button>
  );
}

export function Card({ children, className = '', as = 'div' }: { children: ReactNode; className?: string; as?: 'div' | 'section' | 'article' }) {
  const Tag = as;
  return <Tag className={`card ${className}`}>{children}</Tag>;
}

export function Badge({
  children,
  tone = 'neutral',
  className = '',
}: {
  children: ReactNode;
  tone?: 'neutral' | 'moss' | 'danger' | 'warn' | 'ink';
  className?: string;
}) {
  const tones: Record<string, string> = {
    neutral: 'text-muted',
    moss: 'text-moss border-moss',
    danger: 'text-danger border-danger',
    warn: 'text-warn border-warn',
    ink: 'text-ink',
  };
  return <span className={`chip ${tones[tone]} ${className}`}>{children}</span>;
}

export function Progress({ value, className = '', tone = 'moss' }: { value: number; className?: string; tone?: 'moss' | 'ink' | 'danger' }) {
  const width = Math.max(0, Math.min(100, Number(value) || 0));
  const bg = tone === 'ink' ? 'bg-ink' : tone === 'danger' ? 'bg-danger' : 'bg-moss';
  return (
    <div className={`h-1.5 w-full rounded-full bg-line overflow-hidden ${className}`} role="progressbar" aria-valuenow={width} aria-valuemin={0} aria-valuemax={100}>
      <div className={`h-full rounded-full ${bg} transition-[width] duration-500`} style={{ width: `${width}%` }} />
    </div>
  );
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm text-muted" role="status">
      <Icon name="loader" size={16} className="animate-spin" />
      {label}
    </span>
  );
}

export function PageHeader({ title, eyebrow, description, action }: { title: string; eyebrow?: string; description?: string; action?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow ? <div className="mb-2 text-[0.7rem] font-semibold uppercase tracking-[0.14em] text-muted">{eyebrow}</div> : null}
        <h1 className="text-[2rem] leading-tight font-semibold">{title}</h1>
        {description ? <p className="mt-2 max-w-2xl text-[0.95rem] leading-relaxed text-muted">{description}</p> : null}
      </div>
      {action ? <div className="flex items-center gap-2">{action}</div> : null}
    </header>
  );
}

export function EmptyState({ icon = 'sparkles', title, body, action }: { icon?: IconName; title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-card border border-dashed border-line px-8 py-14 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-surface-2 text-moss">
        <Icon name={icon} size={22} />
      </div>
      <h3 className="text-lg font-semibold">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">{body}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function Tabs({
  tabs,
  value,
  onChange,
  className = '',
}: {
  tabs: { id: string; label: string; count?: number }[];
  value: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  return (
    <div className={`inline-flex items-center gap-1 rounded-full border border-line bg-surface p-1 ${className}`} role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={value === tab.id}
          onClick={() => onChange(tab.id)}
          className={`rounded-full px-3.5 py-1.5 text-[0.8rem] font-medium transition-colors ${
            value === tab.id ? 'bg-ink text-paper' : 'text-muted hover:text-ink'
          }`}
        >
          {tab.label}
          {typeof tab.count === 'number' ? <span className="ml-1.5 opacity-60">{tab.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div>
      <label className="label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {hint ? <p className="mt-1.5 text-xs leading-relaxed text-muted">{hint}</p> : null}
    </div>
  );
}

export function TextInput({ className = '', ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`input ${className}`} {...rest} />;
}

export function TextArea({ className = '', ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`input ${className}`} {...rest} />;
}

export function Select({ className = '', children, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={`input appearance-none pr-8 ${className}`} {...rest}>
      {children}
    </select>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4">
      <label htmlFor={id} className="text-sm text-ink">
        {label}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full border border-line transition-colors ${checked ? 'bg-moss' : 'bg-surface-2'}`}
      >
        <span
          className={`absolute top-0.5 h-4.5 w-4.5 rounded-full bg-surface shadow transition-transform ${
            checked ? 'translate-x-[1.35rem]' : 'translate-x-0.5'
          }`}
          style={{ height: '1.125rem', width: '1.125rem' }}
        />
      </button>
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  width = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  width?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button type="button" aria-label="Close dialog" className="absolute inset-0 bg-[rgba(15,22,17,0.42)] backdrop-blur-[2px]" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label={title} className={`relative w-full ${width} card p-6 animate-rise`}>
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold">{title}</h2>
            {description ? <p className="mt-1 text-sm leading-relaxed text-muted">{description}</p> : null}
          </div>
          <button type="button" onClick={onClose} className="rounded-full p-2 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Close">
            <Icon name="close" size={18} />
          </button>
        </div>
        {children}
        {footer ? <div className="mt-6 flex justify-end gap-2">{footer}</div> : null}
      </div>
    </div>
  );
}

export function Stat({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface px-5 py-4">
      <div className="text-[0.7rem] font-semibold uppercase tracking-[0.1em] text-muted">{label}</div>
      <div className="mt-1 text-2xl font-semibold font-display">{value}</div>
      {note ? <div className="mt-0.5 text-xs text-muted">{note}</div> : null}
    </div>
  );
}

export function ErrorNote({ message, action }: { message: string; action?: ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-danger/60 bg-surface px-4 py-3 text-sm text-danger">
      <Icon name="alert" size={18} className="mt-0.5 shrink-0" />
      <div className="flex-1">
        <p className="leading-relaxed">{message}</p>
        {action ? <div className="mt-2">{action}</div> : null}
      </div>
    </div>
  );
}

export function Divider({ className = '' }: { className?: string }) {
  return <hr className={`border-t border-line ${className}`} />;
}
