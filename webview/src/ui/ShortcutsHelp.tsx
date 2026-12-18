import { useEffect, useRef } from 'react';
import { Icon } from '../icons';

const GROUPS: { title: string; keys: [string, string][] }[] = [
  {
    title: 'Search & navigate',
    keys: [
      ['Ctrl+F', 'Search all cells'],
      ['Enter / F3', 'Next match'],
      ['Shift+Enter / Shift+F3', 'Previous match'],
      ['Ctrl+H', 'Find & replace'],
      ['Ctrl+G', 'Go to row'],
      ['Arrow keys, Page Up/Down, Home/End', 'Move around the grid'],
    ],
  },
  {
    title: 'Edit',
    keys: [
      ['Enter / F2 / double-click', 'Edit cell'],
      ['Shift+Enter / Alt+Enter (while editing)', 'New line in the cell'],
      ['Delete', 'Clear selected cells'],
      ['Ctrl+C / Ctrl+X / Ctrl+V', 'Copy / cut / paste (Excel-compatible)'],
      ['Ctrl+Shift+C', 'Copy selection with header'],
      ['Alt+↓', "Type into this column's filter; Enter or Esc goes back to the cell"],
      ['Ctrl+Shift+V', 'Paste as plain text: into one cell, nothing split (more in right-click → Paste special)'],
      ['Ctrl+Z / Ctrl+Y', 'Undo / redo'],
    ],
  },
  {
    title: 'Select',
    keys: [
      ['Drag / Shift+click', 'Select a block of cells'],
      ['Shift+arrows', 'Extend the selection'],
      ['Ctrl+Shift+arrows', 'Extend to the edge'],
      ['Click # / drag #', 'Select whole rows'],
      ['Ctrl+A', 'Select all'],
      ['Esc', 'Back to a single cell'],
    ],
  },
  {
    title: 'Sort & panels',
    keys: [
      ['Click header', 'Sort (click again to reverse, third click clears)'],
      ['Shift+click header', 'Add a sort level'],
      ['Right-click', 'Cell or header menu'],
      ['Ctrl+↑ / Ctrl+↓ (Record panel)', 'Previous / next row'],
      ['?', 'This help'],
    ],
  },
];

export function ShortcutsHelp({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" tabIndex={-1} ref={ref}>
        <div className="modal-head">
          <h3>Keyboard shortcuts</h3>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        <div className="modal-body shortcuts">
          {GROUPS.map((g) => (
            <section key={g.title}>
              <h4>{g.title}</h4>
              <dl>
                {g.keys.map(([k, v]) => (
                  <div key={k}>
                    <dt>
                      {k.split(' / ').map((part, i) => (
                        <span key={i}>
                          {i > 0 && <span className="muted"> / </span>}
                          <kbd>{part}</kbd>
                        </span>
                      ))}
                    </dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
