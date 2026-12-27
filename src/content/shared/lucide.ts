export const HANDSHAKE_PATHS =
  '<path d="m11 17 2 2a1 1 0 1 0 3-3"/>' +
  '<path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4"/>' +
  '<path d="m21 3 1 11h-2"/>' +
  '<path d="M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3"/>' +
  '<path d="M3 4h8"/>';

export const SWORDS_PATHS =
  '<polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5"/>' +
  '<line x1="13" x2="19" y1="19" y2="13"/>' +
  '<line x1="16" x2="20" y1="16" y2="20"/>' +
  '<line x1="19" x2="21" y1="21" y2="19"/>' +
  '<polyline points="14.5 6.5 18 3 21 3 21 6 17.5 9.5"/>' +
  '<line x1="5" x2="9" y1="14" y2="18"/>' +
  '<line x1="7" x2="4" y1="17" y2="20"/>' +
  '<line x1="3" x2="5" y1="19" y2="21"/>';

export const ARROW_PATHS = '<path d="M7 7h10v10"/><path d="M7 17 17 7"/>';
export const CALENDAR_PATHS =
  '<path d="M8 2v4"/><path d="M16 2v4"/>' +
  '<rect width="18" height="18" x="3" y="4" rx="2"/>' +
  '<path d="M3 10h18"/>';

export const FLAME_PATHS =
  '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>';
export const TREND_UP_PATHS =
  '<polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/>' + '<polyline points="16 7 22 7 22 13"/>';
export const TREND_DOWN_PATHS =
  '<polyline points="22 17 13.5 8.5 8.5 13.5 2 7"/>' + '<polyline points="16 17 22 17 22 11"/>';
export const ACTIVITY_PATHS = '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>';
export const ZIGZAG_PATHS =
  '<polyline points="2 17 6 9 10 17 14 9 18 15"/>' + '<polyline points="14.1 14.2 18 15 18.8 11.1"/>';

export function svgIcon(paths: string, size: number, cls = ""): string {
  return (
    `<svg${cls ? ` class="${cls}"` : ""} xmlns="http://www.w3.org/2000/svg"` +
    ` width="${size}" height="${size}" viewBox="0 0 24 24" fill="none"` +
    ' stroke="currentColor" stroke-width="2" stroke-linecap="round"' +
    ` stroke-linejoin="round" aria-hidden="true">${paths}</svg>`
  );
}
