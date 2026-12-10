// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { detectFormat } from '../webview/src/panels/render/detectFormat';
import { renderMarkdown, sanitizeHtml } from '../webview/src/panels/render/sanitize';
import { parseCsv } from '../webview/src/csv/parser';

const cells = Object.fromEntries(
  parseCsv(readFileSync(resolve(__dirname, 'fixtures/longtext.csv'), 'utf8'), ',')
    .records.slice(1)
    .map((r) => [r[1], r[2]]),
);

describe('detectFormat', () => {
  it('detects each long-text format', () => {
    expect(detectFormat(cells.markdown)).toBe('markdown');
    expect(detectFormat(cells.html)).toBe('html');
    expect(detectFormat(cells.json)).toBe('json');
    expect(detectFormat(cells.prose)).toBe('raw');
    expect(detectFormat(cells.plain)).toBe('raw');
  });

  it('does not over-detect plain text', () => {
    expect(detectFormat('- 5 degrees')).toBe('raw');
    expect(detectFormat('2 * 3 = 6')).toBe('raw');
    expect(detectFormat('{not json}')).toBe('raw');
    expect(detectFormat('')).toBe('raw');
  });
});

describe('sanitizing', () => {
  it('strips scripts, event handlers, iframes and javascript: links', () => {
    const out = sanitizeHtml(cells.malicious);
    expect(out).not.toMatch(/<script/i);
    expect(out).not.toMatch(/onerror|onclick/i);
    expect(out).not.toMatch(/<iframe/i);
    expect(out).not.toMatch(/javascript:/i);
    expect(out).toContain('text');
  });

  it('blocks remote images unless allowed', () => {
    expect(sanitizeHtml(cells.malicious)).not.toMatch(/<img[^>]*tracker/);
    expect(sanitizeHtml(cells.malicious)).toContain('remote image blocked');
    expect(sanitizeHtml('<img src="https://ok.example/a.png">', { allowRemoteImages: true })).toContain('https://ok.example/a.png');
    expect(sanitizeHtml('<img src="http://plain.example/a.png">', { allowRemoteImages: true })).not.toMatch(/<img[^>]*plain\.example/);
  });

  it('renders markdown with sanitization', () => {
    const out = renderMarkdown(cells.markdown);
    expect(out).toContain('<h1>Release notes</h1>');
    expect(out).toContain('<strong>Version 2.1</strong>');
    expect(out).toContain('<table>');
    expect(out).toContain('href="https://example.com/docs"');
    const evil = renderMarkdown('hi <script>alert(1)</script> [x](javascript:alert(1)) <a href="javascript:alert(2)">y</a>');
    expect(evil).not.toMatch(/<script/i);
    expect(evil).not.toMatch(/href="javascript:/i);
  });
});
