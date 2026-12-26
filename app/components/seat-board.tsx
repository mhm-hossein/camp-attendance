import { useEffect, useState } from "react";
import { SeatLegend, SeatMapExplorer, type SeatCell, type SeatTone } from "./seat-map";
import type { HallId } from "~/shared/seat-layout";

/** Compact the whole seat map on small screens so the entire hall fits. */
function useIsMobile(): boolean {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 640px)");
    const update = () => setMobile(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return mobile;
}

/**
 * Client wrapper around the seat map. It listens for `#seat-<number>` links
 * (used by the attendance list) and briefly highlights the matching seat.
 */
export function SeatBoard({
  seats,
  counts,
  legend,
  compact,
  wrapLabels,
  onSelect,
  selected,
  initialHall,
  hiddenHalls,
  disabledHalls,
  seatHref,
  fluid,
}: {
  seats: Map<number, SeatCell>;
  counts?: Partial<Record<HallId, number>>;
  legend?: Array<{ tone: SeatTone | "selected"; label: string }>;
  compact?: boolean;
  wrapLabels?: boolean;
  onSelect?: (seatNo: number) => void;
  selected?: number | null;
  initialHall?: HallId | null;
  hiddenHalls?: HallId[];
  /** Visible halls whose seats are temporarily locked by the admin. */
  disabledHalls?: HallId[];
  seatHref?: (seatNo: number) => string | null;
  /** Shrink desktop cells a little on narrow screens so a hall fits whole. */
  fluid?: boolean;
}) {
  const [highlight, setHighlight] = useState<number | null>(null);
  const isMobile = useIsMobile();

  useEffect(() => {
    let startTimer: ReturnType<typeof setTimeout> | undefined;
    let clearTimer: ReturnType<typeof setTimeout> | undefined;

    const clear = () => {
      if (startTimer) clearTimeout(startTimer);
      if (clearTimer) clearTimeout(clearTimer);
      setHighlight(null);
    };

    const apply = (explicitSeat?: number) => {
      const match = window.location.hash.match(/^#seat-(\d+)$/);
      const seat = explicitSeat ?? (match ? Number(match[1]) : NaN);
      if (!Number.isFinite(seat)) {
        clear();
        return;
      }
      clear();
      // Show the location briefly, then return the seat to its normal style.
      startTimer = setTimeout(() => {
        setHighlight(seat);
        clearTimer = setTimeout(() => setHighlight(null), 3500);
      }, 40);
    };

    // Clicking the same name again leaves the hash unchanged, so no
    // `hashchange` fires. Handle those clicks explicitly.
    const onLinkClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const link = target?.closest<HTMLAnchorElement>("a[href*='#seat-']");
      if (!link) return;
      const href = link.getAttribute("href") ?? "";
      const fragment = href.slice(href.indexOf("#seat-") + 1);
      const match = fragment.match(/^seat-(\d+)$/);
      if (!match) return;
      const seat = Number(match[1]);
      if (!Number.isFinite(seat)) return;
      if (window.location.hash === `#seat-${seat}`) apply(seat);
    };

    const onHashChange = () => apply();

    apply();
    window.addEventListener("hashchange", onHashChange);
    document.addEventListener("click", onLinkClick);
    return () => {
      window.removeEventListener("hashchange", onHashChange);
      document.removeEventListener("click", onLinkClick);
      if (startTimer) clearTimeout(startTimer);
      if (clearTimer) clearTimeout(clearTimer);
    };
  }, []);

  return (
    <div className="space-y-3">
      <SeatMapExplorer
        seats={seats}
        counts={counts}
        onSelect={onSelect}
        selected={selected}
        compact={compact || isMobile}
        wrapLabels={wrapLabels && !isMobile && !compact}
        initialHall={initialHall}
        hiddenHalls={hiddenHalls}
        disabledHalls={disabledHalls}
        seatHref={seatHref}
        highlightSeat={highlight}
        fluid={fluid || isMobile}
      />
      {legend ? <SeatLegend items={legend} /> : null}
    </div>
  );
}
