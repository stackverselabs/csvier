// Generates test/fixtures/big.csv (~50 MB, ~500k rows) for performance checks.
// Usage: node scripts/gen-big.mjs [rows]
import { createWriteStream, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const rows = Number(process.argv[2] ?? 500_000);
const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../test/fixtures');
mkdirSync(dir, { recursive: true });
const out = createWriteStream(resolve(dir, 'big.csv'));

const cities = ['Singapore', 'Kuala Lumpur', 'Jakarta', 'Bangkok', 'Manila', 'Ho Chi Minh City', 'Hanoi', 'Yangon'];
const words = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu'.split(' ');
let seed = 1;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);

out.write('id,uuid,name,city,amount,date,status,score,comment\n');
let buf = '';
for (let i = 1; i <= rows; i++) {
  const comment = Array.from({ length: 3 + Math.floor(rnd() * 6) }, () => words[Math.floor(rnd() * words.length)]).join(' ');
  const d = new Date(2020, 0, 1 + Math.floor(rnd() * 2000)).toISOString().slice(0, 10);
  buf += `${i},${(rnd() * 1e16).toString(16).padStart(14, '0')},User ${i},${cities[i % cities.length]},${(rnd() * 10000).toFixed(2)},${d},${rnd() > 0.5 ? 'open' : 'closed'},${Math.floor(rnd() * 100)},"${comment}, ${i}"\n`;
  if (buf.length > 1 << 20) {
    out.write(buf);
    buf = '';
  }
}
out.end(buf, () => console.log(`wrote ${rows} rows to ${resolve(dir, 'big.csv')}`));
