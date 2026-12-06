import type { ReactNode } from "react";
import type { Entry } from "@/lib/reserve";
import "./skyfloor.css";

/*
 * The floor shared by Seat Reserve (owner), the owner's live floor, the staff
 * phone and the booking page (customer): each hall is a clean white room with an Entry marker on the
 * side the owner picked; its tables sit in equal slots.
 */

export const ENTRY_LABEL: Record<Entry, string> = { top: "Top", bottom: "Bottom", left: "Left", right: "Right" };

export function SkyHall({ name, entry, head, children, cols = 6, compact = false }: {
  name: string;
  entry: Entry;
  /** extra controls next to the hall name (owner only) */
  head?: ReactNode;
  children: ReactNode;
  /** columns in the hall's grid (a family sofa takes two) */
  cols?: number;
  /** phones (guests, staff): the owner's columns, smaller tables, scrolls sideways only when very wide */
  compact?: boolean;
}) {
  const style = { "--cols": cols, "--cols-phone": Math.min(cols, 4) } as React.CSSProperties;
  return (
    <section className={`sky-hall entry-${entry}${compact ? " compact" : ""}`} style={style} aria-label={`${name}, entry on the ${entry}`}>
      <div className="sky-hh"><b>{name}</b>{head}</div>
      <div className="sky-scroll"><div className="sky-rows">{children}</div></div>
      <span className="sky-door" aria-hidden="true"><i>🚪</i>Entry</span>
    </section>
  );
}

/** One row of the hall: tables left to right on the hall's column grid. */
export function SkyRow({ children, label }: { children: ReactNode; label?: string }) {
  return <div className="sky-slots sky-row" role="group" aria-label={label}>{children}</div>;
}

/** One slot on the grid; a family sofa takes two. `col` (from 1) pins it to that column of the hall. */
export function SkySlot({ wide, col, className = "", children, style, ...rest }: { wide?: boolean; col?: number; className?: string; children: ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const at = col ? { gridColumn: `${col} / span ${wide ? 2 : 1}`, ...style } : style;
  return <button type="button" className={`sky-slot${wide ? " wide" : ""} ${className}`} style={at} {...rest}>{children}</button>;
}
