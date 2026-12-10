/**
 * Installs the browser host as `acquireVsCodeApi` before the webview's bridge module reads it.
 * Import this first in the page entry: ES modules run in import order.
 */
import { WebHost } from './host';

/**
 * The editor refuses to run inside a frame on another site: a framing page could feed it messages or
 * trick clicks (GitHub Pages can't send a frame-ancestors header, so this is checked here).
 */
export const framed = window.top !== window.self;

export const host = new WebHost();

if (!framed) window.acquireVsCodeApi = () => host.api();

// Theme before first paint of the grid: saved choice, else the system's.
const saved = localStorage.getItem('csvier-web:theme');
const light = saved ? saved === 'light' : matchMedia('(prefers-color-scheme: light)').matches;
document.documentElement.classList.toggle('light', light);
