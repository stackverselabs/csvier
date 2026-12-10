// Renders media/icon.svg to the PNG files the extension ships:
//   media/icon.png      256×256  (Extensions view / Marketplace; VS Code requires a PNG here)
//   media/icon-tab.png   32×32   (CSVier editor tab and pop-out panel)
// Usage: npm run icon
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const media = resolve(dirname(fileURLToPath(import.meta.url)), '../media');
const svg = readFileSync(resolve(media, 'icon.svg'), 'utf8');

for (const [name, size] of [['icon.png', 256], ['icon-tab.png', 32]]) {
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
  writeFileSync(resolve(media, name), png);
  console.log(`wrote media/${name} (${size}×${size}, ${png.length} bytes)`);
}
