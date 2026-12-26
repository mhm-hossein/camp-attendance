import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { Link } from "react-router";
import {
  DEFAULT_HALL,
  SEAT_HALLS,
  getHall,
  hallForSeat,
  isHallId,
  type HallId,
} from "~/shared/seat-layout";
import { toPersianDigits } from "~/shared/persian";
import { cn } from "./ui";
import { Icon } from "./icons";

export type SeatTone = "empty" | "reserved" | "present" | "pending";

export type SeatCell = {
  tone: SeatTone;
  title?: string;
  subtitle?: string;
  disabled?: boolean;
};

const badgeTone: Record<SeatTone, string> = {
  empty: "bg-ink-100 text-ink-500 ring-1 ring-ink-200",
  reserved: "bg-warning-600 text-white",
  present: "bg-success-600 text-white",
  pending: "bg-info-500 text-white",
};

const cellTone: Record<SeatTone, string> = {
  empty: "border-ink-200 bg-card",
  reserved: "border-warning-200 bg-warning-50",
  present: "border-success-200 bg-success-50",
  pending: "border-info-200 bg-info-50",
};

/**
 * Graphical seat layout shared by the admin seat map, the public home page and
 * the member seat picker. Pass `onSelect` to turn cells into buttons.
 */
export function SeatMapGrid({
  seats,
  onSelect,
  selected,
  compact = false,
  wrapLabels = false,
  hall = DEFAULT_HALL,
  highlightSeat = null,
  seatHref,
  printMode = false,
  fluid = false,
  ariaLabel = "چیدمان صندلی‌ها",
}: {
  seats: Map<number, SeatCell>;
  onSelect?: (seatNo: number) => void;
  selected?: number | null;
  compact?: boolean;
  wrapLabels?: boolean;
  hall?: HallId;
  highlightSeat?: number | null;
  ariaLabel?: string;
  /** Admin-only: link occupied cells to the member's profile. */
  seatHref?: (seatNo: number) => string | null;
  /** Print-sized cells (mm) so a whole hall fits on one A4 page. */
  printMode?: boolean;
  /** Let desktop cells shrink slightly on narrow screens so a hall fits whole. */
  fluid?: boolean;
}) {
  const layout = getHall(hall);
  const occupiedRows = new Set([
    ...layout.slots.map((slot) => slot.row),
    ...(layout.entrance ? [layout.entrance.row] : []),
  ]);
  const occupiedCols = new Set([
    ...layout.slots.map((slot) => slot.col),
    ...(layout.entrance ? [layout.entrance.col] : []),
  ]);
  // Seat cells are deliberately large so both the number and the reserving
  // member's name are easy to read. Only the empty worksheet rows/columns
  // (desk gaps and aisles) stay narrow — the cells themselves never shrink.
  const blankRowSize = layout.rowGap
    ? compact
      ? "0.2rem"
      : layout.rowGap.normal
    : compact
      ? "0.2rem"
      : "0.5rem";
  const rowSizes = Array.from({ length: layout.rows }, (_, index) =>
    occupiedRows.has(index + 1)
      ? printMode
        ? "8mm"
        : compact
          ? "1.75rem"
          : fluid
            ? "3rem"
            : "3.5rem"
      : printMode
        ? "1.5mm"
        : blankRowSize,
  );
  const wrapRef = useRef<HTMLDivElement>(null);
  const [wrapWidth, setWrapWidth] = useState(0);
  useLayoutEffect(() => {
    if (!fluid) {
      setWrapWidth(0);
      return;
    }
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => setWrapWidth(Math.floor(el.clientWidth));
    measure();
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(measure)
        : null;
    observer?.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [fluid]);

  // Fluid maps keep one seat width shared by every hall: it is sized so the
  // widest hall (hall 1: 7 occupied columns, one aisle column and seven gaps)
  // fits the container. Narrower halls stay at that same seat width instead of
  // stretching to fill the row, and aisle columns keep their fixed width.
  const rem =
    typeof window !== "undefined"
      ? parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      : 16;
  const wideViewport =
    typeof window === "undefined" ||
    window.matchMedia("(min-width: 640px)").matches;
  const gapPx = (wideViewport ? 0.25 : 0.125) * rem;
  const aisleCol = compact ? "0.15rem" : "0.7rem";
  const aislePx = (compact ? 0.15 : 0.7) * rem;
  const fluidCellWidth =
    fluid && wrapWidth > 0
      ? Math.max(
          28,
          Math.floor(((wrapWidth - aislePx - 7 * gapPx) / 7) * 100) / 100,
        )
      : null;
  const colSizes = Array.from({ length: layout.cols }, (_, index) =>
    occupiedCols.has(index + 1)
      ? printMode
        ? "22mm"
        : compact
          ? fluid
            ? fluidCellWidth
              ? `${fluidCellWidth}px`
              : "minmax(0, 1fr)"
            : "2.75rem"
          : fluid
            ? fluidCellWidth
              ? `${fluidCellWidth}px`
              : "minmax(0, 1fr)"
            : "10rem"
      : printMode
        ? "1mm"
        : aisleCol,
  );
  const highlightRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!highlightSeat) return;
    const timer = window.setTimeout(() => {
      highlightRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "center",
        inline: "center",
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [highlightSeat, hall]);

  return (
    <div ref={wrapRef} className="overflow-x-auto">
      <div
        role="group"
        aria-label={ariaLabel}
        dir="rtl"
        className={cn(
          "mx-auto grid gap-0.5 sm:gap-1",
          fluid && !fluidCellWidth ? "w-full" : "w-max",
          printMode && "seat-print",
        )}
        style={{
          gridTemplateRows: rowSizes
            .map((size) => (printMode ? size : `minmax(${size}, auto)`))
            .join(" "),
          gridTemplateColumns: colSizes.join(" "),
        }}
      >
        {layout.entrance ? (
          <div
            key="entrance"
            aria-label={layout.entrance.label}
            style={{
              gridRow: layout.entrance.row,
              gridColumn: layout.entrance.col,
            }}
            className="flex min-w-0 items-center justify-center rounded border border-dashed border-brand-300 bg-brand-50 px-0.5 text-center text-[0.4375rem] font-bold leading-tight text-brand-700 sm:text-[0.625rem] lg:text-xs"
          >
            {layout.entrance.label}
          </div>
        ) : null}
        {layout.slots.map((slot) => {
          const cell = seats.get(slot.seatNo) ?? { tone: "empty" as const };
          const isSelected = selected === slot.seatNo;
          const isHighlighted = highlightSeat === slot.seatNo;
          const disabled = Boolean(
            onSelect && (cell.disabled || cell.tone !== "empty"),
          );
          const interactive = Boolean(onSelect) && !disabled;
          const compactCell = compact || fluid;
          const className = cn(
            "flex min-w-0 items-center rounded border px-0.5 py-0.5 text-center transition",
            printMode && cell.tone === "empty"
              ? "justify-start"
              : "justify-center",
            compactCell ? "gap-0.5" : "gap-0.5 sm:gap-1 sm:rounded-md sm:px-1",
            isSelected
              ? "border-brand-500 bg-brand-50 ring-2 ring-brand-500/30"
              : cellTone[cell.tone],
            interactive && "hover:border-brand-400 hover:bg-brand-50/60",
            disabled && "cursor-not-allowed",
            isHighlighted && "seat-highlight",
          );

          const body = (
            <>
              <span
                className={cn(
                  "seat-cell-number flex shrink-0 items-center justify-center rounded-md font-extrabold tabular",
                  compact
                    ? "h-4 min-w-4 px-0.5 text-[0.5625rem]"
                    : fluid
                      ? "h-5 min-w-5 px-0.5 text-[0.625rem] sm:h-6 sm:min-w-6 sm:text-[0.6875rem]"
                      : "h-6 min-w-6 px-1 text-[0.6875rem] sm:h-7 sm:min-w-7 sm:text-xs",
                  isSelected ? "bg-brand-700 text-white" : badgeTone[cell.tone],
                )}
              >
                {toPersianDigits(slot.seatNo)}
              </span>
              {!compact && !(printMode && cell.tone === "empty") ? (
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      "seat-cell-name block font-semibold",
                      wrapLabels || !compact
                        ? "break-words leading-tight"
                        : "truncate",
                      compact
                        ? "text-[0.6875rem]"
                        : fluid
                          ? "text-[0.6875rem] sm:text-[0.75rem]"
                          : "text-xs sm:text-sm",
                      cell.tone === "empty" && !isSelected
                        ? "font-medium text-ink-500"
                        : "text-ink-800",
                    )}
                  >
                    {cell.title ?? (cell.tone === "empty" ? "خالی" : "رزرو")}
                  </span>
                </span>
              ) : null}
            </>
          );

          const href =
            !onSelect && cell.tone !== "empty" && seatHref
              ? seatHref(slot.seatNo)
              : null;

          if (onSelect) {
            const seatLabel = `صندلی ${toPersianDigits(slot.seatNo)} — ${cell.title ?? (cell.tone === "empty" ? "خالی" : "رزرو")}`;
            return (
              <button
                key={slot.seatNo}
                type="button"
                data-tone={cell.tone}
                ref={
                  isHighlighted
                    ? (node) => {
                        highlightRef.current = node;
                      }
                    : undefined
                }
                data-seat={slot.seatNo}
                style={{ gridRow: slot.row, gridColumn: slot.col }}
                className={className}
                onClick={() => interactive && onSelect(slot.seatNo)}
                disabled={disabled}
                aria-pressed={isSelected}
                aria-label={seatLabel}
              >
                {body}
              </button>
            );
          }

          const linkClass = cn(
            className,
            "hover:border-brand-400 hover:bg-brand-50/60",
          );
          const linkStyle = { gridRow: slot.row, gridColumn: slot.col };
          const linkLabel = `صندلی ${toPersianDigits(slot.seatNo)} — ${cell.title ?? "رزرو"} — نمایش پروفایل عضو`;
          return href ? (
            href.startsWith("/") ? (
              <Link
                key={slot.seatNo}
                data-tone={cell.tone}
                ref={
                  isHighlighted
                    ? (node) => {
                        highlightRef.current = node;
                      }
                    : undefined
                }
                data-seat={slot.seatNo}
                to={href}
                style={linkStyle}
                className={linkClass}
                title={cell.title ? "نمایش پروفایل عضو" : undefined}
                aria-label={linkLabel}
              >
                {body}
              </Link>
            ) : (
            <a
              key={slot.seatNo}
              data-tone={cell.tone}
              ref={
                isHighlighted
                  ? (node) => {
                      highlightRef.current = node;
                    }
                  : undefined
              }
              data-seat={slot.seatNo}
              href={href}
              style={linkStyle}
              className={linkClass}
              title={cell.title ? "نمایش پروفایل عضو" : undefined}
              aria-label={linkLabel}
            >
              {body}
            </a>
            )
          ) : (
            <div
              key={slot.seatNo}
              data-tone={cell.tone}
              ref={
                isHighlighted
                  ? (node) => {
                      highlightRef.current = node;
                    }
                  : undefined
              }
              data-seat={slot.seatNo}
              style={{ gridRow: slot.row, gridColumn: slot.col }}
              className={className}
            >
              {body}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function SeatHallTabs({
  active,
  onChange,
  counts,
  hiddenHalls = [],
  disabledHalls = [],
  panelId,
}: {
  active: HallId;
  onChange: (hall: HallId) => void;
  counts?: Partial<Record<HallId, number>>;
  hiddenHalls?: HallId[];
  disabledHalls?: HallId[];
  /** The tabpanel the tabs control, for `aria-controls`/`aria-labelledby`. */
  panelId?: string;
}) {
  const tabs = SEAT_HALLS.filter((hall) => !hiddenHalls.includes(hall.id));

  const onTabKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    currentHall: HallId,
  ) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
      return;
    }
    event.preventDefault();
    const index = tabs.findIndex((hall) => hall.id === currentHall);
    if (index < 0) return;
    let next = index;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else if (event.key === "ArrowLeft") next = (index + 1) % tabs.length;
    else next = (index - 1 + tabs.length) % tabs.length;
    const nextHall = tabs[next];
    if (!nextHall) return;
    onChange(nextHall.id);
    const list = event.currentTarget.parentElement;
    list
      ?.querySelector<HTMLButtonElement>(`[data-hall="${nextHall.id}"]`)
      ?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label="انتخاب سالن"
      className="no-print flex flex-wrap items-center justify-center gap-1.5"
    >
      {tabs.map((hall) => {
        const selected = hall.id === active;
        const disabled = disabledHalls.includes(hall.id);
        return (
          <button
            key={hall.id}
            type="button"
            role="tab"
            data-hall={hall.id}
            id={panelId ? `${panelId}-tab-${hall.id}` : undefined}
            aria-controls={panelId}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onKeyDown={(event) => onTabKeyDown(event, hall.id)}
            onClick={() => onChange(hall.id)}
            className={cn(
              "inline-flex h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-bold transition sm:h-9",
              disabled
                ? selected
                  ? "border-danger-500 bg-danger-500 text-white"
                  : "border-danger-200 bg-danger-50/70 text-danger-700 hover:border-danger-300 hover:bg-danger-50"
                : selected
                  ? "border-brand-600 bg-brand-700 text-white"
                  : "border-ink-200 bg-card text-ink-600 hover:border-brand-300 hover:text-brand-700",
            )}
          >
            {disabled ? <Icon name="lock" className="h-3.5 w-3.5" /> : null}
            {hall.name}
            {typeof counts?.[hall.id] === "number" ? (
              <span
                className={cn(
                  "rounded px-1 text-[0.625rem] font-extrabold tabular",
                  selected
                    ? "bg-white/20 text-white"
                    : "bg-ink-100 text-ink-500",
                )}
              >
                {toPersianDigits(counts[hall.id] ?? 0)}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** Hall tabs plus the layout for the selected hall, with local tab state. */
export function SeatMapExplorer({
  seats,
  onSelect,
  selected,
  compact = false,
  wrapLabels = false,
  initialHall,
  highlightSeat = null,
  ariaLabel,
  showTabs = true,
  counts,
  hiddenHalls = [],
  disabledHalls = [],
  seatHref,
  fluid = false,
}: {
  seats: Map<number, SeatCell>;
  onSelect?: (seatNo: number) => void;
  selected?: number | null;
  compact?: boolean;
  wrapLabels?: boolean;
  initialHall?: HallId | null;
  highlightSeat?: number | null;
  ariaLabel?: string;
  showTabs?: boolean;
  counts?: Partial<Record<HallId, number>>;
  hiddenHalls?: HallId[];
  /** Visible halls whose seats are temporarily locked by the admin. */
  disabledHalls?: HallId[];
  seatHref?: (seatNo: number) => string | null;
  /** Shrink desktop cells a little on narrow screens so a hall fits whole. */
  fluid?: boolean;
}) {
  const hallFor = (seat: number | null | undefined) => {
    const found = seat ? hallForSeat(seat) : null;
    return found && !hiddenHalls.includes(found) ? found : null;
  };
  const firstAvailableHall =
    SEAT_HALLS.find(
      (hall) =>
        !hiddenHalls.includes(hall.id) && !disabledHalls.includes(hall.id),
    )?.id ?? DEFAULT_HALL;
  const selectedHall =
    hallFor(selected) ??
    hallFor(highlightSeat) ??
    (isHallId(initialHall) && !hiddenHalls.includes(initialHall)
      ? initialHall
      : null) ??
    firstAvailableHall;
  const [active, setActive] = useState<HallId>(selectedHall);
  const hallLocked = disabledHalls.includes(active);
  const panelId = useId();

  useEffect(() => {
    if (highlightSeat) {
      const hall = hallFor(highlightSeat);
      if (hall) setActive(hall);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightSeat]);

  useEffect(() => {
    if (selected) {
      const hall = hallFor(selected);
      if (hall) setActive(hall);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  return (
    <div className="space-y-3">
      {showTabs ? (
        <SeatHallTabs
          active={active}
          onChange={setActive}
          counts={counts}
          hiddenHalls={hiddenHalls}
          disabledHalls={disabledHalls}
          panelId={panelId}
        />
      ) : null}
      <div className="relative">
        <div
          id={panelId}
          role="tabpanel"
          aria-labelledby={showTabs ? `${panelId}-tab-${active}` : undefined}
          aria-hidden={hallLocked || undefined}
          className={cn(
            hallLocked &&
              "pointer-events-none select-none opacity-60 blur-[3px] saturate-50",
          )}
        >
          <SeatMapGrid
            seats={seats}
            onSelect={hallLocked ? undefined : onSelect}
            selected={selected}
            compact={compact}
            wrapLabels={wrapLabels}
            hall={active}
            seatHref={hallLocked ? undefined : seatHref}
            highlightSeat={highlightSeat}
            fluid={fluid}
            ariaLabel={ariaLabel ?? `چیدمان صندلی‌های ${getHall(active).name}`}
          />
        </div>
        {hallLocked ? (
          <div
            role="status"
            className="absolute inset-0 z-10 flex items-center justify-center p-3"
          >
            <div className="flex max-w-sm flex-col items-center gap-2.5 rounded-2xl border border-danger-200 bg-card/95 px-5 py-4 text-center shadow-pop">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-danger-50 text-danger-600 ring-1 ring-inset ring-danger-200 dark:bg-danger-500/10 dark:text-danger-300 dark:ring-danger-500/30">
                <Icon name="lock" className="h-5 w-5" />
              </span>
              <p className="text-xs font-bold leading-6 text-ink-800">
                انتخاب صندلی در این سالن موقتاً توسط مدیر محدود شده است.
              </p>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function SeatLegend({
  items,
}: {
  items: Array<{ tone: SeatTone | "selected"; label: string }>;
}) {
  const dot: Record<SeatTone | "selected", string> = {
    empty: "bg-card ring-1 ring-ink-300",
    reserved: "bg-warning-400",
    present: "bg-success-500",
    pending: "bg-info-500",
    selected: "bg-brand-700",
  };
  return (
    <div className="no-print flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
      {items.map((item) => (
        <span
          key={item.label}
          className="flex items-center gap-1.5 text-[0.625rem] font-semibold text-ink-600 sm:text-[0.6875rem]"
        >
          <span className={cn("h-2.5 w-2.5 rounded-full", dot[item.tone])} />
          {item.label}
        </span>
      ))}
    </div>
  );
}
