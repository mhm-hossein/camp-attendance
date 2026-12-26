import { useCallback, useSyncExternalStore } from "react";
import { Icon } from "./icons";
import { cn } from "./ui/cn";
import { TextSwap } from "./animations/text-swap";

const STORAGE_KEY = "camp-theme";
const THEME_EVENT = "camp-theme-change";

function subscribeTheme(onChange: () => void) {
  window.addEventListener(THEME_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(THEME_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function getThemeSnapshot() {
  return document.documentElement.classList.contains("dark");
}

function getServerThemeSnapshot() {
  return false;
}

/** Shared light/dark state. The `<html class="dark">` attribute is the source
 *  of truth so every toggle on the page stays in sync. Reading it through
 *  `useSyncExternalStore` gives dropdown menus mounted in dark mode the real
 *  state on their first render, so the switch never flashes light then slides
 *  to dark. */
function useThemeState() {
  const dark = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getServerThemeSnapshot,
  );

  const toggle = useCallback(() => {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    document.documentElement.style.colorScheme = next ? "dark" : "light";
    try {
      localStorage.setItem(STORAGE_KEY, next ? "dark" : "light");
    } catch {
      // storage may be unavailable; the toggle still works for this session
    }
    window.dispatchEvent(new Event(THEME_EVENT));
  }, []);

  return { dark, toggle };
}

/**
 * Light/dark switch. `surface` sits on cards and light top bars; `navy` is
 * for the fixed navy brand bands (home header, auth aside).
 */
export function ThemeToggle({
  tone = "surface",
  className,
}: {
  tone?: "surface" | "navy";
  className?: string;
}) {
  const { dark, toggle } = useThemeState();

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? "حالت روز" : "حالت شب"}
      aria-pressed={dark}
      title={dark ? "حالت روز" : "حالت شب"}
      className={cn(
        "inline-flex h-11 w-11 items-center justify-center rounded-lg border transition-colors sm:h-9 sm:w-9",
        tone === "navy"
          ? "border-white/20 bg-white/10 text-white hover:bg-white/15"
          : "border-ink-200 bg-card text-ink-600 hover:border-ink-300 hover:bg-ink-50 hover:text-ink-900",
        className,
      )}
    >
      <Icon name={dark ? "sun" : "moon"} className="h-4 w-4" />
    </button>
  );
}

/**
 * The same light/dark switch as a full-width dropdown row, so it can live
 * inside the account menu instead of occupying its own header button.
 */
export function ThemeMenuItem({ className }: { className?: string }) {
  const { dark, toggle } = useThemeState();

  return (
    <button
      type="button"
      role="menuitem"
      onClick={toggle}
      aria-label={dark ? "حالت روز" : "حالت شب"}
      aria-pressed={dark}
      className={cn(
        "flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold text-ink-700 outline-none transition-colors hover:bg-brand-50 hover:text-brand-800 focus-visible:bg-brand-50 focus-visible:text-brand-800 sm:min-h-0 sm:px-2.5",
        className,
      )}
    >
      <Icon name={dark ? "sun" : "moon"} className="h-4 w-4 text-ink-500" />
      <span className="min-w-0 flex-1 text-start">
        <TextSwap
          value={dark ? "حالت روز" : "حالت شب"}
          options={["حالت شب", "حالت روز"]}
          align="start"
        />
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "relative h-4 w-7 shrink-0 rounded-full transition-colors",
          dark ? "bg-brand-700" : "bg-ink-300",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 h-3 w-3 rounded-full bg-white shadow-sm transition-all",
            dark ? "start-3.5" : "start-0.5",
          )}
        />
      </span>
    </button>
  );
}
