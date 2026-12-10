import DOMPurify from 'dompurify';
import MarkdownIt from 'markdown-it';

const md = new MarkdownIt({ html: true, linkify: true, breaks: true, typographer: false });

const SAFE_LINK = /^(https?:|mailto:)/i;
let allowRemoteImages = false;
let hooksInstalled = false;

function installHooks(): void {
  if (hooksInstalled) return;
  hooksInstalled = true;
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    const el = node as Element;
    if (el.tagName === 'A') {
      const href = el.getAttribute('href') ?? '';
      if (!SAFE_LINK.test(href)) el.removeAttribute('href');
      el.setAttribute('rel', 'noopener noreferrer');
      el.removeAttribute('target');
    }
    if (el.tagName === 'IMG') {
      const src = el.getAttribute('src') ?? '';
      const ok = src.startsWith('data:image/') || (allowRemoteImages && /^https:/i.test(src));
      if (!ok) {
        const alt = el.getAttribute('alt') || 'image';
        const span = el.ownerDocument.createElement('span');
        span.className = 'blocked-img';
        span.textContent = `[${alt} — remote image blocked]`;
        span.title = src;
        el.replaceWith(span);
      }
    }
  });
}

const CONFIG = {
  FORBID_TAGS: ['style', 'script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select', 'link', 'meta', 'base', 'svg', 'math'],
  FORBID_ATTR: ['style', 'srcset', 'formaction', 'action'],
  ALLOW_DATA_ATTR: false,
};

export function sanitizeHtml(html: string, opts: { allowRemoteImages?: boolean } = {}): string {
  installHooks();
  allowRemoteImages = !!opts.allowRemoteImages;
  return DOMPurify.sanitize(html, CONFIG) as unknown as string;
}

export function renderMarkdown(src: string, opts: { allowRemoteImages?: boolean } = {}): string {
  return sanitizeHtml(md.render(src), opts);
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
