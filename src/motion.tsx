import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from "react";
import { rm } from "./core.ts";

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Smoothly interpolates displayed RM integer sen with cubic ease-out.
 */
export function AnimatedRm({ sen, prefix = "" }: { sen: number; prefix?: string }) {
  const [display, setDisplay] = useState(sen);
  const fromRef = useRef(sen);

  useEffect(() => {
    if (prefersReducedMotion() || fromRef.current === sen) {
      fromRef.current = sen;
      setDisplay(sen);
      return;
    }
    const start = fromRef.current;
    const diff = sen - start;
    const duration = 340;
    const t0 = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      const cur = Math.round(start + diff * eased);
      setDisplay(cur);
      if (p < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        fromRef.current = sen;
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [sen]);

  return (
    <>
      {prefix}
      {rm(display)}
    </>
  );
}

/**
 * Slide-up interactive bottom sheet with grab-handle swipe-down dismissal.
 */
export function BottomSheet({
  open,
  onClose,
  title,
  headerRight,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  headerRight?: ReactNode;
  children: ReactNode;
}) {
  const [closing, setClosing] = useState(false);
  const [dragY, setDragY] = useState(0);
  const startYRef = useRef<number | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setClosing(false);
    setDragY(0);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") triggerClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!open) return null;

  function triggerClose() {
    if (prefersReducedMotion()) {
      onClose();
      return;
    }
    setClosing(true);
    setTimeout(() => {
      setClosing(false);
      setDragY(0);
      onClose();
    }, 190);
  }

  function onHandleTouchStart(e: TouchEvent) {
    startYRef.current = e.touches[0].clientY;
  }

  function onHandleTouchMove(e: TouchEvent) {
    if (startYRef.current === null) return;
    const dy = e.touches[0].clientY - startYRef.current;
    if (dy > 0) setDragY(dy);
  }

  function onHandleTouchEnd() {
    if (dragY > 95) {
      triggerClose();
    } else {
      setDragY(0);
    }
    startYRef.current = null;
  }

  return (
    <div
      className={`sheet-backdrop ${closing ? "closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={title || "Dialog"}
      onClick={(e) => {
        if (e.target === e.currentTarget) triggerClose();
      }}
    >
      <div
        className={`sheet ${closing ? "closing" : ""}`}
        style={
          dragY > 0
            ? { transform: `translateY(${dragY}px)`, transition: "none" }
            : undefined
        }
      >
        <div
          className="sheet-grab-area"
          onTouchStart={onHandleTouchStart}
          onTouchMove={onHandleTouchMove}
          onTouchEnd={onHandleTouchEnd}
        >
          <div className="sheet-handle" />
          {(title || headerRight) && (
            <div className="sheet-header">
              <div className="sheet-title">{title}</div>
              <div className="row-start" style={{ gap: 8 }}>
                {headerRight}
                <button
                  type="button"
                  className="sheet-close"
                  aria-label="Close"
                  onClick={triggerClose}
                >
                  ×
                </button>
              </div>
            </div>
          )}
        </div>
        <div className="sheet-body" ref={bodyRef}>
          {children}
        </div>
      </div>
    </div>
  );
}

/**
 * Swipe-left transaction row revealing Copy & Delete actions underneath.
 */
export function SwipeableRow({
  id,
  openId,
  onOpenChange,
  onTap,
  onDuplicate,
  onDelete,
  children,
}: {
  id: string;
  openId: string | null;
  onOpenChange: (id: string | null) => void;
  onTap: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  children: ReactNode;
}) {
  const MAX_SWIPE = 132;
  const isOpen = openId === id;
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startRef = useRef<{ x: number; y: number; base: number; locked: "h" | "v" | null } | null>(null);
  const movedRef = useRef(false);

  useEffect(() => {
    if (!dragging) setOffset(isOpen ? -MAX_SWIPE : 0);
  }, [isOpen, dragging]);

  function onTouchStart(e: TouchEvent) {
    const t = e.touches[0];
    startRef.current = { x: t.clientX, y: t.clientY, base: isOpen ? -MAX_SWIPE : 0, locked: null };
    movedRef.current = false;
  }

  function onTouchMove(e: TouchEvent) {
    const s = startRef.current;
    if (!s) return;
    const dx = e.touches[0].clientX - s.x;
    const dy = e.touches[0].clientY - s.y;
    if (!s.locked) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      s.locked = Math.abs(dx) > Math.abs(dy) ? "h" : "v";
    }
    if (s.locked !== "h") return;
    movedRef.current = true;
    setDragging(true);
    const next = Math.max(-MAX_SWIPE - 16, Math.min(0, s.base + dx));
    setOffset(next);
  }

  function onTouchEnd() {
    const s = startRef.current;
    startRef.current = null;
    if (!s || s.locked !== "h") {
      setDragging(false);
      return;
    }
    setDragging(false);
    if (offset < -56) {
      setOffset(-MAX_SWIPE);
      onOpenChange(id);
    } else {
      setOffset(0);
      if (isOpen) onOpenChange(null);
    }
  }

  function handleClick() {
    if (movedRef.current) {
      movedRef.current = false;
      return;
    }
    if (isOpen) {
      onOpenChange(null);
      return;
    }
    if (openId) {
      onOpenChange(null);
      return;
    }
    onTap();
  }

  return (
    <div className="swipe-wrap">
      <div className="swipe-actions" aria-hidden={!isOpen}>
        <button
          type="button"
          className="swipe-btn dup"
          aria-label="Duplicate transaction"
          onClick={() => {
            onOpenChange(null);
            onDuplicate();
          }}
        >
          <span>⧉</span>
          Copy
        </button>
        <button
          type="button"
          className="swipe-btn del"
          aria-label="Delete transaction"
          onClick={() => {
            onOpenChange(null);
            onDelete();
          }}
        >
          <span>🗑</span>
          Delete
        </button>
      </div>
      <div
        className="swipe-fg"
        style={{
          transform: `translateX(${offset}px)`,
          transition: dragging ? "none" : "transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)",
        }}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onClick={handleClick}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * Mobile pull-to-refresh wrapper triggered when scrolled to the top.
 */
export function PullToRefresh({
  onRefresh,
  loading,
  children,
}: {
  onRefresh: () => void;
  loading: boolean;
  children: ReactNode;
}) {
  const [pull, setPull] = useState(0);
  const startYRef = useRef<number | null>(null);

  function onTouchStart(e: TouchEvent) {
    if (window.scrollY <= 0 && !loading) {
      startYRef.current = e.touches[0].clientY;
    }
  }

  function onTouchMove(e: TouchEvent) {
    if (startYRef.current === null) return;
    if (window.scrollY > 0) {
      startYRef.current = null;
      setPull(0);
      return;
    }
    const dy = e.touches[0].clientY - startYRef.current;
    if (dy > 12) {
      setPull(Math.min(78, (dy - 12) * 0.45));
    }
  }

  function onTouchEnd() {
    if (pull >= 52) onRefresh();
    startYRef.current = null;
    setPull(0);
  }

  const label = loading
    ? "Syncing…"
    : pull >= 52
    ? "Release to sync"
    : "Pull to refresh";

  return (
    <div onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
      {(pull > 8 || loading) && (
        <div
          className="ptr-pill"
          style={{
            height: loading ? 34 : Math.max(0, pull * 0.55),
            opacity: loading ? 1 : Math.min(1, pull / 42),
          }}
        >
          <span className={loading ? "ptr-spin" : ""}>↻</span> {label}
        </div>
      )}
      <div
        style={{
          transform: pull > 0 ? `translateY(${pull * 0.4}px)` : undefined,
          transition: pull > 0 ? "none" : "transform 0.25s cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      >
        {children}
      </div>
    </div>
  );
}

export function SkeletonList({ count = 4 }: { count?: number }) {
  return (
    <div aria-label="Loading spending">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="skel-card">
          <div className="skel skel-ico" />
          <div className="skel-lines">
            <div className="skel skel-l1" />
            <div className="skel skel-l2" />
          </div>
          <div className="skel skel-amt" />
        </div>
      ))}
    </div>
  );
}
