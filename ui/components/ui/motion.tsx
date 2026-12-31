import { useEffect, useRef, useState, type ReactNode } from "react";

import { prefersReducedMotion, usePresence } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface CollapseProps {
  open: boolean;
  children: ReactNode;
  className?: string;
  innerClassName?: string;
}

/**
 * Browser-native CSS Grid 0fr <-> 1fr collapsible container with @starting-style.
 * Content mounted with open={true} stays static (no initial expand jitter).
 * Retains last open children during exit so closing panels fade/collapse intact.
 */
export function Collapse({
  open,
  children,
  className,
  innerClassName,
}: CollapseProps) {
  const initialOpenRef = useRef(open);
  const hasToggledRef = useRef(false);
  const lastChildrenRef = useRef<ReactNode>(open ? children : null);

  if (open) {
    lastChildrenRef.current = children;
  }

  if (open !== initialOpenRef.current) {
    hasToggledRef.current = true;
  }

  const { mounted, state } = usePresence(open, 210);
  if (!mounted) return null;

  const isMountStatic = initialOpenRef.current && !hasToggledRef.current;

  return (
    <div
      className={cn("motion-collapse", className)}
      data-state={state}
      data-mount-static={isMountStatic ? "true" : undefined}
    >
      <div className={cn("motion-collapse-inner", innerClassName)}>
        {open ? children : lastChildrenRef.current}
      </div>
    </div>
  );
}

interface PresenceListItem<T> {
  key: string;
  item: T;
  status: "present" | "entering" | "exiting";
}

interface PresenceListProps<T> {
  items: T[];
  getKey: (item: T) => string;
  renderItem: (item: T) => ReactNode;
  className?: string;
  itemClassName?: string;
}

/**
 * Smoothly inserts and removes rows/cards using CSS Grid 0fr <-> 1fr collapse.
 * Initial mount is static. Re-added keys cancel exit immediately (cancellable transitions).
 */
export function PresenceList<T>({
  items,
  getKey,
  renderItem,
  className,
  itemClassName,
}: PresenceListProps<T>) {
  const [entries, setEntries] = useState<PresenceListItem<T>[]>(() =>
    items.map((item) => ({ key: getKey(item), item, status: "present" })),
  );
  const timersRef = useRef<Map<string, number>>(new Map());
  const isFirstRenderRef = useRef(true);
  const getKeyRef = useRef(getKey);
  getKeyRef.current = getKey;

  useEffect(() => {
    return () => {
      for (const id of timersRef.current.values()) {
        window.clearTimeout(id);
      }
      timersRef.current.clear();
    };
  }, []);

  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }

    const keyOf = getKeyRef.current;
    const reduced = prefersReducedMotion();
    const nextMap = new Map<string, T>();
    for (const item of items) {
      nextMap.set(keyOf(item), item);
    }

    const cancelTimer = (key: string) => {
      const t = timersRef.current.get(key);
      if (t != null) {
        window.clearTimeout(t);
        timersRef.current.delete(key);
      }
    };

    if (reduced) {
      for (const key of timersRef.current.keys()) {
        cancelTimer(key);
      }
      setEntries(
        items.map((item) => ({ key: keyOf(item), item, status: "present" })),
      );
      return;
    }

    setEntries((prev) => {
      if (
        prev.length === items.length &&
        prev.every((e, idx) => e.key === keyOf(items[idx]) && e.item === items[idx])
      ) {
        return prev;
      }
      const prevByKey = new Map<string, PresenceListItem<T>>();
      for (const e of prev) prevByKey.set(e.key, e);

      const nextEntries: PresenceListItem<T>[] = [];
      const addedKeys = new Set<string>();

      // Place incoming items in their target order
      for (const item of items) {
        const key = keyOf(item);
        const existing = prevByKey.get(key);
        if (existing) {
          if (existing.status === "exiting") {
            cancelTimer(key);
            nextEntries.push({ key, item, status: "present" });
          } else {
            nextEntries.push({ key, item, status: existing.status });
          }
        } else {
          addedKeys.add(key);
          nextEntries.push({ key, item, status: "entering" });
          cancelTimer(key);
          const tid = window.setTimeout(() => {
            timersRef.current.delete(key);
            setEntries((curr) =>
              curr.map((e) =>
                e.key === key && e.status === "entering"
                  ? { ...e, status: "present" }
                  : e,
              ),
            );
          }, 210);
          timersRef.current.set(key, tid);
        }
      }

      // Keep removed items at their prior relative position while exiting
      for (let i = 0; i < prev.length; i++) {
        const oldEntry = prev[i];
        if (!nextMap.has(oldEntry.key)) {
          const entryToKeep: PresenceListItem<T> = {
            ...oldEntry,
            status: "exiting",
          };
          const insertIdx = Math.min(i, nextEntries.length);
          nextEntries.splice(insertIdx, 0, entryToKeep);

          if (!timersRef.current.has(oldEntry.key)) {
            const tid = window.setTimeout(() => {
              timersRef.current.delete(oldEntry.key);
              setEntries((curr) => curr.filter((e) => e.key !== oldEntry.key));
            }, 210);
            timersRef.current.set(oldEntry.key, tid);
          }
        }
      }

      return nextEntries;
    });
  }, [items]);

  return (
    <div className={className}>
      {entries.map((entry) => (
        <div
          key={entry.key}
          className={cn("motion-collapse", itemClassName)}
          data-state={entry.status === "exiting" ? "closed" : "open"}
          data-mount-static={entry.status === "present" ? "true" : undefined}
        >
          <div className="motion-collapse-inner">{renderItem(entry.item)}</div>
        </div>
      ))}
    </div>
  );
}

interface NumericRollProps {
  value: number;
  className?: string;
}

/**
 * Simultaneous dual-layer vertical numeric ticker (tabular-nums).
 * Static on initial mount; outgoing and incoming values animate concurrently on change.
 */
export function NumericRoll({ value, className }: NumericRollProps) {
  const prevValueRef = useRef<number>(value);
  const [tick, setTick] = useState<{
    from: number | null;
    to: number;
    dir: 1 | -1;
    seq: number;
  }>({ from: null, to: value, dir: 1, seq: 0 });
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current != null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (value === prevValueRef.current) return;
    const from = prevValueRef.current;
    const dir: 1 | -1 = value >= from ? 1 : -1;
    prevValueRef.current = value;

    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (prefersReducedMotion()) {
      setTick((s) => ({ from: null, to: value, dir, seq: s.seq + 1 }));
      return;
    }

    setTick((s) => ({ from, to: value, dir, seq: s.seq + 1 }));
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setTick((s) => (s.to === value ? { ...s, from: null } : s));
    }, 185);
  }, [value]);

  const isRolling = tick.from != null;

  return (
    <span
      className={cn(
        "relative inline-grid overflow-hidden align-middle leading-none tabular-nums",
        className,
      )}
    >
      {isRolling ? (
        <span
          key={`out-${tick.seq}`}
          aria-hidden="true"
          className={cn(
            "col-start-1 row-start-1",
            tick.dir > 0 ? "motion-num-out-up" : "motion-num-out-down",
          )}
        >
          {tick.from}
        </span>
      ) : null}
      <span
        key={`in-${tick.seq}`}
        className={cn(
          "col-start-1 row-start-1",
          isRolling &&
            (tick.dir > 0 ? "motion-num-in-up" : "motion-num-in-down"),
        )}
      >
        {tick.to}
      </span>
    </span>
  );
}
