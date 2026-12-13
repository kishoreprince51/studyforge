'use client';

import { Fragment, type ReactNode } from 'react';

/** Small, dependency-free markdown renderer for lesson articles. */
export function Markdown({ source, className = '' }: { source: string; className?: string }) {
  return <div className={`prose-notes ${className}`}>{renderBlocks(source || '')}</div>;
}

function inline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|_[^_]+_|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(text))) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const token = match[0];
    const key = `${keyPrefix}-i${index++}`;
    if (token.startsWith('**')) nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    else if (token.startsWith('`')) nodes.push(<code key={key}>{token.slice(1, -1)}</code>);
    else if (token.startsWith('_')) nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    else {
      const link = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (link) {
        const href = /^https?:\/\//.test(link[2]) ? link[2] : '#';
        nodes.push(
          <a key={key} href={href} target="_blank" rel="noreferrer noopener">
            {link[1]}
          </a>,
        );
      } else nodes.push(token);
    }
    last = match.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function renderBlocks(source: string): ReactNode[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const out: ReactNode[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let quote: string[] = [];
  let code: string[] = [];
  let inCode = false;
  let key = 0;

  const flushParagraph = () => {
    if (paragraph.length) {
      out.push(<p key={`p-${key++}`}>{inline(paragraph.join(' '), `p-${key}`)}</p>);
      paragraph = [];
    }
  };
  const flushList = () => {
    if (!list) return;
    const List = list.ordered ? 'ol' : 'ul';
    out.push(
      <List key={`l-${key++}`}>
        {list.items.map((item, i) => (
          <li key={i}>{inline(item, `li-${i}`)}</li>
        ))}
      </List>,
    );
    list = null;
  };
  const flushQuote = () => {
    if (quote.length) {
      out.push(
        <blockquote key={`q-${key++}`}>
          {quote.map((line, i) => (
            <p key={i}>{inline(line, `q-${i}`)}</p>
          ))}
        </blockquote>,
      );
      quote = [];
    }
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (/^```/.test(line)) {
      if (inCode) {
        out.push(
          <pre key={`c-${key++}`}>
            <code>{code.join('\n')}</code>
          </pre>,
        );
        code = [];
        inCode = false;
      } else {
        flushParagraph();
        flushList();
        flushQuote();
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      code.push(raw);
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      flushList();
      flushQuote();
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      flushParagraph();
      flushList();
      flushQuote();
      const level = heading[1].length;
      const Tag = (`h${Math.min(3, level)}`) as 'h1' | 'h2' | 'h3';
      out.push(<Tag key={`h-${key++}`}>{inline(heading[2], `h-${key}`)}</Tag>);
      continue;
    }
    if (/^([-*+])\s+/.test(line)) {
      flushParagraph();
      flushQuote();
      if (!list || list.ordered) {
        flushList();
        list = { ordered: false, items: [] };
      }
      list.items.push(line.replace(/^([-*+])\s+/, ''));
      continue;
    }
    if (/^\d+\.\s+/.test(line)) {
      flushParagraph();
      flushQuote();
      if (!list || !list.ordered) {
        flushList();
        list = { ordered: true, items: [] };
      }
      list.items.push(line.replace(/^\d+\.\s+/, ''));
      continue;
    }
    if (/^>\s?/.test(line)) {
      flushParagraph();
      flushList();
      quote.push(line.replace(/^>\s?/, ''));
      continue;
    }
    if (/^(-{3,}|_{3,}|\*{3,})$/.test(line)) {
      flushParagraph();
      flushList();
      flushQuote();
      out.push(<hr key={`hr-${key++}`} />);
      continue;
    }
    flushList();
    flushQuote();
    paragraph.push(line.trim());
  }
  flushParagraph();
  flushList();
  flushQuote();
  if (inCode && code.length) {
    out.push(
      <pre key={`c-${key++}`}>
        <code>{code.join('\n')}</code>
      </pre>,
    );
  }
  return out.map((node, i) => <Fragment key={i}>{node}</Fragment>);
}
