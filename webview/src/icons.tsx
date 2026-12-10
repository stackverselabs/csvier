/** Minimal 16px stroke icons (currentColor), so they follow the VS Code theme. */
const PATHS: Record<string, string> = {
  search: 'M7 12.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11ZM11 11l3.5 3.5',
  replace: 'M2 4h8M7 1.5 10 4 7 6.5M14 12H6M9 9.5 6 12l3 2.5',
  filter: 'M1.5 2.5h13l-5 6v5l-3 1.5v-6.5l-5-6Z',
  filterOff: 'M1.5 2.5h13l-5 6v5l-3 1.5v-6.5l-5-6ZM1 15 15 1',
  wrap: 'M1.5 3h13M1.5 8h10.5a2.25 2.25 0 0 1 0 4.5H8M9.5 10.5 7.5 12.5l2 2M1.5 13h4',
  rowAdd: 'M1.5 2.5h13v4h-13zM8 9v6M5 12h6',
  rowDel: 'M1.5 2.5h13v4h-13zM5 12h6',
  colAdd: 'M2.5 1.5h4v13h-4zM12 5v6M9 8h6',
  colDel: 'M2.5 1.5h4v13h-4zM9 8h6',
  undo: 'M4 6h6.5a3.5 3.5 0 0 1 0 7H6M6.5 3.5 4 6l2.5 2.5',
  redo: 'M12 6H5.5a3.5 3.5 0 0 0 0 7H10M9.5 3.5 12 6 9.5 8.5',
  panel: 'M1.5 2.5h13v11h-13zM10 2.5v11',
  edit: 'M10.5 2.5l3 3-8 8H2.5v-3l8-8Z',
  popout: 'M9 1.5h5.5V7M14.5 1.5 7.5 8.5M12 9.5v5H1.5V4h5',
  up: 'M3.5 10 8 5.5l4.5 4.5',
  down: 'M3.5 6 8 10.5 12.5 6',
  left: 'M10 3.5 5.5 8l4.5 4.5',
  right: 'M6 3.5 10.5 8 6 12.5',
  close: 'M3.5 3.5l9 9M12.5 3.5l-9 9',
  header: 'M1.5 2.5h13v11h-13zM1.5 6h13M5.5 6v7.5M10.5 6v7.5',
  columns: 'M1.5 2.5h13v11h-13zM6 2.5v11M10.5 2.5v11',
  clear: 'M3 3l10 10M13 3 3 13',
  fit: 'M1.5 8h13M4 5.5 1.5 8 4 10.5M12 5.5l2.5 2.5-2.5 2.5M1.5 2v12M14.5 2v12',
  eye: 'M1 8s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5ZM8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  record: 'M2.5 1.5h11v13h-11zM5 4.5h6M5 7.5h6M5 10.5h4',
  inspect: 'M2.5 1.5h11v13h-11zM5 5h6M5 8h6M5 11h3',
  check: 'M2.5 8.5 6 12l7.5-8',
  move: 'M6 2.5h4v11H6zM1.5 8H4M2.75 6.5 1.25 8l1.5 1.5M12 8h2.5M13.25 6.5 14.75 8l-1.5 1.5',
  lock: 'M3.5 7.5h9v7h-9zM5.5 7.5V5a2.5 2.5 0 0 1 5 0v2.5',
  unlock: 'M3.5 7.5h9v7h-9zM5.5 7.5V5a2.5 2.5 0 0 1 4.9-.7',
  reset: 'M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2 1.5v3.5h3.5',
  dot: 'M8 9.75a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5Z',
  sortAsc: 'M4 13V3M1.5 5.5 4 3l2.5 2.5M9 4h5M9 8h3.5M9 12h2',
  sortDesc: 'M4 3v10M1.5 10.5 4 13l2.5-2.5M9 4h2M9 8h3.5M9 12h5',
  pin: 'M9.5 1.5l5 5-2 .5-3 3 .5 3.5-1.5 1-3-3-3.5 3.5M5.5 8.5l-3-3 1-1.5 3.5.5 3-3 .5-2',
  eyeOff: 'M1 8s2.5-5 7-5c1.3 0 2.4.4 3.4 1M15 8s-2.5 5-7 5c-1.3 0-2.4-.4-3.4-1M2 14 14 2',
  copy: 'M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3',
  expand: 'M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9',
  help: 'M8 14.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM6.2 6.2a1.9 1.9 0 1 1 2.6 1.8c-.5.2-.8.6-.8 1.1v.4M8 11.6v.1',
  info: 'M8 14.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM8 7.5v4M8 4.6v.1',
  calendar: 'M2.5 3.5h11v10h-11zM2.5 6.5h11M5.5 2v3M10.5 2v3',
  hash: 'M6 2 4.5 14M11.5 2 10 14M2.5 5.5h11M2 10.5h11',
  textType: 'M3 4V2.5h10V4M8 2.5v11M6 13.5h4',
  bool: 'M5 4.5h6a3.5 3.5 0 0 1 0 7H5a3.5 3.5 0 0 1 0-7ZM11 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  paragraph: 'M7 13.5v-11h5.5M10.5 2.5v11M7 8.5a3 3 0 0 1 0-6',
  goto: 'M2 8h9M8 4.5 11.5 8 8 11.5M14 3v10',
  collapse: 'M4.5 3.5 9 8l-4.5 4.5M12.5 2.5v11',
  trash: 'M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4',
  more: 'M3.5 6 8 10.5 12.5 6',
  density: 'M2 3h12M2 6.5h12M2 10h12M2 13.5h12',
  view: 'M1 8s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5ZM8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  cut: 'M4.5 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM11.5 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM6 10.5 12 2M10 10.5 4 2',
  paste: 'M5.5 2.5h5v2h-5zM10.5 3.5h2v11h-9v-11h2M6 8h4M6 11h4',
  selectAll: 'M2.5 2.5h11v11h-11zM5 5h6v6H5z',
  list:'M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.5M2.5 8h.5M2.5 12h.5',
  overview:'M2.5 2.5h4.5v4.5H2.5zM9 2.5h4.5v4.5H9zM2.5 9h4.5v4.5H2.5zM9 9h4.5v4.5H9z',
  table: 'M1.5 2.5h13v11h-13zM1.5 6h13M1.5 9.75h13M6 6v7.5',
  file: 'M3.5 1.5h6l3 3v10h-9zM9.5 1.5v3h3M5.5 8h5M5.5 10.5h5M5.5 13h3',
  palette:
    'M8 1.5a6.5 6.5 0 1 0 0 13c.9 0 1.4-.6 1.4-1.3 0-.8-.7-1.2-.7-1.9 0-.7.6-1.2 1.3-1.2h1.8a2.7 2.7 0 0 0 2.7-2.7C14.5 4 11.6 1.5 8 1.5ZM4.4 8h.3M6.1 4.9h.3M9.6 4.9h.3',
  rowColor: 'M1.5 2.5h13v11h-13zM1.5 6.2h13M1.5 9.8h13M3.5 4.3v.1M3.5 8v.1M3.5 11.6v.1',
  scale: 'M1.5 1.5v13M1.5 3.5h5v2h-5M1.5 7h11v2h-11M1.5 10.5h8v2h-8',
  profile: 'M1.5 14.5h13M3 14.5V9.5h2.5v5M6.75 14.5V3h2.5v11.5M10.5 14.5V7H13v7.5',
  clean: 'M12.5 1.5 8.5 8M4 8.5h7.5l1 6h-9.5zM6.5 11v3.5M9 11v3.5',
  export: 'M8 10V1.5M5 4.5 8 1.5l3 3M2.5 8v5.5h11V8',
  save: 'M2.5 2.5h9l2 2v9h-11zM5 2.5v3h5v-3M5 13.5v-4h6v4',
  checks: 'M2.5 1.5h11v13h-11zM5 5.5l1.25 1.25L8.5 4.5M5 10.5l1.25 1.25L8.5 9.5M10 6h1.5M10 11h1.5',
};

export function Icon({ name, size = 16 }: { name: keyof typeof PATHS | string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.3}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="icon"
    >
      <path d={PATHS[name] ?? ''} fill={name === 'dot' ? 'currentColor' : undefined} />
    </svg>
  );
}
