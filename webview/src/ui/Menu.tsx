import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../icons';

export interface ActionItem {
  kind?: 'item';
  label: ReactNode;
  icon?: string;
  shortcut?: string;
  /** Shows a check (toggle) or dot (radio) in the icon slot. */
  checked?: boolean;
  radio?: boolean;
  disabled?: boolean;
  danger?: boolean;
  title?: string;
  onClick?: () => void;
  submenu?: MenuItem[];
}

export type MenuItem = ActionItem | { kind: 'sep' } | { kind: 'header'; label: ReactNode };

export interface MenuState {
  x: number;
  y: number;
  items: MenuItem[];
  /** Align the menu's right edge to x instead of its left edge. */
  alignRight?: boolean;
}

const isAction = (m: MenuItem): m is ActionItem => m.kind === undefined || m.kind === 'item';

/** Keeps a fixed-position box inside the viewport (flips up/left when needed). */
function useClamp(ref: React.RefObject<HTMLElement | null>,x: number, y: number, alignRight?: boolean) {
  const [pos, setPos] = useState({ left: x, top: y, ready: false });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    let left = alignRight ? x - r.width : x;
    let top = y;
    if (left + r.width > window.innerWidth - 4) left = Math.max(4, window.innerWidth - r.width - 4);
    if (left < 4) left = 4;
    if (top + r.height > window.innerHeight - 4) top = Math.max(4, Math.min(y, window.innerHeight) - r.height - 4);
    setPos({ left, top, ready: true });
  }, [x, y, alignRight, ref]);
  return pos;
}

function MenuList({ items, x, y, alignRight, onClose, depth }: { items: MenuItem[]; x: number; y: number; alignRight?: boolean; onClose: () => void; depth: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const pos = useClamp(ref, x, y, alignRight);
  const [active, setActive] = useState(-1);
  const [sub, setSub] = useState<{ index: number; x: number; y: number } | null>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (depth === 0) ref.current?.focus();
  }, [depth]);

  const enabled = items.map((m, i) => (isAction(m) && !m.disabled ? i : -1)).filter((i) => i >= 0);

  const openSub = (i: number) => {
    const el = itemRefs.current[i];
    if (!el) return;
    const r = el.getBoundingClientRect();
    setSub({ index: i, x: r.right - 2, y: r.top - 4 });
  };

  const activate = (i: number) => {
    const m = items[i];
    if (!isAction(m) || m.disabled) return;
    if (m.submenu) return openSub(i);
    onClose();
    m.onClick?.();
  };

  const onKey = (e: React.KeyboardEvent) => {
    const pos = enabled.indexOf(active);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive(enabled[(pos + 1) % enabled.length] ?? -1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(enabled[(pos - 1 + enabled.length) % enabled.length] ?? -1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (active >= 0) activate(active);
    } else if (e.key === 'ArrowRight' && active >= 0) {
      const m = items[active];
      if (isAction(m) && m.submenu) openSub(active);
    } else if (e.key === 'Escape' || (e.key === 'ArrowLeft' && depth > 0)) {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };

  useEffect(() => {
    if (active >= 0) itemRefs.current[active]?.focus();
  }, [active]);

  const subItem = sub ? items[sub.index] : null;

  return (
    <>
      <div
        ref={ref}
        className="menu"
        role="menu"
        tabIndex={-1}
        onKeyDown={onKey}
        style={{ left: pos.left, top: pos.top, visibility: pos.ready ? 'visible' : 'hidden' }}
        onContextMenu={(e) => e.preventDefault()}
      >
        {items.map((m, i) => {
          if (m.kind === 'sep') return <div key={i} className="menu-sep" role="separator" />;
          if (m.kind === 'header') return <div key={i} className="menu-header">{m.label}</div>;
          return (
            <button
              key={i}
              ref={(el) => {
                itemRefs.current[i] = el;
              }}
              role={m.radio ? 'menuitemradio' : m.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'}
              aria-checked={m.checked}
              aria-haspopup={m.submenu ? 'menu' : undefined}
              className={`menu-item${m.danger ? ' danger' : ''}${active === i ? ' active' : ''}`}
              disabled={m.disabled}
              title={m.title}
              onMouseEnter={() => {
                setActive(i);
                if (m.submenu) openSub(i);
                else setSub(null);
              }}
              onClick={() => activate(i)}
            >
              <span className="menu-icon">
                {m.checked ? <Icon name={m.radio ? 'dot' : 'check'} size={14} /> : m.icon ? <Icon name={m.icon} size={14} /> : null}
              </span>
              <span className="menu-label">{m.label}</span>
              {m.shortcut && <span className="menu-shortcut">{m.shortcut}</span>}
              {m.submenu && <Icon name="right" size={12} />}
            </button>
          );
        })}
      </div>
      {sub && subItem && isAction(subItem) && subItem.submenu && (
        <MenuList items={subItem.submenu} x={sub.x} y={sub.y} onClose={onClose} depth={depth + 1} />
      )}
    </>
  );
}

/** A floating menu (header ▾, right-click, toolbar dropdowns). Closes on outside click, Esc, scroll or selection. */
export function Menu({ state, onClose }: { state: MenuState; onClose: () => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) onClose();
    };
    const blur = () => onClose();
    // Defer so the click that opened the menu does not close it.
    const t = window.setTimeout(() => {
      window.addEventListener('mousedown', down, true);
      window.addEventListener('blur', blur);
      window.addEventListener('resize', blur);
    }, 0);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('mousedown', down, true);
      window.removeEventListener('blur', blur);
      window.removeEventListener('resize', blur);
    };
  }, [onClose]);
  return (
    <div ref={rootRef} className="menu-root">
      <MenuList items={state.items} x={state.x} y={state.y} alignRight={state.alignRight} onClose={onClose} depth={0} />
    </div>
  );
}

/** A floating panel anchored at a point (values filter, rename, go to row). */
export function Popover({ x, y, onClose, children, className, alignRight }: { x: number; y: number; onClose: () => void; children: ReactNode; className?: string; alignRight?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const pos = useClamp(ref, x, y, alignRight);
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const t = window.setTimeout(() => {
      window.addEventListener('mousedown', down, true);
      window.addEventListener('keydown', key);
    }, 0);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('mousedown', down, true);
      window.removeEventListener('keydown', key);
    };
  }, [onClose]);
  return (
    <div ref={ref} className={`floating ${className ?? ''}`} style={{ left: pos.left, top: pos.top, visibility: pos.ready ? 'visible' : 'hidden' }}>
      {children}
    </div>
  );
}
