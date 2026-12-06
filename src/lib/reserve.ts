// Parosa — Seat Reserve (migration 0016).
//
// Owners place their tables on a floor plan and give each a booking price.
// Customers open the permanent link /<slug>/book, see which tables are
// occupied right now (live table sessions) or already booked for their time,
// and book one. No money is taken up front: the booking charge is added to the
// table bill when the owner seats the guests.

import { supabase } from "./supabase";
import type { TableShape } from "./tables";

export type Reservation = {
  id: string;
  restaurant_id: string;
  table_id: string;
  code: string;          // B-4K7Q
  guest_name: string;
  phone: string;
  people: number;
  note: string | null;
  starts_at: string;
  ends_at: string;
  price: number;
  status: "booked" | "seated" | "cancelled" | "noshow";
  created_at: string;
};

export type Entry = "top" | "bottom" | "left" | "right";
/** cols: grid columns in the hall (a family sofa takes two); rows: rows the owner added (some may be empty) */
export type Hall = { name: string; entry: Entry; cols?: number; rows?: number };
export const HALL_COLS = 6;          // 3 family sofas, or 6 small tables, per row
export const hallCols = (h: Hall) => Math.min(12, Math.max(2, Math.round(h.cols ?? HALL_COLS)));

export type FloorTable = {
  id: string; name: string; kind: string; seats: number; shape: TableShape; area: string | null;
  slot: number; price: number; bookable: boolean;
  occupied: boolean;     // guests at the table right now
  booked: boolean;       // someone booked it for the chosen time
};

export type FloorInfo = {
  reserve_on: boolean; hold_min: number; days: number; from: string; to: string;
  halls: Hall[];
  tables: FloorTable[];
};

export type ReserveSettings = { reserve_on: boolean; reserve_hold_min: number; reserve_days: number; reserve_from: string; reserve_to: string; floor_halls: Hall[] };

export const DEFAULT_HALL = "Main hall";

/** A table's place in its hall: floor_slot = row × ROW + position (position from 1, row 0 = the first row). */
export const ROW = 100;
export const slotRow = (slot?: number | null) => Math.max(0, Math.floor((slot ?? 0) / ROW));

/** The hall's tables split into rows, left to right. Empty rows the owner added are kept. */
export function hallRows<T>(hall: Hall, tables: T[], slotOf: (t: T) => number): T[][] {
  const used = tables.reduce((m, t) => Math.max(m, slotRow(slotOf(t)) + 1), 1);
  const rows: T[][] = Array.from({ length: Math.max(hall.rows ?? 1, used) }, () => []);
  for (const t of tables) rows[slotRow(slotOf(t))].push(t);
  rows.forEach((r) => r.sort((a, b) => slotOf(a) - slotOf(b)));
  return rows;
}

export const slotCol = (slot?: number | null) => Math.max(1, (slot ?? 0) % ROW);

/** A table on its hall's grid: row from 0, column from 1, a family sofa spans two columns. */
export type GridCell<T> = { t: T; row: number; col: number; span: 1 | 2 };

/**
 * The hall as a real rows × columns grid (the owner sets both). floor_slot keeps
 * row × ROW + column, so tables can sit with empty cells between them. Floors
 * saved before cells (positions 1, 2, 3… with sofas counted as one) still lay
 * out the same: a table whose cell is taken slides right to the next free one.
 */
export function hallGrid<T>(hall: Hall, tables: T[], slotOf: (t: T) => number, wide: (t: T) => boolean) {
  let cols = hallCols(hall);
  const taken = new Map<number, Set<number>>();
  const cells: GridCell<T>[] = [];
  for (const t of [...tables].sort((a, b) => slotOf(a) - slotOf(b))) {
    const row = slotRow(slotOf(t));
    const span: 1 | 2 = wide(t) ? 2 : 1;
    const used = taken.get(row) ?? new Set<number>();
    let col = slotCol(slotOf(t));
    while (used.has(col) || (span === 2 && used.has(col + 1))) col++;
    used.add(col); if (span === 2) used.add(col + 1);
    taken.set(row, used);
    cols = Math.max(cols, col + span - 1);
    cells.push({ t, row, col, span });
  }
  const rows = Math.max(hall.rows ?? 1, ...cells.map((c) => c.row + 1), 1);
  /** Is this cell free (ignoring `except`)? */
  const free = (row: number, col: number, span: 1 | 2 = 1, except?: T) =>
    col >= 1 && col + span - 1 <= cols &&
    !cells.some((c) => c.t !== except && c.row === row && c.col <= col + span - 1 && col <= c.col + c.span - 1);
  return { cols, rows, cells, free };
}

/** The grid's rows of tables for showing (empty rows in between keep their space; trailing empty rows go). */
export function gridRows<T>(g: { rows: number; cells: GridCell<T>[] }, keepEmpty = false): GridCell<T>[][] {
  const n = keepEmpty ? g.rows : Math.max(0, ...g.cells.map((c) => c.row + 1));
  const out: GridCell<T>[][] = Array.from({ length: n }, () => []);
  for (const c of g.cells) if (c.row < n) out[c.row].push(c);
  out.forEach((r) => r.sort((a, b) => a.col - b.col));
  return out;
}

/**
 * Halls in order with their tables. A table whose area isn't a saved hall
 * goes into a hall named after its area (or the first hall when it has none),
 * so nothing ever disappears from the floor.
 */
export function groupHalls<T extends { area: string | null }>(saved: Hall[] | null | undefined, tables: T[], slotOf: (t: T) => number): { hall: Hall; tables: T[] }[] {
  const halls: Hall[] = (saved ?? []).length ? [...saved!] : [{ name: DEFAULT_HALL, entry: "bottom" }];
  const out = halls.map((hall) => ({ hall, tables: [] as T[] }));
  for (const t of tables) {
    const name = (t.area ?? "").trim();
    let g = out.find((x) => x.hall.name === name);
    if (!g && name) { g = { hall: { name, entry: "bottom" }, tables: [] }; out.push(g); }
    (g ?? out[0]).tables.push(t);
  }
  out.forEach((g) => g.tables.sort((a, b) => slotOf(a) - slotOf(b)));
  return out;
}

export const bookUrl = (origin: string, slug: string) => `${origin}/${slug}/book`;

/* ---------------- owner ---------------- */

export async function saveReserveSettings(restaurantId: string, s: Partial<ReserveSettings>) {
  const { error } = await supabase.from("restaurants").update(s).eq("id", restaurantId);
  if (error) throw error;
}

/** Bookings from `from` onwards (no-shows are marked first). */
export async function listReservations(restaurantId: string, from: Date, to: Date): Promise<Reservation[]> {
  await supabase.rpc("reservations_sweep", { p_restaurant: restaurantId });
  const { data, error } = await supabase.from("reservations").select("*")
    .eq("restaurant_id", restaurantId)
    .gte("starts_at", from.toISOString()).lt("starts_at", to.toISOString())
    .order("starts_at");
  if (error) throw error;
  return (data ?? []) as Reservation[];
}

export async function setReservationStatus(id: string, status: Reservation["status"]) {
  const { error } = await supabase.from("reservations").update({ status }).eq("id", id);
  if (error) throw error;
}

/** The guests arrived: opens the table's session with the booking charge on its bill. */
export async function seatReservation(id: string) {
  const { error } = await supabase.rpc("reservation_seat", { p_reservation: id });
  if (error) throw error;
}

/* ---------------- customer ---------------- */

export async function floorAt(restaurantId: string, at: Date | null): Promise<FloorInfo | null> {
  const { data, error } = await supabase.rpc("reserve_floor", { p_restaurant: restaurantId, p_at: at ? at.toISOString() : null });
  if (error || !data) return null;
  return data as FloorInfo;
}

export type BookingDone = { code: string; table_name: string; kind: string; starts_at: string; price: number; people: number };

/** Book a table through the website's /api/book route (bot check + rate limit, 0022). */
export async function createReservation(input: { restaurantId: string; tableId: string; at: Date; people: number; name: string; phone: string; note: string; captcha?: string | null }): Promise<BookingDone> {
  let r: Response;
  try {
    r = await fetch("/api/book", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ restaurantId: input.restaurantId, tableId: input.tableId, at: input.at.toISOString(), people: input.people, name: input.name, phone: input.phone, note: input.note, captcha: input.captcha ?? null }),
    });
  } catch { throw new Error("Couldn't connect. Check the internet and try again."); }
  const d = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string; booking?: BookingDone };
  if (r.status === 429 || d.error === "toomany") throw new Error("Too many tries. Please wait a minute and try again.");
  if (d.error === "captcha") throw new Error("Please complete the quick check below and try again.");
  if (!d.ok || !d.booking) throw new Error(d.error || "Couldn't book");
  return d.booking;
}

/* ---------------- time slots ---------------- */

const hm = (s: string) => { const [h, m] = (s || "").split(":").map((n) => Number.parseInt(n, 10)); return (Number.isFinite(h) ? h : 12) * 60 + (Number.isFinite(m) ? m : 0); };

/** Half-hour slots between the restaurant's booking hours; today's start 30 minutes from now. */
export function slotsFor(day: Date, from: string, to: string, now = new Date()): Date[] {
  const out: Date[] = [];
  const start = hm(from), end = hm(to);
  for (let m = start; m <= end; m += 30) {
    const d = new Date(day); d.setHours(Math.floor(m / 60), m % 60, 0, 0);
    if (d.getTime() >= now.getTime() + 30 * 60000) out.push(d);
  }
  return out;
}

export const timeLabel = (d: Date | string) => new Date(d).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
export const dayLabel = (d: Date | string, now = new Date()) => {
  const x = new Date(d); const a = new Date(now); a.setHours(0, 0, 0, 0); const b = new Date(x); b.setHours(0, 0, 0, 0);
  const diff = Math.round((b.getTime() - a.getTime()) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  return x.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
};
