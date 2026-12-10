import { promises as fsp } from 'fs';
import * as vscode from 'vscode';
import type { EncodingInfo } from './shared/messages';

/** Names VS Code shows for its encoding ids (the common ones; others are shown as the id). */
const LABELS: Record<string, string> = {
  utf8: 'UTF-8',
  utf8bom: 'UTF-8 with BOM',
  utf16le: 'UTF-16 LE',
  utf16be: 'UTF-16 BE',
  windows1252: 'Windows 1252',
  windows1250: 'Windows 1250',
  windows1251: 'Windows 1251',
  iso88591: 'ISO 8859-1',
  iso885915: 'ISO 8859-15',
  macroman: 'Mac Roman',
  cp437: 'DOS (CP 437)',
  cp850: 'DOS (CP 850)',
  gbk: 'GBK',
  gb18030: 'GB 18030',
  gb2312: 'GB 2312',
  big5hkscs: 'Big5-HKSCS',
  shiftjis: 'Shift JIS',
  eucjp: 'EUC-JP',
  euckr: 'EUC-KR',
  windows874: 'Windows 874 (Thai)',
};

/** The byte-order mark at the start of a local file, as VS Code's encoding id, or null. */
async function bomOf(path: string): Promise<'utf8bom' | 'utf16le' | 'utf16be' | null> {
  let fh: fsp.FileHandle | undefined;
  try {
    fh = await fsp.open(path, 'r');
    const b = Buffer.alloc(3);
    const { bytesRead } = await fh.read(b, 0, 3, 0);
    if (bytesRead >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return 'utf8bom';
    if (bytesRead >= 2 && b[0] === 0xff && b[1] === 0xfe) return 'utf16le';
    if (bytesRead >= 2 && b[0] === 0xfe && b[1] === 0xff) return 'utf16be';
    return null;
  } catch {
    return null;
  } finally {
    await fh?.close();
  }
}

/**
 * The encoding the document was read with. Newer VS Code reports it (TextDocument.encoding); older versions do
 * not, so it is worked out the way VS Code does it: a byte-order mark wins, otherwise the files.encoding setting.
 */
export async function documentEncoding(doc: vscode.TextDocument): Promise<EncodingInfo> {
  const reported = (doc as unknown as { encoding?: string }).encoding;
  if (reported) return { id: reported, label: LABELS[reported] ?? reported.toUpperCase(), bom: reported === 'utf8bom', exact: true, guessed: false };
  const bom = doc.uri.scheme === 'file' ? await bomOf(doc.uri.fsPath) : null;
  const files = vscode.workspace.getConfiguration('files', doc.uri);
  const id = bom ?? files.get<string>('encoding', 'utf8');
  return {
    id,
    label: LABELS[id] ?? id.toUpperCase(),
    bom: bom !== null,
    exact: bom !== null,
    // With auto-guess on, VS Code may have picked another encoding than the setting.
    guessed: bom === null && files.get<boolean>('autoGuessEncoding', false),
  };
}

export const sameEncoding = (a: EncodingInfo | null, b: EncodingInfo): boolean =>
  !!a && a.id === b.id && a.bom === b.bom && a.exact === b.exact && a.guessed === b.guessed;
