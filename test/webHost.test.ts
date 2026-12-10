import { describe, expect, it } from 'vitest';
import { applyEdits, TextDoc } from '../site/web/textDoc';
import { decode, detectEncoding, encode, EncodeError } from '../site/web/encoding';

describe('web host: applyEdits', () => {
  it('applies several edits in one pass and returns edits that undo them', () => {
    const before = 'a,b\n1,2\n3,4\n';
    const r = applyEdits(before, [
      { start: 8, end: 9, text: 'three' },
      { start: 4, end: 5, text: '' },
    ]);
    expect(r.text).toBe('a,b\n,2\nthree,4\n');
    expect(applyEdits(r.text, r.inverse).text).toBe(before);
  });

  it('rejects overlapping or out-of-range edits', () => {
    expect(() => applyEdits('abc', [{ start: 0, end: 2, text: 'x' }, { start: 1, end: 3, text: 'y' }])).toThrow(RangeError);
    expect(() => applyEdits('abc', [{ start: 2, end: 9, text: 'x' }])).toThrow(RangeError);
  });
});

describe('web host: TextDoc', () => {
  it('undoes and redoes, and tracks unsaved changes', () => {
    const doc = new TextDoc('x,y\n1,2\n');
    expect(doc.dirty).toBe(false);
    doc.edit([{ start: 4, end: 5, text: '10' }]);
    doc.edit([{ start: 0, end: 1, text: 'id' }]);
    expect(doc.text).toBe('id,y\n10,2\n');
    expect(doc.version).toBe(3);
    expect(doc.dirty).toBe(true);

    expect(doc.undo()).toBe(true);
    expect(doc.text).toBe('x,y\n10,2\n');
    expect(doc.undo()).toBe(true);
    expect(doc.text).toBe('x,y\n1,2\n');
    expect(doc.dirty).toBe(false); // back where it was opened
    expect(doc.undo()).toBe(false);

    expect(doc.redo()).toBe(true);
    expect(doc.text).toBe('x,y\n10,2\n');
    doc.markSaved();
    expect(doc.dirty).toBe(false);
    doc.edit([{ start: 0, end: 0, text: '#' }]);
    expect(doc.canRedo).toBe(false); // a new edit drops the redo history
    expect(doc.dirty).toBe(true);
  });

  it('keeps only the replaced text per undo step, not copies of the file', () => {
    const big = 'v,'.repeat(500_000) + '\n';
    const doc = new TextDoc(big);
    for (let i = 0; i < 100; i++) doc.edit([{ start: i * 2, end: i * 2 + 1, text: 'w' }]);
    const stored = (doc as unknown as { undoStack: { edits: { text: string }[] }[] }).undoStack.reduce((n, s) => n + s.edits.reduce((m, e) => m + e.text.length, 0), 0);
    expect(stored).toBe(100);
    for (let i = 0; i < 100; i++) doc.undo();
    expect(doc.text).toBe(big);
  });

  it('replaceAll is a single undo step', () => {
    const doc = new TextDoc('a\nb\n');
    doc.replaceAll('a\r\nb\r\n');
    expect(doc.undo()).toBe(true);
    expect(doc.text).toBe('a\nb\n');
  });
});

describe('web host: encodings', () => {
  const bytes = (...b: number[]) => Uint8Array.from(b);

  it('detects BOMs, valid UTF-8 and falls back to Windows 1252', () => {
    expect(detectEncoding(bytes(0xef, 0xbb, 0xbf, 0x61))).toEqual({ id: 'utf8bom', exact: true });
    expect(detectEncoding(bytes(0xff, 0xfe, 0x61, 0))).toEqual({ id: 'utf16le', exact: true });
    expect(detectEncoding(new TextEncoder().encode('café'))).toEqual({ id: 'utf8', exact: true });
    expect(detectEncoding(bytes(0x63, 0x61, 0x66, 0xe9))).toEqual({ id: 'windows1252', exact: false });
  });

  it('round-trips text through every encoding, with the BOM outside the text', () => {
    const text = 'name,price\r\nCafé,€3\n';
    for (const id of ['utf8', 'utf8bom', 'utf16le', 'utf16be', 'windows1252'] as const) {
      const b = encode(text, id);
      expect(decode(b, id)).toBe(text);
      expect(detectEncoding(b).id).toBe(id === 'windows1252' ? 'windows1252' : id);
    }
    expect([...encode('a', 'utf8bom')]).toEqual([0xef, 0xbb, 0xbf, 0x61]);
  });

  it('refuses to save characters the encoding cannot hold', () => {
    expect(() => encode('ok 日本', 'windows1252')).toThrow(EncodeError);
  });
});
