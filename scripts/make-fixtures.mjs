// Writes the test fixtures in test/fixtures with exact bytes (CRLF, BOM, etc.).
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../test/fixtures');
mkdirSync(dir, { recursive: true });
const w = (name, content) => writeFileSync(resolve(dir, name), content);

w('basic.csv', `id,name,email,amount,joined,active
1,Alice Tan,alice@example.com,1200.50,2024-01-15,true
2,Bob Lim,bob@example.com,830,2024-02-03,false
3,Chen Wei,chen@example.com,15000,2023-11-30,true
4,Dana Ong,dana@example.com,42.10,2025-06-01,true
5,Eve Koh,eve@example.com,,2022-09-09,false
`);

w('semicolon.csv', `Produkt;Preis;Menge;Beschreibung
Apfel;1,20;10;"Rot; süß"
Birne;0,95;4;Grün
Kiwi;0,40;25;"Mit ""Haut"""
`);

w('quoted-multiline.csv', `id,title,notes
1,"First, with comma","Line one
Line two
Line three"
2,Plain,"He said ""hi"""
3,"Trailing space ","  leading spaces"
`);

w('tabs.tsv', 'code\tcountry\tpopulation\nSG\tSingapore\t5917600\nMY\tMalaysia\t34308525\nID\tIndonesia\t279798049\n');

w('bom.csv', '﻿sku,qty\r\nA-1,5\r\nB-2,7\r\n');

w('crlf.csv', 'a,b,c\r\n1,2,3\r\n4,5,6\r\n');

w('ragged.csv', `col1,col2,col3
a,b,c
d,e
f,g,h,i

j,k,l
`);

w('preamble.csv', `Monthly sales report
Generated 2026-11-01
region,month,sales
North,Jan,100
South,Jan,250
`);

w('quote-all.csv', `"id","name","note"
"1","Ann","x"
"2","Ben","y, z"
`);

const md = `# Release notes

**Version 2.1** adds:

- Faster *import*
- [Docs](https://example.com/docs)

\`\`\`js
console.log("hi")
\`\`\`

| col | val |
| --- | --- |
| a   | 1   |`;

const html = `<h2>Customer feedback</h2><p>The <strong>new dashboard</strong> is <em>great</em>.</p><ul><li>Fast</li><li>Clear</li></ul><p><a href="https://example.com">Read more</a></p>`;

const json = JSON.stringify({ user: { id: 42, name: 'Ann', tags: ['vip', 'beta'] }, active: true, score: 9.5, meta: null });

const evil = `<img src=x onerror="alert('xss')"><script>alert(1)</script><a href="javascript:alert(2)">click</a><iframe src="https://evil.example"></iframe><p onclick="alert(3)">text</p><img src="https://tracker.example/pixel.png" alt="tracker">`;

const prose = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. '.repeat(40).trim();

const q = (s) => '"' + s.replace(/"/g, '""') + '"';
w('longtext.csv', ['id,kind,content', `1,markdown,${q(md)}`, `2,html,${q(html)}`, `3,json,${q(json)}`, `4,malicious,${q(evil)}`, `5,prose,${q(prose)}`, `6,plain,short value`, ''].join('\n'));

console.log('fixtures written to', dir);
