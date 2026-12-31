import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/**
 * Atomic GPU crossfade for Light <-> Dark theme changes using View Transitions API.
 * Keeps the old snapshot opaque underneath while fading the new snapshot 0 -> 1
 * so there is zero mid-dissolve brightness dip or per-element stagger.
 */
export function transitionThemeChange(applyDom: () => void): void {
  if (
    typeof document === "undefined" ||
    prefersReducedMotion() ||
    typeof document.startViewTransition !== "function"
  ) {
    applyDom();
    return;
  }

  const root = document.documentElement;
  root.classList.add("theme-transitioning");
  root.setAttribute("data-theme-transition", "");

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    root.classList.remove("theme-transitioning");
    root.removeAttribute("data-theme-transition");
  };

  try {
    const vt = document.startViewTransition(() => {
      applyDom();
    });
    vt.ready.catch(() => {});
    vt.finished.catch(() => {}).finally(cleanup);
  } catch {
    cleanup();
    applyDom();
  }
}

/**
 * Tracks navigation/tab direction without triggering extra render loops.
 * On initial mount `hasChanged` is false so views never double-animate on load.
 */
export function useDirection(value: number): {
  dir: 1 | -1;
  hasChanged: boolean;
  changeKey: number;
} {
  const prevRef = useRef<number>(value);
  const dirRef = useRef<1 | -1>(1);
  const hasChangedRef = useRef<boolean>(false);
  const changeKeyRef = useRef<number>(0);

  if (value !== prevRef.current) {
    dirRef.current = value >= prevRef.current ? 1 : -1;
    hasChangedRef.current = true;
    changeKeyRef.current += 1;
    prevRef.current = value;
  }

  return {
    dir: dirRef.current,
    hasChanged: hasChangedRef.current,
    changeKey: changeKeyRef.current,
  };
}

/**
 * Keeps non-Radix floating surfaces (such as the Vietnamese date calendar popover)
 * mounted long enough for their CSS exit animation, cancelling cleanly on rapid reopen.
 */
export function usePresence(
  open: boolean,
  exitMs = 100,
): { mounted: boolean; state: "open" | "closed" } {
  const [mounted, setMounted] = useState(open);
  const [state, setState] = useState<"open" | "closed">(open ? "open" : "closed");
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (open) {
      setMounted(true);
      setState("open");
      return;
    }

    if (!mounted) {
      setState("closed");
      return;
    }

    if (prefersReducedMotion()) {
      setState("closed");
      setMounted(false);
      return;
    }

    setState("closed");
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setMounted(false);
    }, exitMs);

    return () => {
      if (timerRef.current != null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [open, exitMs, mounted]);

  return { mounted, state };
}

interface IndicatorGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
  animate: boolean;
}

/**
 * Pure offsetLeft/offsetWidth + ResizeObserver sliding indicator for variable-width tracks.
 * Immune to ancestor transforms, avoids scaleX distortion, and never flies in from (0, 0).
 */
export function useSlidingIndicator(
  activeKey: string | number | null,
  options?: { axis?: "both" | "x" },
) {
  const axis = options?.axis ?? "both";
  const containerRef = useRef<HTMLDivElement | null>(null);
  const measuredRef = useRef(false);
  const [geometry, setGeometry] = useState<IndicatorGeometry | null>(null);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || activeKey == null) {
      setGeometry(null);
      return;
    }

    const measure = (allowAnimate: boolean) => {
      const target = container.querySelector<HTMLElement>(
        '[data-indicator-active="true"]',
      );
      if (!target) {
        setGeometry(null);
        return;
      }

      const containerRect = container.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const nextX =
        targetRect.left - containerRect.left + container.scrollLeft;
      const nextY =
        targetRect.top - containerRect.top + container.scrollTop;
      const nextW = targetRect.width;
      const nextH = targetRect.height;

      const shouldAnimate =
        allowAnimate && measuredRef.current && !prefersReducedMotion();

      measuredRef.current = true;
      setGeometry((prev) => {
        if (
          prev &&
          prev.x === nextX &&
          prev.y === nextY &&
          prev.width === nextW &&
          prev.height === nextH &&
          prev.animate === shouldAnimate
        ) {
          return prev;
        }
        return {
          x: nextX,
          y: nextY,
          width: nextW,
          height: nextH,
          animate: shouldAnimate,
        };
      });
    };

    measure(true);

    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      measure(false);
    });
    ro.observe(container);
    const activeTarget = container.querySelector<HTMLElement>(
      '[data-indicator-active="true"]',
    );
    if (activeTarget) ro.observe(activeTarget);

    return () => {
      ro.disconnect();
    };
  }, [activeKey, axis]);

  const indicatorStyle: CSSProperties = geometry
    ? axis === "x"
      ? {
          transform: `translate3d(${geometry.x}px, 0, 0)`,
          width: `${geometry.width}px`,
          opacity: 1,
          transition: geometry.animate
            ? "transform 170ms var(--ease-out), width 170ms var(--ease-out)"
            : "none",
        }
      : {
          transform: `translate3d(${geometry.x}px, ${geometry.y}px, 0)`,
          width: `${geometry.width}px`,
          height: `${geometry.height}px`,
          opacity: 1,
          transition: geometry.animate
            ? "transform 170ms var(--ease-out), width 170ms var(--ease-out), height 170ms var(--ease-out)"
            : "none",
        }
    : {
        opacity: 0,
        transition: "none",
      };

  return {
    containerRef,
    indicatorStyle,
    ready: geometry != null,
  };
}
