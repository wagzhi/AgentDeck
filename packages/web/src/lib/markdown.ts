import MarkdownIt from 'markdown-it';
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import go from 'highlight.js/lib/languages/go';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdownLang from 'highlight.js/lib/languages/markdown';
import powershell from 'highlight.js/lib/languages/powershell';
import python from 'highlight.js/lib/languages/python';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

hljs.registerLanguage('bash', bash);
hljs.registerLanguage('sh', bash);
hljs.registerLanguage('shell', bash);
hljs.registerLanguage('css', css);
hljs.registerLanguage('diff', diff);
hljs.registerLanguage('dockerfile', dockerfile);
hljs.registerLanguage('go', go);
hljs.registerLanguage('java', java);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('js', javascript);
hljs.registerLanguage('json', json);
hljs.registerLanguage('markdown', markdownLang);
hljs.registerLanguage('md', markdownLang);
hljs.registerLanguage('powershell', powershell);
hljs.registerLanguage('pwsh', powershell);
hljs.registerLanguage('ps1', powershell);
hljs.registerLanguage('python', python);
hljs.registerLanguage('py', python);
hljs.registerLanguage('rust', rust);
hljs.registerLanguage('rs', rust);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('ts', typescript);
hljs.registerLanguage('xml', xml);
hljs.registerLanguage('html', xml);
hljs.registerLanguage('vue', xml);
hljs.registerLanguage('yaml', yaml);
hljs.registerLanguage('yml', yaml);

export interface TocHeading {
  id: string;
  level: number;
  text: string;
}

export interface RenderedMarkdown {
  html: string;
  headings: TocHeading[];
  codeBlocks: string[];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function slugifyHeading(text: string, counts: Map<string, number>): string {
  const base =
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .trim()
      .replace(/\s+/g, '-') || 'section';
  const prev = counts.get(base) ?? 0;
  counts.set(base, prev + 1);
  return prev === 0 ? `md-${base}` : `md-${base}-${prev}`;
}

export function renderMarkdown(source: string): RenderedMarkdown {
  const headings: TocHeading[] = [];
  const codeBlocks: string[] = [];
  const slugCounts = new Map<string, number>();

  const md = new MarkdownIt({
    html: false, // Disallow raw inline HTML in untrusted markdown
    linkify: true,
    breaks: false,
  });

  const defaultHeadingOpen =
    md.renderer.rules.heading_open ??
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

  md.renderer.rules.heading_open = (tokens, idx, options, env, self) => {
    const token = tokens[idx]!;
    const inlineToken = tokens[idx + 1];
    const text = inlineToken?.content ?? '';
    const level = Number(token.tag.slice(1)) || 2;
    const id = slugifyHeading(text, slugCounts);
    token.attrSet('id', id);
    headings.push({ id, level, text });
    return defaultHeadingOpen(tokens, idx, options, env, self);
  };

  md.renderer.rules.fence = (tokens, idx) => {
    const token = tokens[idx]!;
    const lang = token.info.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
    const rawCode = token.content;
    const blockIndex = codeBlocks.length;
    codeBlocks.push(rawCode);

    let highlighted: string;
    if (lang && hljs.getLanguage(lang)) {
      highlighted = hljs.highlight(rawCode, { language: lang, ignoreIllegals: true }).value;
    } else {
      highlighted = escapeHtml(rawCode);
    }

    const displayLang = escapeHtml(lang || 'text');
    return `<div class="code-block-wrap"><div class="code-block-header"><span>${displayLang}</span><button type="button" class="code-copy-btn" data-code-idx="${blockIndex}">复制</button></div><pre><code class="hljs language-${displayLang}">${highlighted}</code></pre></div>`;
  };

  const defaultLinkOpen =
    md.renderer.rules.link_open ??
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const token = tokens[idx]!;
    const href = token.attrGet('href') ?? '';
    if (/^https?:\/\//i.test(href)) {
      token.attrSet('target', '_blank');
      token.attrSet('rel', 'noopener noreferrer');
    }
    return defaultLinkOpen(tokens, idx, options, env, self);
  };

  const html = md.render(source);
  return { html, headings, codeBlocks };
}

const SAFE_ELEMENTS = [
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'br',
  'hr',
  'blockquote',
  'pre',
  'code',
  'span',
  'div',
  'strong',
  'em',
  'del',
  's',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'a',
  'button',
  'input',
];

const SAFE_ATTRIBUTES = [
  'id',
  'class',
  'href',
  'title',
  'target',
  'rel',
  'type',
  'checked',
  'disabled',
  'data-code-idx',
];

let domPurifyPromise: Promise<(typeof import('dompurify'))['default']> | null = null;

function loadDomPurify() {
  domPurifyPromise ??= import('dompurify').then((mod) => mod.default);
  return domPurifyPromise;
}

/**
 * Safely insert rendered Markdown HTML into a DOM container.
 * Uses the native Sanitizer API (`Element.prototype.setHTML`) when available,
 * with a lazy-loaded DOMPurify fallback for browsers without native Sanitizer support.
 */
export async function safeSetMarkdownHtml(container: HTMLElement, rawHtml: string): Promise<void> {
  const maybeNative = container as HTMLElement & {
    setHTML?: (html: string, opts?: { sanitizer?: unknown }) => void;
  };

  if (typeof maybeNative.setHTML === 'function') {
    try {
      maybeNative.setHTML(rawHtml, {
        sanitizer: {
          elements: SAFE_ELEMENTS,
          attributes: SAFE_ATTRIBUTES,
        },
      });
      return;
    } catch {
      // Fall back to DOMPurify if custom sanitizer config is unsupported
    }
  }

  const DOMPurify = await loadDomPurify();
  container.innerHTML = DOMPurify.sanitize(rawHtml, {
    ALLOWED_TAGS: SAFE_ELEMENTS,
    ALLOWED_ATTR: SAFE_ATTRIBUTES,
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
    KEEP_CONTENT: true,
  });
}

export async function sanitizeHtmlString(rawHtml: string): Promise<string> {
  const DOMPurify = await loadDomPurify();
  return DOMPurify.sanitize(rawHtml, {
    ALLOWED_TAGS: SAFE_ELEMENTS,
    ALLOWED_ATTR: SAFE_ATTRIBUTES,
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
    KEEP_CONTENT: true,
  });
}
