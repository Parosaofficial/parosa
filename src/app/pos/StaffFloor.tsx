"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { SkyHall, SkyRow, SkySlot } from "@/components/SkyFloor";
import { TableArt } from "@/components/TableArt";
import { groupHalls, hallCols, hallRows } from "@/lib/reserve";
import { listenLive, staffLiveKey } from "@/lib/live";
import { staffFloor, staffSeatTable, type SeatedTable, type StaffFloor as Floor, type StaffFloorTable, type StaffStage } from "@/lib/staffFloor";
import type { StaffSession } from "@/lib/types";
import "./stafffloor.css";

/*
 * The staff phone's floor (0024): the halls from Seat Reserve, drawn top to
 * bottom with the entry at the bottom — like walking in from the door. Each
 * table shows its live state; tap one to seat guests and take the order,
 * add to a running table, or book it for later.
 */

const POLL_MS = 15000;      // without live updates
const POLL_LIVE_MS = 60000; // safety net while live updates are connected (0021)
const MAX_COLS = 3;         // a phone: up to three tables across (a family sofa takes two)

const STAGE: Record<StaffStage, string> = { free: "Free", seated: "Seated", cooking: "Cooking", ready: "Food ready", bill: "Served" };
const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const stageOf = (t: StaffFloorTable): StaffStage => (t.session ? (t.session.bill_asked ? "bill" : t.session.stage) : "free");

export function StaffFloor({ staff, onSeat }: { staff: StaffSession; onSeat: (t: SeatedTable) => void }) {
  const [floor, setFloor] = useState<Floor | null | undefined>(undefined); // undefined = loading, null = not available
  const [live, setLive] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = useCallback(() => { staffFloor(staff).then(setFloor); }, [staff]);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const t = setInterval(load, live ? POLL_LIVE_MS : POLL_MS);
    const onShow = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onShow);
    return () => { clearTimeout(first); clearInterval(t); document.removeEventListener("visibilitychange", onShow); };
  }, [load, live]);

  useEffect(() => {
    let stop: (() => void) | null = null;
    let gone = false;
    staffLiveKey(staff.restaurant_id, staff.code, staff.staff_id).then((key) => {
      if (key && !gone) stop = listenLive(`live:${key}`, load, setLive);
    });
    return () => { gone = true; stop?.(); };
  }, [staff, load]);

  const halls = useMemo(() => (floor ? groupHalls(floor.halls, floor.tables, (t) => t.slot ?? 0) : []), [floor]);
  const open = floor?.tables.find((t) => t.id === openId) ?? null;
  const busyCount = floor?.tables.filter((t) => t.session).length ?? 0;

  const seat = async (t: StaffFloorTable) => {
    setBusy(true); setErr("");
    try { const s = await staffSeatTable(staff, t.id); setOpenId(null); onSeat(s); load(); }
    catch (e) { setErr(String((e as { message?: string })?.message ?? "") || "Couldn't open the table — try again"); }
    finally { setBusy(false); }
  };

  if (floor === undefined) return <div className="sf-empty">Loading the floor…</div>;
  if (floor === null) return <div className="sf-empty">The floor isn&apos;t available yet. Type the table number in Take order.</div>;
  if (floor.tables.length === 0) return <div className="sf-empty">No tables on the floor yet. The owner places them in Seat Reserve.</div>;

  return (
    <div className="sf">
      <div className="sf-sum">
        <span><b>{busyCount}</b> busy</span><span><b>{floor.tables.length - busyCount}</b> free</span>
        <span className={`sf-live${live ? " on" : ""}`}>{live ? "Live" : "Updating"}</span>
      </div>
      <div className="sf-halls">
        {halls.map((g) => {
          const cols = Math.min(hallCols(g.hall), MAX_COLS);
          return (
            <SkyHall key={g.hall.name} name={g.hall.name} entry="bottom" cols={cols}>
              {hallRows(g.hall, g.tables, (t) => t.slot ?? 0).filter((row) => row.length > 0).map((row, ri) => (
                <SkyRow key={ri} label={`${g.hall.name}, row ${ri + 1}`}>
                  {row.map((t) => {
                    const st = stageOf(t);
                    return (
                      <SkySlot key={t.id} wide={t.shape === "sofa"} className={`sf-t ${st}${t.session?.called ? " alert" : ""}${openId === t.id ? " sel" : ""}`}
                        onClick={() => { setErr(""); setOpenId(openId === t.id ? null : t.id); }}
                        aria-label={`${t.name}, ${STAGE[st]}`} aria-pressed={openId === t.id}>
                        <TableArt shape={t.shape} name={t.name} seated={!!t.session} />
                        <span className="sf-st">{t.session?.called ? "🛎 Calling" : STAGE[st]}</span>
                      </SkySlot>
                    );
                  })}
                </SkyRow>
              ))}
            </SkyHall>
          );
        })}
      </div>

      {open && (
        <div className="sf-sheet" role="dialog" aria-label={`${open.name} actions`}>
          <div className="sf-sh">
            <b>{open.name} · {STAGE[stageOf(open)]}</b>
            <button className="x" onClick={() => setOpenId(null)} aria-label="Close">×</button>
          </div>
          <p className="sf-meta">
            {open.kind} · {open.seats} seats
            {open.session && <> · {open.session.total ? rupees(open.session.total) : "No order yet"} · {open.session.waiter ? `👤 ${open.session.mine ? "You" : open.session.waiter}` : "No waiter"}</>}
          </p>
          {open.session ? (
            <button className="sf-btn" disabled={busy} onClick={() => seat(open)}>{busy ? "Opening…" : "Add to order"}</button>
          ) : (
            <>
              <button className="sf-btn" disabled={busy} onClick={() => seat(open)}>{busy ? "Opening…" : "Seat guests and take order"}</button>
              <a className="sf-btn2" href={`/${staff.slug}/book`} target="_blank" rel="noopener noreferrer">Reserve for later</a>
            </>
          )}
          {err && <p className="sf-err">{err}</p>}
        </div>
      )}
    </div>
  );
}
