import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

/**
 * Overlay infrastructure shared by every floating surface in the product
 * (profile menu, date pickers, dialogs, toasts, tours).
 *
 * All overlays render into a single `#overlay-root` element placed directly
 * under <body> by the root layout. That element never creates a stacking
 * context, so each overlay's z-index (from the centralized scale in app.css:
 * dropdown 40 · backdrop 50 · modal 60 · toast 70 · tooltip 80) competes at
 * the document root — never inside a clipped `overflow: hidden` band or a
 * transformed card.
 */

/** The dedicated portal host rendered by root.tsx (falls back to <body>). */
export function getOverlayRoot(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  return document.getElementById("overlay-root") ?? document.body;
}

/** Renders children into the overlay root once the host is available. */
export function Portal({
  children,
  container,
}: {
  children: React.ReactNode;
  /** Optional host element (e.g. a per-corner toast column). */
  container?: HTMLElement | null;
}) {
  // Resolve the portal host synchronously on the client. A menu only mounts
  // after it is opened, so the initial render can already place it in the
  // overlay root; waiting for an effect painted the panel offscreen first and
  // delayed its measured position by a frame.
  const [host, setHost] = useState<HTMLElement | null>(
    () =>
      container ?? (typeof document !== "undefined" ? getOverlayRoot() : null),
  );

  useEffect(() => {
    if (container) {
      setHost(container);
      return;
    }
    setHost(getOverlayRoot());
  }, [container]);

  if (!host) return null;
  return createPortal(children, host);
}

export type FloatingAlign = "start" | "end";

/**
 * Fixed-position placement for a floating element anchored to a trigger.
 * Positions are viewport coordinates, so the floating element is immune to
 * ancestor overflow clipping and transformed containers. It flips above the
 * trigger when there is not enough room below and re-measures on scroll,
 * resize and content size changes.
 */
export function useFloatingPosition({
  open,
  triggerRef,
  floatingRef,
  offset = 8,
  align = "start",
  minWidth,
  matchWidth = false,
  estimatedHeight,
}: {
  open: boolean;
  triggerRef: RefObject<HTMLElement | null>;
  floatingRef: RefObject<HTMLElement | null>;
  offset?: number;
  align?: FloatingAlign;
  minWidth?: number;
  matchWidth?: boolean;
  /** Height used for the flip decision before the panel has been measured. */
  estimatedHeight?: number;
}): CSSProperties | null {
  const [style, setStyle] = useState<CSSProperties | null>(null);

  const update = useCallback(() => {
    const trigger = triggerRef.current;
    const floating = floatingRef.current;
    // Wait until the portaled panel is actually in the DOM: measuring an
    // estimated size would paint the menu in one spot and then jump to another.
    if (!trigger || !floating) return;

    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;

    // A matchWidth panel paints at the trigger's width on the first frame;
    // measuring its natural width before that made end-aligned/RTL menus
    // appear sideways for a frame and then jump into place.
    const width = matchWidth
      ? Math.max(rect.width, minWidth ?? 0)
      : Math.max(floating.offsetWidth || 0, minWidth ?? 0) || rect.width;
    const height = floating.offsetHeight || estimatedHeight || 0;

    const rtl = getComputedStyle(trigger).direction === "rtl";
    // "start" aligns the inline-start edges: right edge in RTL, left in LTR.
    const startAligned = align === "start";
    let left: number;
    if (startAligned) {
      left = rtl ? rect.right - width : rect.left;
    } else {
      left = rtl ? rect.left : rect.right - width;
    }
    left = Math.min(
      Math.max(margin, left),
      Math.max(margin, vw - width - margin),
    );

    let top = rect.bottom + offset;
    const fitsBelow = top + height <= vh - margin;
    const above = rect.top - offset - height;
    if (!fitsBelow && above >= margin) {
      top = above;
    } else if (!fitsBelow && height) {
      top = Math.max(margin, vh - height - margin);
    }

    const next: CSSProperties = {
      position: "fixed",
      top: Math.round(top),
      left: Math.round(left),
      ...(matchWidth ? { width: Math.round(rect.width) } : null),
      ...(minWidth ? { minWidth } : null),
    };
    // Avoid re-rendering when a scroll/resize did not change the final box.
    setStyle((prev) =>
      prev &&
      prev.top === next.top &&
      prev.left === next.left &&
      prev.width === next.width &&
      prev.minWidth === next.minWidth
        ? prev
        : next,
    );
  }, [
    align,
    estimatedHeight,
    matchWidth,
    minWidth,
    offset,
    floatingRef,
    triggerRef,
  ]);

  useLayoutEffect(() => {
    if (!open) {
      setStyle(null);
      return;
    }
    let raf = 0;
    let attempts = 0;
    let observer: ResizeObserver | undefined;
    // The portal mounts its children in an effect, so check for the panel on
    // the next frames, then observe it for content-driven size changes.
    const attach = () => {
      const floating = floatingRef.current;
      if (!floating) {
        if (attempts++ < 12) raf = window.requestAnimationFrame(attach);
        return;
      }
      update();
      if (typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(update);
        observer.observe(floating);
      }
    };
    attach();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      observer?.disconnect();
    };
  }, [open, update, floatingRef]);

  return style;
}

/**
 * Dismiss behaviour for floating panels: pointer-down outside the trigger and
 * panel, Escape (returns focus to the trigger) and an optional route change.
 * Listeners use the capture phase so stopping propagation inside the panel
 * cannot leave a menu stuck open.
 */
export function useDismissable({
  open,
  onClose,
  triggerRef,
  floatingRef,
  closeOnOutside = true,
}: {
  open: boolean;
  onClose: () => void;
  triggerRef: RefObject<HTMLElement | null>;
  floatingRef: RefObject<HTMLElement | null>;
  closeOnOutside?: boolean;
}) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!closeOnOutside) return;
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (floatingRef.current?.contains(target)) return;
      onCloseRef.current();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onCloseRef.current();
      triggerRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, closeOnOutside, triggerRef, floatingRef]);
}

let scrollLockCount = 0;
let scrollLockPrevious: string | null = null;

/**
 * Locks page scrolling while a modal or drawer is open. Nested layers share a
 * single reference-counted lock so closing the inner modal (or closing the
 * outer one first) never restores a stale overflow value and leaves the page
 * stuck unscrollable.
 */
export function useScrollLock(active: boolean) {
  useEffect(() => {
    if (!active || typeof document === "undefined") return;
    if (scrollLockCount === 0) {
      scrollLockPrevious = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    scrollLockCount += 1;
    return () => {
      scrollLockCount = Math.max(0, scrollLockCount - 1);
      if (scrollLockCount === 0) {
        document.body.style.overflow = scrollLockPrevious ?? "";
        scrollLockPrevious = null;
      }
    };
  }, [active]);
}
