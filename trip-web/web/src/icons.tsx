/** A small set of line icons that follow the text colour, so they look the same on every device (emoji do not). */
const PATHS = {
  // sections
  overview: 'M4 11 12 4l8 7M6 9.5V20h12V9.5M10 20v-5h4v5',
  ideas: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z',
  route: 'M5 17a2 2 0 1 0 0 .01M19 7a2 2 0 1 0 0 .01M7 17h6a3 3 0 0 0 0-6h-2a3 3 0 0 1 0-6h6',
  timeline: 'M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7ZM4 10h16M8 3v4M16 3v4',
  decisions: 'M4 6.5 6 8.5 9.5 5M4 16.5l2 2 3.5-3.5M13 7h7M13 17h7',
  plan: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  bookings: 'M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4V8ZM14 6v12',
  budget: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7ZM3 10h18M16 15h2',
  packing: 'M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M5 7h14a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a1 1 0 0 1 1-1ZM9 12h6',
  log: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  // actions
  back: 'M15 5l-7 7 7 7',
  forward: 'M9 5l7 7-7 7',
  up: 'M6 14.5l6-6 6 6',
  down: 'M6 9.5l6 6 6-6',
  close: 'M6 6l12 12M18 6 6 18',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM20 20l-4-4',
  filter: 'M4 7h16M7 12h10M10 17h4',
  map: 'M9 4 3 6.5V20l6-2.5 6 2.5 6-2.5V4l-6 2.5L9 4ZM9 4v13.5M15 6.5V20',
  grid: 'M4 4h7v7H4V4ZM13 4h7v7h-7V4ZM4 13h7v7H4v-7ZM13 13h7v7h-7v-7Z',
  rows: 'M4 5h5v5H4V5ZM12 7.5h8M4 14h5v5H4v-5ZM12 16.5h8',
  text: 'M4 6h16M4 12h16M4 18h10',
  edit: 'M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4',
  share: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14a6.5 6.5 0 0 1 3.5 6',
  export: 'M12 4v11M8 11l4 4 4-4M5 19.5h14',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v5M14 11v5',
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  link: 'M14 5h5v5M19 5l-8 8M17 14v5H5V7h5',
  expand: 'M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5',
  shrink: 'M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5',
  fit: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10ZM12 3v4M12 17v4M3 12h4M17 12h4',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  like: 'M7 11v9H4v-9h3ZM7 11l4-7a2.2 2.2 0 0 1 2.2 2.6L12.6 10H18a2 2 0 0 1 2 2.4l-1.2 6A2 2 0 0 1 16.8 20H7',
  dislike: 'M17 13V4h3v9h-3ZM17 13l-4 7a2.2 2.2 0 0 1-2.2-2.6l.6-3.4H6a2 2 0 0 1-2-2.4l1.2-6A2 2 0 0 1 7.2 4H17',
  // things
  pin: 'M12 21s7-6.1 7-11.5a7 7 0 0 0-14 0C5 14.9 12 21 12 21ZM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3.5 2',
  bed: 'M3 19V6M3 16h18v3M21 16v-3a3 3 0 0 0-3-3h-7v6M7 13a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z',
  warn: 'M12 4 3 19h18L12 4ZM12 10v4M12 17h.01',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v5M12 8h.01',
  // ways to travel
  shinkansen: 'M3 6h8c5 0 9 4.5 10 8a2.5 2.5 0 0 1-2.4 3H3M3 11.5h15.8M12 6v5.5M3 20.5h18',
  train: 'M7 3.5h10a2 2 0 0 1 2 2V15a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5.5a2 2 0 0 1 2-2ZM5 10.5h14M9 13.8h.01M15 13.8h.01M8 17l-2 4M16 17l2 4',
  bus: 'M6 4.5h12a2 2 0 0 1 2 2V17H4V6.5a2 2 0 0 1 2-2ZM4 12h16M7 17v2.5M17 17v2.5M8 14.5h.01M16 14.5h.01',
  flight: 'M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z',
  ferry: 'M5 17l-1.5-4L12 10l8.5 3L19 17M6.5 12V7h11v5M10 7V4h4v3M3 20c1.5 0 1.5-1.2 3-1.2s1.5 1.2 3 1.2 1.5-1.2 3-1.2 1.5 1.2 3 1.2 1.5-1.2 3-1.2 1.5 1.2 3 1.2',
  car: 'M5 12l1.6-4.6A2 2 0 0 1 8.5 6h7a2 2 0 0 1 1.9 1.4L19 12M5 12h14a1.5 1.5 0 0 1 1.5 1.5V17h-17v-3.5A1.5 1.5 0 0 1 5 12ZM6 17v2M18 17v2M7.5 14.5h.01M16.5 14.5h.01',
  taxi: 'M10 6V3.5h4V6M5 12l1.6-4.6A2 2 0 0 1 8.5 6h7a2 2 0 0 1 1.9 1.4L19 12M5 12h14a1.5 1.5 0 0 1 1.5 1.5V17h-17v-3.5A1.5 1.5 0 0 1 5 12ZM6 17v2M18 17v2M7.5 14.5h.01M16.5 14.5h.01',
  walk: 'M13 5.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM8.5 21l2.5-5.5M14.5 21v-4L11.5 14l1-5.5-4 2V14M12.5 8.5l2 3 3 1',
  // kinds of ideas
  temple: 'M3 5c3 1.2 15 1.2 18 0M5.5 10h13M8 6v14M16 6v14M12 6v4',
  sight: 'M4 8h3.5L9 5.5h6L16.5 8H20v11H4V8ZM12 16.5a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z',
  museum: 'M4 9.5 12 4l8 5.5H4ZM6 10v7M10 10v7M14 10v7M18 10v7M4 20h16',
  nature: 'M2.5 19 9 7l4 7 2.5-4 6 9h-19Z',
  food: 'M4 11h16a8 8 0 0 1-5 7.4V20H9v-1.6A8 8 0 0 1 4 11ZM8 8l9-5M10.5 8.5 19 5',
  shopping: 'M5 8h14l-1 12H6L5 8ZM9 8V7a3 3 0 0 1 6 0v1',
  activity: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.5 9.7l5.9-.8L12 3.5Z',
  event: 'M12 9.5V3.5M14.5 11l5-3.5M14.5 13.5l5 2.5M13 15l1.5 5.5M11 15l-1.5 5.5M9.5 13.5l-5 2.5M9.5 11l-5-3.5M12 12.5h.01',
  nightlife: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z',
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg class="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={name === 'grip' || name === 'more' ? 2.6 : 1.8} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  )
}

export const modeIcon = (mode: string): IconName => (mode === 'other' || !(mode in PATHS) ? 'route' : (mode as IconName))
export const categoryIcon = (category: string): IconName => (category === 'transport' ? 'flight' : category === 'other' || !(category in PATHS) ? 'pin' : (category as IconName))
