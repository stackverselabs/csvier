import { useLayoutEffect, useRef, useState, type MutableRefObject } from 'react';
import { detectFormat, type ColumnRenderMode, type RenderMode } from './render/detectFormat';
import { RenderedValue, toPopoutHtml } from './render/views';
import { clearHits, countMatches, findRanges, openAncestors, paintHits, revealRange } from './findInView';
import { post } from '../bridge';
import { Icon } from '../icons';

const MODES: { id: RenderMode; label: string }[] = [
  { id: 'raw', label: 'Raw' },
  { id: 'markdown', label: 'Markdown' },
  { id: 'html', label: 'HTML' },
  { id: 'json', label: 'JSON' },
];

type InspectedCell = { r: number; c: number; row: number; colName: string; value: string };

/** Search reached cell `key` (record:column); start at its first match going forward, its last going back. */
export interface FindArrival {
  key: string;
  edge: 'first' | 'last';
  seq: number;
}

/** What the grid's search asks of the Inspector: step through matches inside the shown cell first. */
export interface InspectorFind {
  /** Moves to the next/previous match in this cell; false when there is none left in that direction. */
  step(dir: 1 | -1): boolean;
}

export interface InspectorProps {
  cell: InspectedCell | null;
  columnMode: ColumnRenderMode;
  allowRemoteImages: boolean;
  editable: boolean;
  onSave: (value: string) => void;
  onSetColumnMode: (mode: ColumnRenderMode) => void;
  /** The search box's pattern (with the g flag), or null when there is no search. */
  find?: RegExp | null;
  findArrival?: FindArrival | null;
  findRef?: MutableRefObject<InspectorFind | null>;
  /** Next/previous match: the same as Enter / Shift+Enter in the search box. */
  onFindNext?: (dir: 1 | -1) => void;
}

interface Resume {
  key: string;
  picked: RenderMode | null;
  editing: boolean;
  draft: string;
  scrollTop: number;
  editScrollTop: number;
  selStart: number;
  selEnd: number;
  findCur: number;
  findKey: string;
}

const fresh = (key: string): Resume => ({ key, picked: null, editing: false, draft: '', scrollTop: 0, editScrollTop: 0, selStart: 0, selEnd: 0, findCur: -1, findKey: '' });

/** The last search arrival acted on, so reopening the panel does not jump back to it. */
let usedArrival = -1;

/**
 * How the Inspector was left for the cell it last showed. Collapsing the side panel, closing the drawer or
 * switching panel tabs unmounts it; reopening it on the same cell brings back the scroll position, the picked
 * view and an unsaved edit. (One webview per file, so this is per file.)
 */
let resume: Resume = fresh('');

export function Inspector(props: InspectorProps) {
  if (!props.cell) {
    return <div className="empty-panel">Select a cell to inspect its full content.</div>;
  }
  const key = `${props.cell.r}:${props.cell.c}`;
  // Keyed by cell: another cell starts fresh at the top with its detected view.
  return <InspectorView key={key} cellKey={key} {...props} cell={props.cell} />;
}

function InspectorView({
  cellKey,
  cell,
  columnMode,
  allowRemoteImages,
  editable,
  onSave,
  onSetColumnMode,
  find = null,
  findArrival = null,
  findRef,
  onFindNext,
}: InspectorProps & { cellKey: string; cell: InspectedCell }) {
  const [init] = useState(() => (resume.key === cellKey ? resume : fresh(cellKey)));
  const [picked, setPicked] = useState<RenderMode | null>(init.picked);
  const [editing, setEditing] = useState(init.editing);
  const [draft, setDraft] = useState(init.draft);
  const bodyRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  if (resume.key !== cellKey) resume = fresh(cellKey);
  resume.picked = picked;
  resume.editing = editing;
  resume.draft = draft;

  // Put the view back where it was (runs before paint, so there is no visible jump).
  useLayoutEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = init.scrollTop;
    const ta = textRef.current;
    if (ta) {
      ta.setSelectionRange(init.selStart, init.selEnd);
      ta.scrollTop = init.editScrollTop;
    }
  }, [init]);

  // Keep the edit caret when the textarea goes away (layout cleanup: it is still in the page here).
  useLayoutEffect(() => {
    const ta = textRef.current;
    if (!ta) return;
    return () => {
      resume.selStart = ta.selectionStart;
      resume.selEnd = ta.selectionEnd;
    };
  }, [editing]);

  const value = cell.value;
  const auto = detectFormat(value);
  const mode: RenderMode = picked ?? (columnMode !== 'auto' ? columnMode : auto);
  const lines = value === '' ? 0 : value.split(/\r\n|\n|\r/).length;

  // ---- Search inside the cell ----
  const hitsRef = useRef<Range[]>([]);
  const revealCur = useRef(false);
  const [hits, setHits] = useState({ count: 0, cur: init.findCur });
  const findKey = find ? `${find.source}/${find.flags}` : '';
  const arrivalSeq = findArrival?.key === cellKey ? findArrival.seq : -1;

  // After the view renders (and after the scroll is restored above): find the matches, paint them, and if
  // search just brought us to this cell, go to its first (or last) match instead of the remembered spot.
  useLayoutEffect(() => {
    const root = bodyRef.current;
    const ranges = root && find && !editing ? findRanges(root, find) : [];
    hitsRef.current = ranges;
    if (root && ranges.length) openAncestors(ranges, root);
    // A new query starts with no current match; an edit or reopening the panel keeps it.
    if (resume.findKey !== findKey) resume.findCur = -1;
    resume.findKey = findKey;
    let cur = Math.min(resume.findCur, ranges.length - 1);
    if (arrivalSeq >= 0 && arrivalSeq !== usedArrival) {
      usedArrival = arrivalSeq;
      cur = ranges.length ? (findArrival!.edge === 'first' ? 0 : ranges.length - 1) : -1;
      if (cur >= 0 && root) revealRange(ranges[cur], root);
      else if (root) root.scrollTop = 0;
    } else if (revealCur.current && cur >= 0 && root) revealRange(ranges[cur], root);
    revealCur.current = false;
    resume.findCur = cur;
    paintHits(ranges, cur);
    setHits({ count: ranges.length, cur });
    return clearHits;
  }, [value, mode, editing, findKey, allowRemoteImages, arrivalSeq]); // eslint-disable-line react-hooks/exhaustive-deps

  const goTo = (cur: number) => {
    const ranges = hitsRef.current;
    resume.findCur = cur;
    paintHits(ranges, cur);
    if (bodyRef.current && ranges[cur]) revealRange(ranges[cur], bodyRef.current);
    setHits({ count: ranges.length, cur });
  };

  useLayoutEffect(() => {
    if (!findRef) return;
    findRef.current = {
      step(dir) {
        const n = hitsRef.current.length;
        if (!n) return false;
        const cur = resume.findCur;
        const next = cur < 0 ? (dir === 1 ? 0 : n - 1) : cur + dir;
        if (next < 0 || next >= n) return false;
        goTo(next);
        return true;
      },
    };
    return () => {
      findRef.current = null;
    };
  });

  const sourceHits = find && !editing && hits.count === 0 ? countMatches(value, find) : 0;

  const startEdit = () => {
    setDraft(value);
    resume.editScrollTop = 0;
    resume.selStart = resume.selEnd = 0;
    setEditing(true);
  };
  const save = () => {
    if (draft !== value) onSave(draft);
    setEditing(false);
  };

  return (
    <div className="inspector">
      <div className="inspector-head">
        <div className="inspector-title" title={cell.colName}>
          <strong>{cell.colName}</strong>
          <span className="muted"> · row {cell.row.toLocaleString()}</span>
        </div>
        <div className="muted small">
          {value.length.toLocaleString()} chars · {lines.toLocaleString()} line{lines === 1 ? '' : 's'}
        </div>
      </div>

      <div className="mode-tabs" role="tablist">
        {MODES.map((m) => (
          <button
            key={m.id}
            role="tab"
            aria-selected={mode === m.id && !editing}
            className={mode === m.id && !editing ? 'tab active' : 'tab'}
            onClick={() => {
              setEditing(false);
              setPicked(m.id);
            }}
            title={m.id === auto ? `${m.label} (detected)` : m.label}
          >
            {m.label}
            {m.id === auto && m.id !== 'raw' && <span className="dot" aria-hidden />}
          </button>
        ))}
        <span className="spacer" />
        {editable && !editing && (
          <button className="icon-btn" title="Edit cell text" onClick={startEdit}>
            <Icon name="edit" />
          </button>
        )}
        <button
          className="icon-btn"
          title="Open rendered view in a side tab"
          onClick={() =>
            post({ type: 'popout', title: `${cell.colName} · row ${cell.row}`, html: toPopoutHtml(value, mode, allowRemoteImages) })
          }
        >
          <Icon name="popout" />
        </button>
      </div>

      {find && !editing && (
        <div className="find-line small" role="status">
          <Icon name="search" size={12} />
          {hits.count > 0 ? (
            <>
              <span>
                {hits.cur >= 0
                  ? `${(hits.cur + 1).toLocaleString()} of ${hits.count.toLocaleString()}`
                  : `${hits.count.toLocaleString()} match${hits.count === 1 ? '' : 'es'}`}{' '}
                in this cell
              </span>
              <span className="spacer" />
              <button className="icon-btn" title="Previous match (Shift+Enter / Shift+F3)" onClick={() => onFindNext?.(-1)}>
                <Icon name="up" size={14} />
              </button>
              <button className="icon-btn" title="Next match (Enter / F3)" onClick={() => onFindNext?.(1)}>
                <Icon name="down" size={14} />
              </button>
            </>
          ) : sourceHits > 0 ? (
            <>
              <span className="muted">
                {sourceHits.toLocaleString()} match{sourceHits === 1 ? '' : 'es'} only in the source text (links, markup)
              </span>
              <span className="spacer" />
              <button
                className="btn small-btn"
                onClick={() => {
                  revealCur.current = true;
                  resume.findCur = 0;
                  setPicked('raw');
                }}
              >
                Show Raw
              </button>
            </>
          ) : (
            <span className="muted">No matches in this cell</span>
          )}
        </div>
      )}

      <div className="inspector-body" ref={bodyRef} onScroll={(e) => (resume.scrollTop = e.currentTarget.scrollTop)}>
        {editing ? (
          <div className="editor">
            <textarea
              ref={textRef}
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onScroll={(e) => (resume.editScrollTop = e.currentTarget.scrollTop)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save();
                if (e.key === 'Escape') setEditing(false);
              }}
              spellCheck={false}
            />
            <div className="editor-actions">
              <span className="muted small">Ctrl+Enter to save · Esc to cancel</span>
              <button className="btn" onClick={() => setEditing(false)}>
                Cancel
              </button>
              <button className="btn primary" onClick={save}>
                Save
              </button>
            </div>
          </div>
        ) : (
          <RenderedValue value={value} mode={mode} allowRemoteImages={allowRemoteImages} />
        )}
      </div>

      <div className="inspector-foot">
        <label className="small">
          Column default view:&nbsp;
          <select value={columnMode} onChange={(e) => onSetColumnMode(e.target.value as ColumnRenderMode)}>
            <option value="auto">Auto-detect</option>
            {MODES.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}
