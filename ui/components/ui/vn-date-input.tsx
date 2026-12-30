import { useEffect, useMemo, useRef, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";

import { usePresence } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface VnDateInputProps {
  id?: string;
  value: string; // ISO YYYY-MM-DD
  onChange: (iso: string) => void;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
  title?: string;
}

const WEEKDAYS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function isoToVn(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function toIso(year: number, monthIndex0: number, day: number): string {
  return `${year}-${pad2(monthIndex0 + 1)}-${pad2(day)}`;
}

function parseVnToIso(raw: string): string | null {
  const cleaned = raw.trim().replace(/[-.\s]+/g, "/");
  let d = 0;
  let mo = 0;
  let y = 0;

  const withSep = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(cleaned);
  if (withSep) {
    d = Number(withSep[1]);
    mo = Number(withSep[2]);
    y = Number(withSep[3]);
  } else {
    const compact = /^(\d{2})(\d{2})(\d{4})$/.exec(cleaned.replace(/\//g, ""));
    if (!compact) return null;
    d = Number(compact[1]);
    mo = Number(compact[2]);
    y = Number(compact[3]);
  }

  if (y < 1900 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) {
    return null;
  }

  const dt = new Date(y, mo - 1, d);
  if (
    dt.getFullYear() !== y ||
    dt.getMonth() !== mo - 1 ||
    dt.getDate() !== d
  ) {
    return null;
  }

  return toIso(y, mo - 1, d);
}

function parseIsoYearMonth(iso: string): { year: number; month: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (m) {
    return { year: Number(m[1]), month: Number(m[2]) - 1 };
  }
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() };
}

function getTodayIso(): string {
  const now = new Date();
  return toIso(now.getFullYear(), now.getMonth(), now.getDate());
}

export function VnDateInput({
  id,
  value,
  onChange,
  ariaLabel = "Chọn ngày đối chiếu (DD/MM/YYYY)",
  className,
  disabled = false,
  title,
}: VnDateInputProps) {
  const [text, setText] = useState(() => isoToVn(value));
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => parseIsoYearMonth(value));

  const rootRef = useRef<HTMLDivElement>(null);
  const skipBlurCommitRef = useRef(false);
  const calendarPresence = usePresence(open, 95);

  useEffect(() => {
    setText(isoToVn(value));
  }, [value]);

  useEffect(() => {
    if (disabled && open) {
      setOpen(false);
    }
  }, [disabled, open]);

  useEffect(() => {
    if (!open) return;
    setView(parseIsoYearMonth(value));

    const handlePointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, value]);

  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(view.year, view.month, 1);
    const startOffset = (firstOfMonth.getDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(view.year, view.month + 1, 0).getDate();
    const prevMonthDays = new Date(view.year, view.month, 0).getDate();

    const cells: { iso: string; day: number; inMonth: boolean }[] = [];

    for (let i = startOffset - 1; i >= 0; i--) {
      const d = prevMonthDays - i;
      const dt = new Date(view.year, view.month - 1, d);
      cells.push({
        iso: toIso(dt.getFullYear(), dt.getMonth(), dt.getDate()),
        day: d,
        inMonth: false,
      });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        iso: toIso(view.year, view.month, d),
        day: d,
        inMonth: true,
      });
    }

    const remainder = cells.length % 7;
    if (remainder !== 0) {
      const needed = 7 - remainder;
      for (let d = 1; d <= needed; d++) {
        const dt = new Date(view.year, view.month + 1, d);
        cells.push({
          iso: toIso(dt.getFullYear(), dt.getMonth(), dt.getDate()),
          day: d,
          inMonth: false,
        });
      }
    }

    return cells;
  }, [view]);

  const commitText = () => {
    const parsed = parseVnToIso(text);
    if (parsed) {
      if (parsed !== value) {
        onChange(parsed);
      }
      setText(isoToVn(parsed));
    } else {
      setText(isoToVn(value));
    }
  };

  const shiftMonth = (delta: number) => {
    const dt = new Date(view.year, view.month + delta, 1);
    setView({ year: dt.getFullYear(), month: dt.getMonth() });
  };

  const todayIso = getTodayIso();

  return (
    <div
      ref={rootRef}
      title={title}
      className={cn("relative inline-flex items-center", className)}
    >
      <div
        className={cn(
          "inline-flex items-center h-7 rounded-md border border-border bg-background transition-[border-color,box-shadow] duration-150",
          disabled
            ? "opacity-60 cursor-not-allowed"
            : "hover:border-foreground/40 focus-within:border-foreground focus-within:ring-2 focus-within:ring-foreground/15",
        )}
      >
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          aria-label={ariaLabel}
          placeholder="DD/MM/YYYY"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => {
            skipBlurCommitRef.current = false;
          }}
          onBlur={() => {
            if (skipBlurCommitRef.current) {
              skipBlurCommitRef.current = false;
              return;
            }
            commitText();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              e.preventDefault();
              skipBlurCommitRef.current = true;
              commitText();
              e.currentTarget.blur();
            } else if (e.key === "Escape") {
              e.preventDefault();
              skipBlurCommitRef.current = true;
              setText(isoToVn(value));
              e.currentTarget.blur();
            }
          }}
          className="w-[88px] h-full bg-transparent pl-2 pr-1 text-xs font-mono tabular-nums text-foreground placeholder:text-muted-foreground focus-visible:outline-none disabled:cursor-not-allowed"
        />
        <button
          type="button"
          disabled={disabled}
          onClick={() => !disabled && setOpen((o) => !o)}
          aria-label="Mở lịch chọn ngày"
          aria-expanded={open}
          className="h-full px-1.5 inline-flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors rounded-r-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 disabled:pointer-events-none"
        >
          <Calendar strokeWidth={1.75} aria-hidden="true" className="size-3.5" />
        </button>
      </div>

      {calendarPresence.mounted ? (
        <div
          role="dialog"
          aria-label="Lịch chọn ngày"
          data-slot="popover-content"
          data-side="bottom"
          data-state={calendarPresence.state}
          className="absolute left-0 top-full mt-1.5 z-50 w-[252px] rounded-lg border border-border bg-popover text-popover-foreground p-2.5 shadow-md overscroll-contain origin-top-left"
        >
          <div className="flex items-center justify-between mb-2">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label="Tháng trước"
              className="size-6 rounded-md inline-flex items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
            >
              <ChevronLeft
                strokeWidth={1.75}
                aria-hidden="true"
                className="size-3.5"
              />
            </button>
            <div className="text-xs font-semibold text-foreground tabular-nums">
              Tháng {view.month + 1}, {view.year}
            </div>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              aria-label="Tháng sau"
              className="size-6 rounded-md inline-flex items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
            >
              <ChevronRight
                strokeWidth={1.75}
                aria-hidden="true"
                className="size-3.5"
              />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-0.5 mb-1">
            {WEEKDAYS.map((wd) => (
              <div
                key={wd}
                className="h-6 flex items-center justify-center text-[10px] font-medium text-muted-foreground"
              >
                {wd}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-0.5">
            {calendarCells.map((cell) => {
              const isSelected = cell.iso === value;
              const isToday = cell.iso === todayIso;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => {
                    onChange(cell.iso);
                    setOpen(false);
                  }}
                  aria-label={`Chọn ngày ${isoToVn(cell.iso)}`}
                  aria-pressed={isSelected}
                  className={cn(
                    "h-7 rounded-md text-xs font-mono tabular-nums inline-flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30",
                    isSelected
                      ? "bg-primary text-primary-foreground font-semibold"
                      : isToday
                        ? "border border-foreground/40 text-foreground font-medium hover:bg-muted"
                        : cell.inMonth
                          ? "text-foreground hover:bg-muted"
                          : "text-muted-foreground/45 hover:bg-muted/60",
                  )}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          <div className="mt-2 pt-2 border-t border-border flex items-center justify-between">
            <span className="text-[10px] font-mono tabular-nums text-muted-foreground">
              {isoToVn(value)}
            </span>
            <button
              type="button"
              onClick={() => {
                onChange(todayIso);
                setOpen(false);
              }}
              className="text-[11px] font-medium text-foreground hover:underline px-1.5 py-0.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
            >
              Hôm nay
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
