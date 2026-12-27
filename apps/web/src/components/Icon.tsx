export type IconName =
  | "spark"
  | "send"
  | "plus"
  | "minus"
  | "bag"
  | "arrow"
  | "arrowLeft"
  | "close"
  | "leaf"
  | "clock"
  | "pin"
  | "check"
  | "shield"
  | "search"
  | "user"
  | "home"
  | "star"
  | "alert"
  | "sliders"
  | "refresh"
  | "trash";

const PATHS: Record<IconName, string> = {
  spark:
    "M12 3l1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Zm6 11 .8 2.2L21 17l-2.2.8L18 20l-.8-2.2L15 17l2.2-.8L18 14Z",
  send: "M21.6 3.4 14.2 21c-.5 1.1-2.1 1-2.4-.2l-1.6-6-6-1.6c-1.2-.3-1.3-1.9-.2-2.4l17.6-7.4ZM20 5 5.1 11.3l6.1 1.6 1.6 6.1L20 5Z",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  bag: "M5 8h14l1 13H4L5 8Zm4 0a3 3 0 0 1 6 0",
  arrow: "M5 12h14m-6-6 6 6-6 6",
  arrowLeft: "M19 12H5m6 6-6-6 6-6",
  close: "M6 6l12 12M18 6 6 18",
  leaf: "M20 4c-8 0-14 3-14 9a6 6 0 0 0 6 6c6 0 8-6 8-15ZM5 20c3-5 6-7 11-10",
  clock: "M12 8v5l3 2m6-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  pin: "M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Zm-5 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
  check: "m5 12 4 4L19 6",
  shield: "M12 3 4 6v6c0 5 3.4 8.7 8 10 4.6-1.3 8-5 8-10V6l-8-3Zm-3 9 2 2 4-4",
  search: "M21 21l-4.35-4.35M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z",
  user: "M20 21a8 8 0 0 0-16 0m8-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z",
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-6.5h-5V21H4a1 1 0 0 1-1-1v-9.5Z",
  star: "m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1-4.4-4.3 6.1-.9L12 3Z",
  alert: "M12 9v4m0 4h.01M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
  sliders: "M4 6h10m4 0h2M4 12h4m4 0h8M4 18h12m4 0h0M14 4v4M8 10v4M16 16v4",
  refresh: "M20 12a8 8 0 1 1-2.3-5.6L20 9m0-5v5h-5",
  trash: "M4 7h16M10 11v6m4-6v6M6 7l1 13a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-13M9 7V4h6v3",
};

export function Icon({
  name,
  size = 18,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  const filled = name === "spark" || name === "star";
  return (
    <svg
      aria-hidden="true"
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={filled ? "1.1" : "1.7"}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
