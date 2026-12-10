import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import MarkdownIt from 'markdown-it';
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The public website (csvier.stackverselabs.com): landing page, the browser version of the editor (/app/),
// terms and privacy (/terms/) and the changelog (/changelog/). `npm run build:site` → dist-site/.

const root = fileURLToPath(new URL('.', import.meta.url));
const repoRoot = resolve(root, '..');
const pkg = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8'));
const repoUrl = String(pkg.repository?.url ?? '')
  .replace(/^git\+/, '')
  .replace(/\.git$/, '');
const extensionId = `${pkg.publisher}.${pkg.name}`;

/** Placeholders in the HTML pages, filled from package.json so links and the version never go stale. */
const tokens: Record<string, string> = {
  '%CSVIER_VERSION%': pkg.version,
  '%REPO_URL%': repoUrl,
  '%RELEASE_URL%': `${repoUrl}/releases/tag/v${pkg.version}`,
  '%ISSUES_URL%': `${repoUrl}/issues`,
  '%EXTENSION_ID%': extensionId,
  '%MARKETPLACE_URL%': `https://marketplace.visualstudio.com/items?itemName=${extensionId}`,
  '%OPENVSX_URL%': `https://open-vsx.org/extension/${pkg.publisher}/${pkg.name}`,
  '%SPONSOR_URL%': pkg.sponsor?.url ?? '',
  '%YEAR%': String(new Date().getFullYear()),
};

/**
 * No page may load or send anything from elsewhere. connect-src 'none' is what makes "your file never leaves
 * the browser" a guarantee the browser enforces rather than a promise. Added at build time only, because Vite's
 * dev server needs inline scripts and a websocket.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'none'",
  "worker-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/** The changelog page is CHANGELOG.md, rendered at build time (raw HTML in the Markdown is not allowed through). */
function renderChangelog(): string {
  const md = new MarkdownIt({ html: false, linkify: true });
  const source = readFileSync(resolve(repoRoot, 'CHANGELOG.md'), 'utf8')
    .replace(/^# .*\n+/, '') // the page has its own heading
    .replace(/^Newest first\..*\n+/m, '');
  // Give each release heading an id (#v0-6-0) so the version in the footer can link to it.
  return md.render(source).replace(/<h2>(\d+\.\d+\.\d+)/g, (_, v: string) => `<h2 id="v${v.replace(/\./g, '-')}">${v}`);
}

const partial = (name: string) => readFileSync(resolve(root, 'partials', name), 'utf8');

/** Path from a page's folder to `target`, always with forward slashes and a trailing slash for folders. */
function relFrom(page: string, target: string): string {
  const r = relative(dirname(page), target).replace(/\\/g, '/');
  return r === '' ? './' : r.endsWith('/') ? r : `${r}/`;
}

/**
 * Fills each page: the shared header and footer, the changelog, and the placeholders. Links are relative
 * (%ROOT% = the site root from this page), so the site also works under a sub-path before the custom domain is set.
 */
function sitePages(): Plugin {
  return {
    name: 'csvier-site-pages',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        let out = html.replace('<!--SITE-HEADER-->', partial('header.html')).replace('<!--SITE-FOOTER-->', partial('footer.html'));
        if (out.includes('<!--CHANGELOG-->')) out = out.replace('<!--CHANGELOG-->', renderChangelog());
        const page = ctx.filename;
        const pageTokens: Record<string, string> = {
          ...tokens,
          '%ROOT%': relFrom(page, root),
          '%MEDIA%': relFrom(page, resolve(repoRoot, 'media')).replace(/\/$/, ''),
        };
        for (const [k, v] of Object.entries(pageTokens)) out = out.replaceAll(k, v);
        return out;
      },
    },
  };
}

function contentSecurityPolicy(): Plugin {
  return {
    name: 'csvier-site-csp',
    apply: 'build',
    transformIndexHtml(html) {
      const meta = `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`;
      if (!html.includes('<meta charset="UTF-8" />')) throw new Error('Each site page must start its <head> with <meta charset="UTF-8" /> so the CSP can follow it.');
      return html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    ${meta}`);
    },
  };
}

export default defineConfig({
  root,
  base: '/',
  publicDir: resolve(root, 'public'),
  plugins: [react(), sitePages(), contentSecurityPolicy()],
  build: {
    outDir: resolve(repoRoot, 'dist-site'),
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 4000,
    // The polyfill would preload modules with fetch(), which connect-src 'none' blocks.
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: {
        main: resolve(root, 'index.html'),
        app: resolve(root, 'app/index.html'),
        terms: resolve(root, 'terms/index.html'),
        changelog: resolve(root, 'changelog/index.html'),
      },
    },
  },
  server: { fs: { allow: [repoRoot] } },
});
