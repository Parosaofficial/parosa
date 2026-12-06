"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { hallGrid, type Entry, type Hall } from "@/lib/reserve";
import "@/components/skyfloor.css";

/*
 * The staff phone's floor as an open plan (no card around it): the owner's
 * rows × columns at real size, pinch or − / + to zoom, and ⟳ to turn the
 * whole floor 90° at a time. Tables stay upright-readable when turned.
 */

const MIN = 0.35, MAX = 2.5;
const clamp = (n: number) => Math.min(MAX, Math.max(MIN, n));
const ROT_KEY = "parosa-staff-floor-turn";

type Rect = { r1: number; r2: number; c1: number; c2: number };
/** Turn a cell clockwise `k` times inside an R × C grid (rows and columns from 1). */
function turn(rect: Rect, R: number, C: number, k: number) {
  let r = rect, rows = R, cols = C;
  for (let i = 0; i < k; i++) {
    r = { r1: r.c1, r2: r.c2, c1: rows - r.r2 + 1, c2: rows - r.r1 + 1 };
    [rows, cols] = [cols, rows];
  }
  return { rect: r, rows, cols };
}
const ENTRY_TURN: Entry[] = ["bottom", "left", "top", "right"]; // the door, from the bottom, turned clockwise

export type CanvasHall<T> = { hall: Hall; tables: T[] };

export function FloorCanvas<T extends { id: string }>({ halls, slotOf, wide, renderTable }: {
  halls: CanvasHall<T>[];
  slotOf: (t: T) => number;
  wide: (t: T) => boolean;
  /** one table; `turnDeg` turns its drawing with the floor */
  renderTable: (t: T, turnDeg: number, vertical: boolean) => ReactNode;
}) {
  const [rot, setRot] = useState(0);
  const [scale, setScale] = useState<number | null>(null); // null = fit to the screen
  const [nat, setNat] = useState({ w: 0, h: 0 });
  const [box, setBox] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const saved = Number(localStorage.getItem(ROT_KEY));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the saved turn once, after hydration
    if (saved >= 1 && saved <= 3) setRot(saved);
  }, []);

  useLayoutEffect(() => {
    const el = inner.current, w = wrap.current;
    if (!el || !w) return;
    const ro = new ResizeObserver(() => { setNat({ w: el.offsetWidth, h: el.offsetHeight }); setBox(w.clientWidth); });
    ro.observe(el); ro.observe(w);
    return () => ro.disconnect();
  }, []);

  const fit = nat.w && box ? clamp(Math.min(1, (box - 8) / nat.w)) : 1;
  const s = scale ?? fit;
  const sRef = useRef(s);
  useEffect(() => { sRef.current = s; }, [s]);

  // two-finger pinch on phones, ctrl + wheel / trackpad pinch on computers
  useEffect(() => {
    const w = wrap.current;
    if (!w) return;
    let d0 = 0, s0 = 1;
    const dist = (e: TouchEvent) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    const start = (e: TouchEvent) => { if (e.touches.length === 2) { d0 = dist(e); s0 = sRef.current; } };
    const move = (e: TouchEvent) => { if (e.touches.length === 2 && d0) { e.preventDefault(); setScale(clamp(s0 * dist(e) / d0)); } };
    const end = (e: TouchEvent) => { if (e.touches.length < 2) d0 = 0; };
    const wheel = (e: WheelEvent) => { if (e.ctrlKey) { e.preventDefault(); setScale(clamp(sRef.current * Math.exp(-e.deltaY / 200))); } };
    w.addEventListener("touchstart", start, { passive: true });
    w.addEventListener("touchmove", move, { passive: false });
    w.addEventListener("touchend", end);
    w.addEventListener("wheel", wheel, { passive: false });
    return () => { w.removeEventListener("touchstart", start); w.removeEventListener("touchmove", move); w.removeEventListener("touchend", end); w.removeEventListener("wheel", wheel); };
  }, []);

  const turnBy = () => { const n = (rot + 1) % 4; setRot(n); setScale(null); localStorage.setItem(ROT_KEY, String(n)); };
  const zoom = (f: number) => setScale(clamp(s * f));
  const deg = rot * 90;

  return (
    <div className="fc">
      <div className="fc-tools" role="toolbar" aria-label="Floor view">
        <button onClick={() => zoom(1 / 1.25)} aria-label="Zoom out">−</button>
        <button className="pct" onClick={() => setScale(null)} aria-label="Fit to screen">{Math.round(s * 100)}%</button>
        <button onClick={() => zoom(1.25)} aria-label="Zoom in">+</button>
        <button className="turn" onClick={turnBy} aria-label="Turn the floor 90 degrees">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7" /><path d="M21 4v5h-5" /></svg>
          Turn 90°
        </button>
      </div>
      <div className="fc-wrap" ref={wrap}>
        <div className="fc-size" style={{ width: nat.w * s || undefined, height: nat.h * s || undefined }}>
          <div className="fc-in" ref={inner} style={{ transform: `scale(${s})` }}>
            {halls.map(({ hall, tables }) => {
              const g = hallGrid(hall, tables, slotOf, wide);
              const R = g.rows, C = g.cols;
              const placed = g.cells.map((c) => turn({ r1: c.row + 1, r2: c.row + 1, c1: c.col, c2: c.col + c.span - 1 }, R, C, rot));
              const rows = placed[0]?.rows ?? (rot % 2 ? C : R), cols = placed[0]?.cols ?? (rot % 2 ? R : C);
              return (
                <section key={hall.name} className={`fc-hall sky-hall entry-${ENTRY_TURN[rot]}`} aria-label={hall.name}>
                  <b className="fc-name">{hall.name}</b>
                  <div className="fc-grid" style={{ gridTemplateColumns: `repeat(${cols}, var(--fc-cell))`, gridTemplateRows: `repeat(${rows}, var(--fc-row))` }}>
                    {g.cells.map((c, i) => {
                      const { rect } = placed[i];
                      return (
                        <div key={c.t.id} className="fc-cell" style={{ gridRow: `${rect.r1} / ${rect.r2 + 1}`, gridColumn: `${rect.c1} / ${rect.c2 + 1}` }}>
                          {renderTable(c.t, deg, c.span === 2 && rot % 2 === 1)}
                        </div>
                      );
                    })}
                  </div>
                  <span className="sky-door" aria-hidden="true"><i>🚪</i>Entry</span>
                </section>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
