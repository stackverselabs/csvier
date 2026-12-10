/**
 * The open file's text in the browser version, with undo/redo: the part VS Code's TextDocument plays in the extension.
 *
 * Undo steps store the *inverse* of each edit (only the replaced text), not copies of the whole file, so a 40 MB
 * file with hundreds of edits still holds roughly one copy of its text.
 */
import type { WireEdit } from '../../src/shared/messages';

/**
 * A copy of `s` that doesn't keep its parent string alive. V8 returns substrings of 13+ characters as views into
 * the parent, so an undo step holding `text.slice(a, b)` would hold the whole previous version of the file.
 * Concatenating and slicing again forces a flat copy of just these characters.
 */
function detach(s: string): string {
  return s.length < 13 ? s : (' ' + s).slice(1);
}

/** Applies non-overlapping edits (offsets into `text`) in one pass; returns the new text and the edits that undo it. */
export function applyEdits(text: string, edits: readonly WireEdit[]): { text: string; inverse: WireEdit[] } {
  const sorted = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
  const parts: string[] = [];
  const inverse: WireEdit[] = [];
  let pos = 0;
  let delta = 0;
  for (const e of sorted) {
    if (e.start < pos || e.end < e.start || e.end > text.length) throw new RangeError(`Bad edit ${e.start}–${e.end} (text length ${text.length})`);
    parts.push(text.slice(pos, e.start), e.text);
    const at = e.start + delta;
    inverse.push({ start: at, end: at + e.text.length, text: detach(text.slice(e.start, e.end)) });
    delta += e.text.length - (e.end - e.start);
    pos = e.end;
  }
  parts.push(text.slice(pos));
  return { text: parts.join(''), inverse };
}

interface Step {
  /** Edits that move the text to the other side of this step. */
  edits: WireEdit[];
  /** Ids of the text states before and after the step (for the unsaved-changes dot). */
  before: number;
  after: number;
}

export class TextDoc {
  /** Increments on every change, like TextDocument.version; the webview sends edits against it. */
  version = 1;
  private undoStack: Step[] = [];
  private redoStack: Step[] = [];
  private state = 0;
  private nextState = 1;
  private savedState = 0;

  constructor(
    public text: string,
    private readonly maxUndo = 1000,
  ) {}

  edit(edits: readonly WireEdit[]): void {
    if (edits.length === 0) return;
    const r = applyEdits(this.text, edits);
    const before = this.state;
    this.state = this.nextState++;
    this.undoStack.push({ edits: r.inverse, before, after: this.state });
    if (this.undoStack.length > this.maxUndo) this.undoStack.shift();
    this.redoStack.length = 0;
    this.text = r.text;
    this.version++;
  }

  /** Replaces the whole text as one undo step (e.g. converting line endings). */
  replaceAll(text: string): void {
    if (text !== this.text) this.edit([{ start: 0, end: this.text.length, text }]);
  }

  undo(): boolean {
    return this.step(this.undoStack, this.redoStack, 'before');
  }

  redo(): boolean {
    return this.step(this.redoStack, this.undoStack, 'after');
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /** The text differs from what was opened or last saved (undoing back to it clears this). */
  get dirty(): boolean {
    return this.state !== this.savedState;
  }

  markSaved(): void {
    this.savedState = this.state;
  }

  private step(from: Step[], to: Step[], land: 'before' | 'after'): boolean {
    const s = from.pop();
    if (!s) return false;
    const r = applyEdits(this.text, s.edits);
    to.push({ edits: r.inverse, before: s.before, after: s.after });
    this.text = r.text;
    this.state = s[land];
    this.version++;
    return true;
  }
}
