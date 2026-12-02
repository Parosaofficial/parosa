import { supabase } from "./supabase";
import type { Hall } from "./reserve";
import type { StaffSession } from "./types";
import type { TableShape } from "./tables";

/*
 * The floor on the staff phone (migration 0024): the Seat Reserve halls with
 * each table's live state, "Seat guests" to open a table, and POS orders that
 * join the table they were taken for.
 */

export type StaffStage = "free" | "seated" | "cooking" | "ready" | "bill";

export type StaffFloorTable = {
  id: string; code: string; name: string; kind: string; seats: number; shape: TableShape;
  area: string | null; slot: number;
  session: null | {
    id: string; code: string; waiter: string | null; mine: boolean;
    bill_asked: boolean; called: boolean; total: number; stage: Exclude<StaffStage, "free">;
  };
};

export type StaffFloor = { halls: Hall[] | null; tables: StaffFloorTable[] };

/** null = 0024 isn't run yet or the sign-in expired. */
export async function staffFloor(s: StaffSession): Promise<StaffFloor | null> {
  const { data, error } = await supabase.rpc("staff_floor", { p_restaurant: s.restaurant_id, p_code: s.code, p_staff: s.staff_id });
  if (error || !data) return null;
  return data as StaffFloor;
}

export type SeatedTable = { session_id: string; code: string; table_code: string; table_name: string };

/** Open the table for guests (or get the table that's already open). */
export async function staffSeatTable(s: StaffSession, tableId: string): Promise<SeatedTable> {
  const { data, error } = await supabase.rpc("staff_seat_table", { p_restaurant: s.restaurant_id, p_code: s.code, p_staff: s.staff_id, p_table: tableId });
  if (error) throw error;
  return data as SeatedTable;
}

/** Put a POS order on the table it was taken for. */
export async function staffOrderToTable(s: StaffSession, orderId: string, sessionId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc("staff_order_to_table", { p_restaurant: s.restaurant_id, p_code: s.code, p_staff: s.staff_id, p_order: orderId, p_session: sessionId });
  return !error && data === true;
}
