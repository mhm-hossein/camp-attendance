import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * Lightweight entrance for a portaled floating menu: a short translate + fade
 * from the trigger's edge into the panel's final measured box. No clip-path,
 * scale or permanent `will-change` — those forced extra paint passes and made
 * menu text look soft. Coordinates are rounded to whole pixels to avoid
 * sub-pixel text blurring while the animation runs.
 *
 * Returns the running animation (or null when motion is reduced / unavailable)
 * so callers can cancel it if the panel closes early.
 */
export function morphPanelIn(
  panel: HTMLElement | null,
  trigger: HTMLElement | null,
  options?: {
    fromRadius?: number;
    toRadius?: number;
    duration?: number;
    easing?: string;
  },
): Animation | null {
  if (typeof window === "undefined" || !panel || !trigger) return null;
  if (!panel.animate) return null;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    return null;
  }
  // Phones open menus as an immediate response to a tap; skipping the
  // entrance removes the extra frame(s) of wait on slower devices.
  if (window.matchMedia?.("(max-width: 639px)").matches) {
    return null;
  }

  const target = panel.getBoundingClientRect();
  if (!target.width || !target.height) return null;
  const origin = trigger.getBoundingClientRect();
  if (!origin.width || !origin.height) return null;

  const { duration = 150, easing = "cubic-bezier(0.22,1,0.36,1)" } =
    options ?? {};

  // A short in-place rise + fade: moving the panel all the way from the
  // trigger's top/bottom edge made it travel 40-60px and read as a jump.
  // Capping the offset at a few pixels keeps the menu opening where it sits.
  const opensBelow = target.top >= origin.bottom - 4;
  const dy = Math.round(opensBelow ? -6 : 6);

  const from: Keyframe = {
    transform: `translateY(${dy}px)`,
    opacity: 0,
  };
  const to: Keyframe = {
    transform: "translateY(0px)",
    opacity: 1,
  };

  return panel.animate(
    [{ ...from, offset: 0 }, { ...from, opacity: 1, offset: 0.35 }, to],
    { duration, easing, fill: "both" },
  );
}

/**
 * Runs the menu entrance only once the floating panel has received its final
 * measured position, and clears the animation fill when it settles so
 * scrolling/resizing never fights a retained transform.
 */
export function useMorphPanelIn({
  open,
  enabled = true,
  panelRef,
  triggerRef,
  fromRadius,
  toRadius,
  duration,
  easing,
}: {
  open: boolean;
  /** False while the floating panel is still waiting for its position. */
  enabled?: boolean;
  panelRef: RefObject<HTMLElement | null>;
  triggerRef: RefObject<HTMLElement | null>;
  fromRadius?: number;
  toRadius?: number;
  duration?: number;
  easing?: string;
}) {
  const animationRef = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    if (!open || !enabled) {
      animationRef.current?.cancel();
      animationRef.current = null;
      return;
    }

    let disposed = false;
    // Start before paint so the first visible frame is already the animation's
    // starting transform; running this from an effect/rAF painted the panel in
    // its final spot first and then made it jump back toward the trigger.
    const animation = morphPanelIn(panelRef.current, triggerRef.current, {
      fromRadius,
      toRadius,
      duration,
      easing,
    });
    animationRef.current = animation;
    if (animation) {
      animation.finished
        .then(() => {
          // Clear the `fill: both` hold once the end frame equals the panel's
          // own style, so scrolling/resizing and closing never fight it.
          if (!disposed) animation.cancel();
        })
        .catch(() => {
          // Cancelled because the menu closed early.
        });
    }

    return () => {
      disposed = true;
      animationRef.current?.cancel();
      animationRef.current = null;
    };
  }, [
    open,
    enabled,
    panelRef,
    triggerRef,
    fromRadius,
    toRadius,
    duration,
    easing,
  ]);
}
