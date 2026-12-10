// Keeps package-lock.json pointing at the public npm registry.
//
// npm records each package's download URL ("resolved") from whatever registry the machine is configured for.
// A private mirror's URLs would leak into the public repo and break `npm ci` on GitHub Actions, so:
//   node scripts/lockfile-registry.mjs          rewrite every "resolved" URL to https://registry.npmjs.org/
//   node scripts/lockfile-registry.mjs --check  exit 1 if any "resolved" URL is not on the public registry (CI)
// The tarballs are identical, so the "integrity" hashes stay valid.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PUBLIC = 'https://registry.npmjs.org/';
const file = resolve(dirname(fileURLToPath(import.meta.url)), '../package-lock.json');
const raw = readFileSync(file, 'utf8');
const lock = JSON.parse(raw);
const check = process.argv.includes('--check');

const bad = [];
for (const [key, pkg] of Object.entries(lock.packages ?? {})) {
  if (!key || typeof pkg.resolved !== 'string' || pkg.resolved.startsWith(PUBLIC)) continue;
  if (!/^https?:/.test(pkg.resolved)) continue; // git, file: and link: dependencies are left alone
  const name = pkg.name ?? key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
  const tarball = pkg.resolved.slice(pkg.resolved.lastIndexOf('/') + 1);
  bad.push(key);
  pkg.resolved = `${PUBLIC}${name}/-/${tarball}`;
}

if (check) {
  if (bad.length) {
    console.error(`package-lock.json has ${bad.length} download URL(s) outside ${PUBLIC} (e.g. ${bad[0]}).`);
    console.error('Run `node scripts/lockfile-registry.mjs` and commit the result.');
    process.exit(1);
  }
  console.log('package-lock.json: all download URLs are on the public npm registry.');
} else {
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  writeFileSync(file, JSON.stringify(lock, null, 2).replace(/\n/g, eol) + eol);
  console.log(`package-lock.json: rewrote ${bad.length} download URL(s) to ${PUBLIC}`);
}
