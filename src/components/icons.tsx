const PATHS = {
  today: 'M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4m8-4v4',
  tasks: 'm4 6 1.5 1.5L8 5m-4 7 1.5 1.5L8 11m-4 7 1.5 1.5L8 17M12 6h8m-8 6h8m-8 6h8',
  ritual: 'M4 12a8 8 0 0 1 13.7-5.6L20 8m0-4v4h-4m4 4a8 8 0 0 1-13.7 5.6L4 16m0 4v-4h4',
  assistant: 'M5 5h14v11h-7l-4 4v-4H5zM9 10.5h.01M12 10.5h.01M15 10.5h.01',
  family: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-6 8c0-3 2.7-5 6-5s6 2 6 5m1-9a2.5 2.5 0 1 0 0-5m1 9c2.5.3 4 2 4 4',
  project: 'M4 7h6l2 2h8v10H4zM8 14h8',
  wish: 'M12 20s-7-4.4-7-9.8A3.9 3.9 0 0 1 12 7.7a3.9 3.9 0 0 1 7 2.5C19 15.6 12 20 12 20Z',
  meal: 'M7 3v7m-3-7v4a3 3 0 0 0 6 0V3M7 10v11M17 3c-2 1-3 4-3 7v3h3m0-10v18',
  more: 'M6 12h.01M12 12h.01M18 12h.01',
  plus: 'M12 5v14M5 12h14',
  close: 'm6 6 12 12M18 6 6 18',
  left: 'm14 6-6 6 6 6',
  right: 'm10 6 6 6-6 6',
}
export function Icon({ name, size = 20 }: { name: keyof typeof PATHS; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  )
}
