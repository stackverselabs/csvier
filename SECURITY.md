# Security policy

## Supported versions

Only the latest release of CSVier (VS Code Marketplace, Open VSX, GitHub Releases) and the current website at https://csvier.stackverselabs.com receive fixes.

## Reporting a vulnerability

Please **do not open a public issue**. Report it privately through GitHub instead:
**[Security → Report a vulnerability](https://github.com/stackverselabs/csvier/security/advisories/new)**.

Useful details: the CSVier version, VS Code version or browser, a minimal sample file (made-up data only), and what an attacker could do.

You can expect an acknowledgement within 7 days. Once a fix is released, the advisory is published and you are credited unless you prefer not to be.

## What is in scope

CSVier opens files that may come from anyone, so these matter most:

- **Rendering of cell content:** Markdown and HTML in cells are sanitized (DOMPurify) and shown under a strict Content Security Policy. A way to run script, load remote content while `csvier.allowRemoteImages` is off, or open a link with a scheme other than `http`, `https` or `mailto` is a vulnerability.
- **The webview and the browser version** (`/app/` on the website): anything that sends file contents anywhere, or bypasses the page's `connect-src 'none'` policy.
- **File handling:** an edit that changes bytes outside the edited cell, or a save that silently changes the encoding or line endings.

CSVier collects no telemetry and makes no network requests of its own, so there is no server-side component to report on.
