import { useEffect, useReducer, useRef } from 'react';
import type { CustomHeaderProps } from 'ag-grid-react';
import type { GridContext } from './columnDefs';
import type { ColumnType } from '../csv/inferTypes';
import { Icon } from '../icons';

const TYPE_ICON: Record<ColumnType, string> = { number: 'hash', date: 'calendar', boolean: 'bool', text: 'textType' };

export function TypeGlyph({ type, longText }: { type: ColumnType; longText?: boolean }) {
  const icon = type === 'text' && longText ? 'paragraph' : TYPE_ICON[type];
  const label = type === 'text' && longText ? 'long text' : type;
  return (
    <span className={`type-glyph t-${type}`} title={label} aria-label={label}>
      <Icon name={icon} size={12} />
    </span>
  );
}

/**
 * Column header: type icon, name, filter/sort indicators and a ▾ menu
 * (AG Grid's own column menu is Enterprise-only). Click sorts; Shift+click adds a sort level.
 */
export function HeaderCell(props: CustomHeaderProps & { tooltip?: string }) {
  const ctx = props.context as GridContext;
  const colId = props.column.getColId();
  const c = Number(colId);
  const info = ctx.cols[c];
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  const menuBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const api = props.api;
    const h = () => rerender();
    api.addEventListener('sortChanged', h);
    api.addEventListener('filterChanged', h);
    return () => {
      if (api.isDestroyed()) return;
      api.removeEventListener('sortChanged', h);
      api.removeEventListener('filterChanged', h);
    };
  }, [props.api]);

  const sort = props.column.getSort();
  const sortedCount = sort ? props.api.getColumnState().filter((s) => s.sort).length : 0;
  const sortIndex = props.column.getSortIndex();
  const filtered = props.column.isFilterActive() || ctx.isColFiltered(colId);

  return (
    <div
      className={`hdr${filtered ? ' filtered' : ''}`}
      onClick={(e) => props.enableSorting && props.progressSort(e.shiftKey)}
      onContextMenu={(e) => {
        e.preventDefault();
        ctx.openHeaderMenu(c, e.currentTarget, props, { x: e.clientX, y: e.clientY });
      }}
    >
      {info && <TypeGlyph type={info.type} longText={info.longText} />}
      <span className="hdr-label" title={props.tooltip}>
        {props.displayName}
      </span>
      {filtered && (
        <span className="hdr-flag" title="Filtered">
          <Icon name="filter" size={12} />
        </span>
      )}
      {sort && (
        <span className="hdr-sort" title={`Sorted ${sort === 'asc' ? 'ascending' : 'descending'}`}>
          {sort === 'asc' ? '↑' : '↓'}
          {sortedCount > 1 && sortIndex != null ? <sub>{sortIndex + 1}</sub> : null}
        </span>
      )}
      <button
        ref={menuBtn}
        className="hdr-menu"
        title="Column menu"
        aria-label={`Column menu for ${props.displayName}`}
        onClick={(e) => {
          e.stopPropagation();
          ctx.openHeaderMenu(c, menuBtn.current!, props);
        }}
      >
        <Icon name="more" size={14} />
      </button>
    </div>
  );
}
