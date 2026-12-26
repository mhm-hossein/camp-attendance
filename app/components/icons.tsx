import type { SVGProps } from "react";

export type IconName =
  | "check"
  | "check-circle"
  | "clock"
  | "calendar"
  | "user"
  | "users"
  | "seat"
  | "download"
  | "plus"
  | "search"
  | "logout"
  | "chevron-left"
  | "chevron-right"
  | "chevron-down"
  | "warning"
  | "edit"
  | "trash"
  | "card"
  | "settings"
  | "list"
  | "home"
  | "arrow-left"
  | "arrow-right"
  | "refresh"
  | "x"
  | "eye"
  | "eye-off"
  | "menu"
  | "shield"
  | "clipboard"
  | "inbox"
  | "lock"
  | "lock-open"
  | "phone"
  | "school"
  | "spark"
  | "printer"
  | "ticket"
  | "attachment"
  | "barcode"
  | "qr"
  | "log"
  | "info"
  | "moon"
  | "sun"
  | "message"
  | "send"
  | "bell"
  | "check-check"
  | "user-plus"
  | "login"
  | "key"
  | "more";

const paths: Record<IconName, React.ReactNode> = {
  check: <path d="M5 12.5l4.5 4.5L19 6.5" />,
  "check-circle": (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12.3l2.7 2.7L16.5 9" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5.2l3.4 2" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2.5" />
      <path d="M8 3v4M16 3v4M3 10h18" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="3.6" />
      <path d="M5 20c.7-3.4 3.5-5.4 7-5.4s6.3 2 7 5.4" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 20c.5-3.2 2.9-5.2 6-5.2s5.5 2 6 5.2" />
      <path d="M15.5 5.2a3.2 3.2 0 0 1 0 6.1M17 14.8c2.1.6 3.5 2.3 3.9 4.7" />
    </>
  ),
  seat: (
    <>
      <path d="M7 10V6.5A2.5 2.5 0 0 1 9.5 4h5A2.5 2.5 0 0 1 17 6.5V10" />
      <rect x="5" y="10" width="14" height="7" rx="2" />
      <path d="M7 17v3M17 17v3" />
    </>
  ),
  download: (
    <>
      <path d="M12 4v11M7.5 10.5L12 15l4.5-4.5" />
      <path d="M5 19.5h14" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
    </>
  ),
  logout: (
    <>
      <path d="M14 5H7a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h7" />
      <path d="M17 9l3 3-3 3M20 12h-9" />
    </>
  ),
  "chevron-left": <path d="M14.5 5l-7 7 7 7" />,
  "chevron-right": <path d="M9.5 5l7 7-7 7" />,
  "chevron-down": <path d="M6 9.5l6 6 6-6" />,
  warning: (
    <>
      <path d="M12 4.5 21 20H3L12 4.5z" />
      <path d="M12 10v4.5M12 17.2v.1" />
    </>
  ),
  edit: (
    <>
      <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z" />
      <path d="M13.5 7l3 3" />
    </>
  ),
  trash: (
    <>
      <path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13" />
      <path d="M10 11v5M14 11v5" />
    </>
  ),
  card: (
    <>
      <rect x="3" y="6" width="18" height="13" rx="2.5" />
      <path d="M3 10.5h18M7 15h4" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.88l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15 4.6a1.7 1.7 0 0 0 1.88-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.13.4.5.68.93.68H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1.32z" />
    </>
  ),
  list: <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.1M3.5 12h.1M3.5 18h.1" />,
  home: (
    <>
      <path d="M4 11l8-6.5 8 6.5v8a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19v-8z" />
      <path d="M9.5 20v-5h5v5" />
    </>
  ),
  "arrow-left": <path d="M20 12H4M9.5 6.5 4 12l5.5 5.5" />,
  "arrow-right": <path d="M4 12h16M14.5 6.5 20 12l-5.5 5.5" />,
  refresh: (
    <>
      <path d="M20 11a8 8 0 1 0-2.3 6.4" />
      <path d="M20 5v6h-6" />
    </>
  ),
  x: <path d="M6 6l12 12M18 6L6 18" />,
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  "eye-off": (
    <>
      <path d="M4 4l16 16" />
      <path d="M9.5 5.9A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3.2 4M6.4 7.9A16.7 16.7 0 0 0 2.5 12S6 18.5 12 18.5c1.2 0 2.3-.2 3.2-.7" />
      <path d="M10 10a2.8 2.8 0 0 0 4 4" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  shield: (
    <>
      <path d="M12 3l7 3v5.5c0 4.3-2.9 7.6-7 9.5-4.1-1.9-7-5.2-7-9.5V6l7-3z" />
      <path d="M9 12l2 2 4-4" />
    </>
  ),
  clipboard: (
    <>
      <rect x="5" y="4.5" width="14" height="16" rx="2" />
      <path d="M9 4.5V3h6v1.5M9 10h6M9 14h6M9 18h3" />
    </>
  ),
  inbox: (
    <>
      <path d="M4 5h16v14H4z" />
      <path d="M4 13h4l2 3h4l2-3h4" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10" width="14" height="10" rx="2" />
      <path d="M8 10V7.5a4 4 0 0 1 8 0V10" />
    </>
  ),
  "lock-open": (
    <>
      <rect x="5" y="10" width="14" height="10" rx="2" />
      <path d="M8 10V7.5a4 4 0 0 1 7.5-1.7" />
    </>
  ),
  phone: (
    <path d="M7 3.5h3l1.5 4-2 1.5a12 12 0 0 0 5.5 5.5l1.5-2 4 1.5v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 5 5.7 2 2 0 0 1 7 3.5z" />
  ),
  school: (
    <>
      <path d="M3 9.5 12 4l9 5.5" />
      <path d="M5 10.5V19h14v-8.5M9.5 19v-5h5v5" />
    </>
  ),
  spark: (
    <>
      <path d="M12 3v4M12 17v4M3 12h4M17 12h4" />
      <path d="M6.5 6.5l2.5 2.5M15 15l2.5 2.5M17.5 6.5 15 9M9 15l-2.5 2.5" />
    </>
  ),
  printer: (
    <>
      <path d="M7 8V4h10v4" />
      <rect x="4" y="8" width="16" height="8" rx="2" />
      <path d="M7 16h10v4H7z" />
      <path d="M17 11h.01" />
    </>
  ),
  ticket: (
    <>
      <path d="M4 7.5A1.5 1.5 0 0 1 5.5 6h13A1.5 1.5 0 0 1 20 7.5v2a2.5 2.5 0 0 0 0 5v2a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 16.5v-2a2.5 2.5 0 0 0 0-5v-2z" />
      <path d="M12 9v6" />
    </>
  ),
  attachment: (
    <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
  ),
  barcode: (
    <>
      <path d="M4 5v14M7.5 5v14M11 5v9M14.5 5v14M18 5v9M20.5 5v14" />
    </>
  ),
  qr: (
    <>
      <rect x="4" y="4" width="6" height="6" rx="1.2" />
      <rect x="14" y="4" width="6" height="6" rx="1.2" />
      <rect x="4" y="14" width="6" height="6" rx="1.2" />
      <path d="M14 14h3v3h-3zM18.5 14H20v2M14 18.5V20h2M18.5 18.5H20V20" />
    </>
  ),
  log: (
    <>
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M14 3v5h4" />
      <path d="M9 12h6M9 16h6" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5" />
      <circle cx="12" cy="7.8" r="0.9" fill="currentColor" stroke="none" />
    </>
  ),
  moon: <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  message: (
    <path d="M20 15a3 3 0 0 1-3 3H9l-5 3v-4a3 3 0 0 1-1.5-2.6V7a3 3 0 0 1 3-3h11a3 3 0 0 1 3 3z" />
  ),
  send: (
    <>
      <path d="M9.46 21.69a.5.5 0 0 1-.94-.03l-6.5-19a.5.5 0 0 1 .64-.63l19 6.5a.5.5 0 0 1 .02.94l-7.93 3.18a2 2 0 0 0-1.11 1.11z" />
      <path d="M2.15 2.15 13.09 13.09" />
    </>
  ),
  bell: (
    <>
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.7 21a2 2 0 0 1-3.4 0" />
    </>
  ),
  "check-check": (
    <>
      <path d="M2 13l4 4 8-9" />
      <path d="M10 17l2 2 9-10" />
    </>
  ),
  "user-plus": (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 20c0-3.1 2.5-5.5 5.5-5.5 1.2 0 2.3.4 3.2 1" />
      <path d="M18 8v6M15 11h6" />
    </>
  ),
  login: (
    <>
      <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" />
      <path d="M14 8l4 4-4 4M18 12H9" />
    </>
  ),
  key: (
    <path
      fill="currentColor"
      stroke="none"
      fillRule="evenodd"
      d="M14.64 2.50 L15.36 2.50 L16.30 2.62 L17.28 2.90 L18.00 3.22 L18.78 3.70 L19.46 4.26 L20.12 4.98 L20.68 5.82 L21.06 6.62 L21.34 7.52 L21.48 8.38 L21.50 9.36 L21.40 10.20 L21.24 10.86 L20.96 11.62 L20.50 12.48 L19.92 13.26 L19.14 14.02 L18.18 14.68 L17.28 15.10 L16.30 15.38 L15.36 15.50 L14.68 15.50 L14.14 15.44 L13.00 15.16 L13.00 16.36 L12.88 16.68 L12.68 16.88 L12.36 17.00 L10.50 17.00 L10.50 18.86 L10.46 19.02 L10.28 19.30 L10.02 19.46 L9.86 19.50 L8.00 19.50 L7.98 20.96 L7.80 21.28 L7.52 21.46 L7.38 21.50 L3.14 21.50 L2.98 21.46 L2.72 21.30 L2.60 21.14 L2.50 20.86 L2.50 16.62 L2.54 16.48 L2.74 16.18 L8.68 10.26 L8.50 9.24 L8.50 8.64 L8.60 7.80 L8.90 6.72 L9.14 6.16 L9.50 5.52 L9.88 4.98 L10.54 4.26 L11.22 3.70 L11.82 3.32 L12.62 2.94 L13.28 2.72 L14.04 2.56 L14.64 2.52 Z M14.70 4.00 L14.04 4.08 L13.48 4.22 L12.56 4.62 L11.68 5.24 L11.24 5.68 L10.92 6.08 L10.40 7.00 L10.18 7.62 L10.04 8.28 L10.00 9.30 L10.06 9.82 L10.22 10.46 L10.16 10.84 L9.96 11.12 L4.00 17.06 L4.00 20.00 L6.50 20.00 L6.50 18.64 L6.62 18.32 L6.82 18.12 L7.14 18.00 L9.00 18.00 L9.00 16.14 L9.12 15.82 L9.32 15.62 L9.64 15.50 L11.50 15.50 L11.50 13.92 L11.62 13.62 L11.86 13.40 L12.14 13.30 L12.46 13.32 L12.96 13.58 L13.56 13.80 L14.46 13.98 L15.30 14.00 L16.14 13.88 L16.86 13.66 L17.68 13.24 L18.32 12.76 L18.76 12.32 L19.08 11.92 L19.38 11.44 L19.74 10.64 L19.92 9.96 L20.00 9.32 L19.98 8.44 L19.88 7.86 L19.68 7.20 L19.36 6.52 L18.88 5.82 L18.32 5.24 L17.92 4.92 L17.26 4.52 L16.58 4.24 L16.06 4.10 L15.32 4.00 L14.72 4.00 Z M15.84 6.50 L16.16 6.50 L16.46 6.56 L16.92 6.80 L17.20 7.08 L17.34 7.30 L17.50 7.82 L17.48 8.30 L17.34 8.70 L17.10 9.04 L16.70 9.34 L16.30 9.48 L15.84 9.50 L15.48 9.42 L15.08 9.20 L14.80 8.92 L14.56 8.46 L14.50 8.18 L14.50 7.82 L14.56 7.54 L14.74 7.16 L15.08 6.80 L15.48 6.58 L15.84 6.52 Z"
    />
  ),
  more: (
    <>
      <circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
};

export function Icon({
  name,
  className = "h-5 w-5",
  ...props
}: { name: IconName; className?: string } & Omit<
  SVGProps<SVGSVGElement>,
  "name"
>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...props}
    >
      {paths[name]}
    </svg>
  );
}
