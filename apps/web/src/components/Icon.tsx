// APC çizgi simgeleri (Tasarım Sistemi 2, Icons grubu): 20 × 20, 1.6 çizgi, `currentColor`.
// APC için çizildi; satıcı simgesi kullanılmaz (ADR 0031).

const ICONS = {
  apps: '<rect x="3.5" y="3.5" width="5" height="5" rx="1"/><rect x="11.5" y="3.5" width="5" height="5" rx="1"/><rect x="3.5" y="11.5" width="5" height="5" rx="1"/><rect x="11.5" y="11.5" width="5" height="5" rx="1"/>',
  home: '<path d="M3.5 9 10 3.5 16.5 9v7a.5.5 0 0 1-.5.5h-3.5v-5h-5v5H4a.5.5 0 0 1-.5-.5z"/>',
  folder:
    '<path d="M2.5 6.5A1.5 1.5 0 0 1 4 5h3.5l2 2H16a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 16 16H4a1.5 1.5 0 0 1-1.5-1.5z"/>',
  file: '<path d="M5.5 3h5.5l3.5 3.5v10a.5.5 0 0 1-.5.5H5.5a.5.5 0 0 1-.5-.5v-13a.5.5 0 0 1 .5-.5z"/><path d="M11 3v3.5h3.5"/>',
  issue: '<circle cx="10" cy="10" r="7"/><path d="M10 6.5v4"/><path d="M10 13.5v.01"/>',
  rfi: '<path d="M3.5 5.5A1.5 1.5 0 0 1 5 4h10a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 15 14H9l-3.5 3v-3H5a1.5 1.5 0 0 1-1.5-1.5z"/><path d="M8.5 7.6a1.5 1.5 0 1 1 2 1.4c-.4.2-.5.5-.5.9"/><path d="M10 11.8v.01"/>',
  form: '<rect x="4.5" y="4" width="11" height="13" rx="1.5"/><path d="M8 3h4v2.5H8z"/><path d="M7.5 9.5h5M7.5 12.5h5"/>',
  review: '<circle cx="10" cy="10" r="7"/><path d="M7 10.2 9 12.2l4-4.4"/>',
  transmittal: '<path d="M3 9.5 17 3.5l-4.5 13-3-5.5z"/><path d="M9.5 11 17 3.5"/>',
  meeting:
    '<rect x="3.5" y="5" width="13" height="11.5" rx="1.5"/><path d="M3.5 8.5h13M7 3.5v3M13 3.5v3"/>',
  members:
    '<circle cx="8" cy="7.5" r="2.5"/><path d="M3.5 16a4.5 4.5 0 0 1 9 0"/><path d="M13 5.2a2.5 2.5 0 0 1 0 4.6M14.5 12.3a4.5 4.5 0 0 1 2 3.7"/>',
  settings:
    '<path d="M3.5 6h8M15.5 6h1M3.5 14h1M8.5 14h8"/><circle cx="13.5" cy="6" r="2"/><circle cx="6.5" cy="14" r="2"/>',
  activity: '<circle cx="10" cy="10" r="7"/><path d="M10 6.5V10l2.5 1.5"/>',
  search: '<circle cx="9" cy="9" r="5"/><path d="m13 13 3.5 3.5"/>',
  bell: '<path d="M5.5 8.5a4.5 4.5 0 0 1 9 0c0 4 1.5 5.5 1.5 5.5H4s1.5-1.5 1.5-5.5z"/><path d="M8.5 16.5a1.5 1.5 0 0 0 3 0"/>',
  plus: '<path d="M10 4.5v11M4.5 10h11"/>',
  pointer: '<path d="M5 3.5 15 9.5l-4.5 1.2-2.2 4.3z"/>',
  area: '<path d="M4 6.5 9 4l7 3.5-2 8-9-1.5z"/><path d="M8 9.5h4M8 12h3"/>',
  angle: '<path d="M4 16.5 14.5 4M4 16.5h12.5"/><path d="M9.5 16.5a5.5 5.5 0 0 0-1.6-3.9"/>',
  section: '<path d="M10 3v14"/><path d="M4 6.5 10 4l6 2.5v7L10 16l-6-2.5z"/>',
  rotate: '<path d="M15.5 10a5.5 5.5 0 1 1-1.6-3.9"/><path d="M14.5 3.5v3h-3"/>',
  minus: '<path d="M4.5 10h11"/>',
  pen: '<path d="m4 16 1-4 8.5-8.5a2.1 2.1 0 0 1 3 3L8 15z"/><path d="m12 5 3 3"/>',
  line: '<path d="M4.5 15.5 15.5 4.5"/>',
  arrow: '<path d="M4.5 15.5 15.5 4.5M9 4.5h6.5V11"/>',
  rect: '<rect x="3.5" y="5.5" width="13" height="9" rx="1"/>',
  ellipse: '<ellipse cx="10" cy="10" rx="6.5" ry="5"/>',
  text: '<path d="M4.5 5V4h11v1M10 4v12M7.5 16h5"/>',
  stamp:
    '<path d="M7.5 9.5V8a2.5 2.5 0 1 1 5 0v1.5l1 2.5h2.5a.5.5 0 0 1 .5.5V15H3.5v-2.5a.5.5 0 0 1 .5-.5h2.5z"/><path d="M4.5 17h11"/>',
  eraser: '<path d="m8.5 16 8-8-4-4-9 9 3 3h9"/><path d="m7 9.5 4 4"/>',
  filter: '<path d="M3.5 5h13l-5 6v4.5l-3 1.5v-6z"/>',
  'chevron-down': '<path d="m6 8 4 4 4-4"/>',
  'chevron-right': '<path d="m8 6 4 4-4 4"/>',
  'chevron-left': '<path d="m12 6-4 4 4 4"/>',
  upload:
    '<path d="M10 13V4M6.5 7.5 10 4l3.5 3.5"/><path d="M4 13v2.5a.5.5 0 0 0 .5.5h11a.5.5 0 0 0 .5-.5V13"/>',
  download:
    '<path d="M10 4v9M6.5 9.5 10 13l3.5-3.5"/><path d="M4 13v2.5a.5.5 0 0 0 .5.5h11a.5.5 0 0 0 .5-.5V13"/>',
  more: '<g fill="currentColor" stroke="none"><circle cx="5" cy="10" r="1.25"/><circle cx="10" cy="10" r="1.25"/><circle cx="15" cy="10" r="1.25"/></g>',
  close: '<path d="m5.5 5.5 9 9M14.5 5.5l-9 9"/>',
  check: '<path d="m5 10.5 3 3 7-7"/>',
  sort: '<path d="m7 8 3-3 3 3M7 12l3 3 3-3"/>',
  lock: '<rect x="5" y="9" width="10" height="7.5" rx="1.5"/><path d="M7 9V7a3 3 0 0 1 6 0v2"/>',
  eye: '<path d="M2.5 10S5 5 10 5s7.5 5 7.5 5-2.5 5-7.5 5-7.5-5-7.5-5z"/><circle cx="10" cy="10" r="2.2"/>',
  pin: '<path d="M10 17.5s5-4.6 5-8.5a5 5 0 0 0-10 0c0 3.9 5 8.5 5 8.5z"/><circle cx="10" cy="9" r="1.8"/>',
  ruler:
    '<path d="M3 13.5 13.5 3l3.5 3.5L6.5 17z"/><path d="m6 10.5 1.5 1.5M8.5 8l1.5 1.5M11 5.5 12.5 7"/>',
  markup: '<path d="m4 16 1-4 8.5-8.5 3 3L8 15z"/><path d="m12 5 3 3"/>',
  cloud: '<path d="M6 15.5a3.5 3.5 0 0 1-.6-6.9 4.5 4.5 0 0 1 8.7-.6 3.8 3.8 0 0 1 .4 7.5z"/>',
  layers:
    '<path d="M10 3.5 16.5 7 10 10.5 3.5 7z"/><path d="m3.5 10.5 6.5 3.5 6.5-3.5"/><path d="m3.5 13.5 6.5 3.5 6.5-3.5"/>',
  cube: '<path d="M10 2.5 16.5 6v8L10 17.5 3.5 14V6z"/><path d="M3.5 6 10 9.5 16.5 6M10 9.5v8"/>',
  compare:
    '<rect x="3" y="4" width="6" height="12" rx="1"/><rect x="11" y="4" width="6" height="12" rx="1"/>',
  fit: '<path d="M3.5 7.5v-4h4M12.5 3.5h4v4M16.5 12.5v4h-4M7.5 16.5h-4v-4"/>',
  grid: '<rect x="3.5" y="3.5" width="5.5" height="5.5" rx="1.5"/><rect x="11" y="3.5" width="5.5" height="5.5" rx="1.5"/><rect x="3.5" y="11" width="5.5" height="5.5" rx="1.5"/><rect x="11" y="11" width="5.5" height="5.5" rx="1.5"/>',
  list: '<path d="M7.5 5.5h9M7.5 10h9M7.5 14.5h9"/><path d="M3.5 5.5h.01M3.5 10h.01M3.5 14.5h.01"/>',
  sidebar: '<rect x="3" y="4" width="14" height="12" rx="2"/><path d="M8 4v12"/>',
  command:
    '<path d="M7.5 7.5h5v5h-5z"/><path d="M7.5 7.5V6a1.5 1.5 0 1 0-1.5 1.5zM12.5 7.5V6A1.5 1.5 0 1 1 14 7.5zM7.5 12.5V14A1.5 1.5 0 1 1 6 12.5zM12.5 12.5V14a1.5 1.5 0 1 0 1.5-1.5z"/>',
  hand: '<path d="M7 10V5.5a1.25 1.25 0 0 1 2.5 0V9M9.5 9V4.5a1.25 1.25 0 0 1 2.5 0V9M12 9V5.5a1.25 1.25 0 0 1 2.5 0V12a5 5 0 0 1-5 5h-.6a4 4 0 0 1-3.2-1.6L3.6 12.6a1.2 1.2 0 0 1 1.8-1.6L7 12.5"/>',
  logout: '<path d="M8 4.5H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h3"/><path d="M12 7l3 3-3 3M15 10H8"/>',
} as const;

export type IconName = keyof typeof ICONS;

/** Süs simgesi ekran okuyucudan gizlenir; tek içerikse `label` verilir */
export function Icon({
  name,
  size = 18,
  label,
}: {
  name: IconName;
  size?: number;
  label?: string;
}) {
  return (
    <svg
      className="apc-icon"
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      // Sabit, depodaki çizimler (kullanıcı girdisi değil)
      dangerouslySetInnerHTML={{ __html: ICONS[name] }}
    />
  );
}
