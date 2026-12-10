/**
 * Reading and writing file bytes in the browser version. Only encodings that can also be *written* back are offered,
 * so saving never silently changes a file's encoding. Ids match VS Code's (EncodingInfo.id in the webview).
 */
import type { EncodingInfo } from '../../src/shared/messages';

export type WebEncodingId = 'utf8' | 'utf8bom' | 'utf16le' | 'utf16be' | 'windows1252';

export const ENCODINGS: { id: WebEncodingId; label: string }[] = [
  { id: 'utf8', label: 'UTF-8' },
  { id: 'utf8bom', label: 'UTF-8 with BOM' },
  { id: 'utf16le', label: 'UTF-16 LE' },
  { id: 'utf16be', label: 'UTF-16 BE' },
  { id: 'windows1252', label: 'Western (Windows 1252)' },
];

const BOM_UTF8 = [0xef, 0xbb, 0xbf];

function startsWith(bytes: Uint8Array, prefix: number[]): boolean {
  return prefix.every((b, i) => bytes[i] === b);
}

/** Picks an encoding from the bytes: a byte-order mark if there is one, else UTF-8 if valid, else Windows 1252. */
export function detectEncoding(bytes: Uint8Array): { id: WebEncodingId; exact: boolean } {
  if (startsWith(bytes, BOM_UTF8)) return { id: 'utf8bom', exact: true };
  if (startsWith(bytes, [0xff, 0xfe])) return { id: 'utf16le', exact: true };
  if (startsWith(bytes, [0xfe, 0xff])) return { id: 'utf16be', exact: true };
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { id: 'utf8', exact: true };
  } catch {
    return { id: 'windows1252', exact: false };
  }
}

/** Decodes the bytes; a byte-order mark is never part of the text (as in VS Code). */
export function decode(bytes: Uint8Array, id: WebEncodingId): string {
  switch (id) {
    case 'utf8':
    case 'utf8bom':
      return new TextDecoder('utf-8', { ignoreBOM: true }).decode(startsWith(bytes, BOM_UTF8) ? bytes.subarray(3) : bytes);
    case 'utf16le':
    case 'utf16be': {
      const bom = id === 'utf16le' ? [0xff, 0xfe] : [0xfe, 0xff];
      return new TextDecoder(id === 'utf16le' ? 'utf-16le' : 'utf-16be', { ignoreBOM: true }).decode(startsWith(bytes, bom) ? bytes.subarray(2) : bytes);
    }
    case 'windows1252':
      return new TextDecoder('windows-1252').decode(bytes);
  }
}

export class EncodeError extends Error {
  constructor(
    readonly char: string,
    readonly index: number,
    readonly encoding: WebEncodingId,
  ) {
    super(`“${char}” cannot be saved as ${ENCODINGS.find((e) => e.id === encoding)?.label ?? encoding}.`);
  }
}

let cp1252: Map<string, number> | null = null;
function cp1252Map(): Map<string, number> {
  if (!cp1252) {
    cp1252 = new Map();
    const all = new TextDecoder('windows-1252').decode(Uint8Array.from({ length: 256 }, (_, i) => i));
    for (let i = 0; i < 256; i++) cp1252.set(all[i], i);
  }
  return cp1252;
}

/** Encodes text for saving, adding the byte-order mark the encoding calls for. Throws EncodeError if a character doesn't fit. */
export function encode(text: string, id: WebEncodingId): Uint8Array {
  switch (id) {
    case 'utf8':
      return new TextEncoder().encode(text);
    case 'utf8bom': {
      const body = new TextEncoder().encode(text);
      const out = new Uint8Array(body.length + 3);
      out.set(BOM_UTF8);
      out.set(body, 3);
      return out;
    }
    case 'utf16le':
    case 'utf16be': {
      const out = new Uint8Array(2 + text.length * 2);
      const view = new DataView(out.buffer);
      const le = id === 'utf16le';
      view.setUint16(0, 0xfeff, le);
      for (let i = 0; i < text.length; i++) view.setUint16(2 + i * 2, text.charCodeAt(i), le);
      return out;
    }
    case 'windows1252': {
      const map = cp1252Map();
      const out = new Uint8Array(text.length);
      for (let i = 0; i < text.length; i++) {
        const b = map.get(text[i]);
        if (b === undefined) throw new EncodeError(String.fromCodePoint(text.codePointAt(i)!), i, id);
        out[i] = b;
      }
      return out;
    }
  }
}

export function encodingInfo(id: WebEncodingId, exact: boolean): EncodingInfo {
  return {
    id,
    label: ENCODINGS.find((e) => e.id === id)?.label ?? id,
    bom: id === 'utf8bom' || id === 'utf16le' || id === 'utf16be',
    exact,
    guessed: !exact,
  };
}
