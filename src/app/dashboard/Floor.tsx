"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { SkyHall, SkyRow, SkySlot } from "@/components/SkyFloor";
import { TableArt } from "@/components/TableArt";
import { playChime, primeAudio } from "@/lib/chime";
import { listStaff, type OrderWithItems } from "@/lib/db";
import { gridRows, groupHalls, hallGrid, listReservations, timeLabel, type Reservation } from "@/lib/reserve";
import { supabase } from "@/lib/supabase";
import { accessOf } from "@/lib/plans";
import { sendBillOnWhatsApp } from "@/lib/billWhatsApp";
import {
  acceptSession, assignWaiter, clearWaiterCall, closeSession, freeSession, listOpenSessions, listTables, tableLabel,
  type RestaurantTable, type TableSession,
} from "@/lib/tables";
import type { Restaurant, Staff } from "@/lib/types";
import "./floor.css";

/*
 * Live tables on the Overview (migration 0015): the same sky-grid floor as
 * Seat Reserve — halls, rows, entry side and table shapes — with each tabletop
 * coloured by its live stage. Tap one to manage its session — waiter, payment
 * (closes the session), or free the table.
 */

type Stage = "free" | "seated" | "cooking" | "ready" | "bill";
const STAGE_LABEL: Record<Stage, string> = { free: "Free", seated: "Just seated", cooking: "Cooking", ready: "Food ready", bill: "Waiting to pay" };
const STATUS_LABEL: Record<string, string> = { new: "New", cooking: "Cooking", ready: "Ready", served: "Served" };

function stageOf(session: TableSession | undefined, orders: OrderWithItems[]): Stage {
  if (!session) return "free";
  if (orders.length === 0) return "seated";
  if (orders.some((o) => o.status === "new" || o.status === "cooking")) return "cooking";
  if (orders.some((o) => o.status === "ready")) return "ready";
  return "bill";
}

const mins = (iso: string, now: number) => Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export function Floor({ restaurant, orders }: { restaurant: Restaurant; orders: OrderWithItems[] }) {
  const [tables, setTables] = useState<RestaurantTable[] | null>(null); // null = migration 0015 not applied
  const [sessions, setSessions] = useState<TableSession[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [view, setView] = useState<"floor" | "list">("floor");
  const [kind, setKind] = useState("All");
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [bookings, setBookings] = useState<Reservation[]>([]);
  // "Bill paid" → one-tap WhatsApp bill (set after UPI ✓ / Cash ✓)
  const [paid, setPaid] = useState<{ sid: string; table: string; total: number; phone: string; via: string } | null>(null);
  const [paidPhone, setPaidPhone] = useState("");
  const [paidState, setPaidState] = useState<"" | "sending" | "sent" | "failed">("");

  const loadSessions = useCallback(() => {
    listOpenSessions(restaurant.id).then(setSessions).catch(() => {});
  }, [restaurant.id]);
  // today's upcoming bookings (Seat Reserve) — a table turns purple 30 minutes before
  const loadBookings = useCallback(() => {
    const from = new Date(Date.now() - 30 * 60000), to = new Date(Date.now() + 12 * 3600000);
    listReservations(restaurant.id, from, to).then((b) => setBookings(b.filter((x) => x.status === "booked"))).catch(() => {});
  }, [restaurant.id]);

  useEffect(() => {
    listTables(restaurant.id).then((t) => setTables(t.filter((x) => x.active))).catch(() => setTables(null));
    listStaff(restaurant.id).then((s) => setStaff(s.filter((x) => x.active))).catch(() => {});
    loadSessions();
    const ch = supabase
      .channel(`tsess-${restaurant.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "table_sessions", filter: `restaurant_id=eq.${restaurant.id}` }, loadSessions)
      .on("postgres_changes", { event: "*", schema: "public", table: "reservations", filter: `restaurant_id=eq.${restaurant.id}` }, loadBookings)
      .subscribe();
    loadBookings();
    const tick = setInterval(() => setNow(Date.now()), 30000);
    return () => { supabase.removeChannel(ch); clearInterval(tick); };
  }, [restaurant.id, loadSessions, loadBookings]);

  // an order arriving for a table we don't have an open session for yet → refresh sessions
  useEffect(() => { loadSessions(); }, [orders.length, loadSessions]);

  const rows = useMemo(() => (tables ?? []).map((t) => {
    const session = sessions.find((s) => s.table_code === t.code);
    const sOrders = session ? orders.filter((o) => o.session_id === session.id) : [];
    const booking = session ? undefined : bookings.find((b) => b.table_id === t.id && new Date(b.starts_at).getTime() - now < 30 * 60000);
    return {
      t, session, orders: sOrders, stage: stageOf(session, sOrders), booking,
      bill: sOrders.reduce((a, o) => a + o.total, 0) + (session?.booking_charge ?? 0),
      waiter: !!session?.waiter_call_at, billAsked: !!session?.bill_asked_at,
    };
  }), [tables, sessions, orders, bookings, now]);

  // ring when a guest calls a waiter or asks for the bill
  const calls = rows.filter((r) => r.waiter).map((r) => `w${r.session!.id}${r.session!.waiter_call_at}`)
    .concat(rows.filter((r) => r.billAsked).map((r) => `b${r.session!.id}`)).join("|");
  const seen = useRef<string | null>(null);
  useEffect(() => {
    const prev = seen.current;
    seen.current = calls;
    if (prev === null || !calls) return;
    if (calls.split("|").some((c) => !prev.split("|").includes(c))) { primeAudio(); playChime(); }
  }, [calls]);

  if (!tables || tables.length === 0) {
    if (tables && tables.length === 0) {
      return (
        <section className="db-panel fl">
          <div className="db-ph"><h3>Tables right now</h3></div>
          <div className="fl-empty">Add your tables with their types to see them live here. <Link href="/tables" className="db-see">Set up tables →</Link></div>
        </section>
      );
    }
    return null;
  }

  const kinds = Array.from(new Set(tables.map((t) => t.kind)));
  const shown = kind === "All" ? rows : rows.filter((r) => r.t.kind === kind);
  const count = (s: Stage) => rows.filter((r) => r.stage === s).length;
  // the Seat Reserve floor plan: halls → rows → tables. Before any table is placed there,
  // every table shows, grouped by its area. A table left off the plan only shows
  // underneath while it has guests, a call or a booking (so nothing is missed).
  const planned = shown.some((r) => r.t.on_floor);
  const onPlan = (planned ? shown.filter((r) => r.t.on_floor) : shown).map((r) => ({ ...r, area: r.t.area }));
  const offPlan = planned ? shown.filter((r) => !r.t.on_floor && (r.stage !== "free" || r.waiter || r.billAsked || r.booking)) : [];
  const halls = groupHalls(restaurant.floor_halls, onPlan, (r) => r.t.floor_slot ?? 0).filter((g) => g.tables.length > 0);
  const waiterName = (id: string | null) => staff.find((s) => s.id === id)?.name ?? null;
  const open = rows.find((r) => r.t.id === openId) ?? null;

  // After UPI ✓ / Cash ✓: "Bill paid" with a one-tap "Send bill on WhatsApp" (Growth / Pro).
  // The number is the one the guest gave when they scanned; otherwise the owner types it.
  const closeTable = async (r: (typeof rows)[number], via: "UPI" | "Cash") => {
    const sid = r.session!.id;
    await closeSession(sid, via);
    setOpenId(null);
    const phone = r.orders.map((o) => (o.customer_phone ?? "").replace(/\D/g, "").slice(-10)).find((x) => x.length === 10) ?? "";
    setPaid({ sid, table: tableLabel(r.t), total: r.bill + (r.session?.booking_charge ?? 0), phone, via });
    setPaidPhone(phone); setPaidState("");
  };
  const sendPaidBill = async () => {
    if (!paid) return;
    const num = paidPhone.replace(/\D/g, "").slice(-10);
    if (num.length !== 10) { setPaidState("failed"); return; }
    setPaidState("sending");
    const r = await sendBillOnWhatsApp("session", paid.sid, num);
    setPaidState(r.ok ? "sent" : "failed");
  };
  const canWhatsApp = accessOf(restaurant).can("whatsappBill");

  const act = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    try { await fn(); loadSessions(); }
    catch { window.alert("Couldn't update the table. Check your internet and try again."); }
    finally { setBusy(""); }
  };

  const info = (r: (typeof rows)[number]) => (
    <div className="fl-inf">
      <span className="st">{STAGE_LABEL[r.stage]}{r.session ? ` · ${mins(r.session.opened_at, now)} min` : ""}</span>
      {r.session?.accepted === false && <span className="fl-call w">🆕 New guests · tap to accept</span>}
      {r.waiter && <span className="fl-call w">🛎 Waiter called · {mins(r.session!.waiter_call_at!, now)} min</span>}
      {r.billAsked && <span className="fl-call b">₹ Bill asked · {mins(r.session!.bill_asked_at!, now)} min</span>}
      {r.booking && <span className="fl-call r">Booked {timeLabel(r.booking.starts_at)} · {r.booking.guest_name}</span>}
      {r.session ? (
        <>
          <span className="sid">#{r.session.code} · {r.session.phones} {r.session.phones === 1 ? "phone" : "phones"}</span>
          <span className="kv">{r.bill ? rupees(r.bill) : "No order yet"}</span>
          <span className="wt">{waiterName(r.session.waiter_id) ? <>👤 {waiterName(r.session.waiter_id)}</> : <em>Assign waiter</em>}</span>
        </>
      ) : (
        <span className="kv">{r.t.kind}{r.t.seats ? ` · ${r.t.seats} seats` : ""}</span>
      )}
    </div>
  );

  return (
    <section className="db-panel fl">
      <div className="db-ph">
        <h3>Tables right now</h3>
        <div className="fl-tools">
          <div className="fl-seg"><button className={view === "floor" ? "on" : ""} onClick={() => setView("floor")}>Floor</button><button className={view === "list" ? "on" : ""} onClick={() => setView("list")}>List</button></div>
          {kinds.length > 1 && (
            <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Table type">
              <option value="All">All types</option>
              {kinds.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
          )}
        </div>
      </div>
      {(restaurant.latitude == null || restaurant.longitude == null) && (
        <div className="fl-pin" role="alert"><b>Pin your restaurant&apos;s location</b><span>Guests can&apos;t open the menu or order by QR until you do — it&apos;s how Parosa checks they&apos;re really at your table.</span><Link href="/settings/location">Pin it now →</Link></div>
      )}
      <div className="fl-counts">
        <span className="c free">Free {count("free")}</span>
        <span className="c seated">Just seated {count("seated")}</span>
        <span className="c cooking">Cooking {count("cooking")}</span>
        <span className="c ready">Food ready {count("ready")}</span>
        <span className="c bill">Waiting to pay {count("bill")}</span>
        {rows.some((r) => r.waiter || r.billAsked) && <span className="c call">🛎 Calls {rows.filter((r) => r.waiter || r.billAsked).length}</span>}
      </div>

      {view === "floor" ? (
        <div className="fl-zones">
          {halls.map((g) => {
            const grid = hallGrid(g.hall, g.tables, (r) => r.t.floor_slot ?? 0, (r) => r.t.shape === "sofa");
            return (
            <SkyHall key={g.hall.name} name={g.hall.name} entry={g.hall.entry} cols={grid.cols}>
              {gridRows(grid).map((row, ri) => (
                <SkyRow key={ri}>
                  {row.map(({ t: r, col }) => (
                    <SkySlot
                        key={r.t.id}
                        wide={r.t.shape === "sofa"}
                        col={col}
                        className={`fl-t ${r.stage}${r.waiter || r.billAsked || r.session?.accepted === false ? " alert" : ""}${r.booking ? " booked" : ""}`}
                        onClick={() => setOpenId(r.t.id)}
                        aria-label={`${tableLabel(r.t)}, ${STAGE_LABEL[r.stage]}`}
                      >
                        <TableArt shape={r.t.shape} name={r.t.name} seated={!!r.session} />
                        {info(r)}
                      </SkySlot>
                  ))}
                </SkyRow>
              ))}
            </SkyHall>
            );
          })}
          {offPlan.length > 0 && (
            <div className="fl-zone">
              <div className="fl-zh">Busy tables not on your floor plan · <Link href="/seat-reserve">place them in Seat Reserve</Link></div>
              <div className="fl-floor">
                {offPlan.map((r) => (
                  <button key={r.t.id} className={`fl-t ${r.stage}${r.waiter || r.billAsked || r.session?.accepted === false ? " alert" : ""}${r.booking ? " booked" : ""}`} onClick={() => setOpenId(r.t.id)} aria-label={`${tableLabel(r.t)}, ${STAGE_LABEL[r.stage]}`}>
                    <TableArt shape={r.t.shape} name={r.t.name} seated={!!r.session} />
                    {info(r)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="fl-list">
          {shown.map((r) => (
            <button key={r.t.id} className={`fl-li ${r.stage}`} onClick={() => setOpenId(r.t.id)}>
              <b>{r.t.name}</b><span className="st">{STAGE_LABEL[r.stage]}</span>
              <span>{r.t.kind}{r.t.area ? ` · ${r.t.area}` : ""}</span>
              <span>{r.session ? `#${r.session.code} · ${mins(r.session.opened_at, now)} min` : "—"}</span>
              <span>{r.bill ? rupees(r.bill) : "—"}</span>
              <span>{r.session ? waiterName(r.session.waiter_id) ?? "No waiter" : ""}</span>
            </button>
          ))}
        </div>
      )}

      {/* ---- bill paid → one-tap WhatsApp bill ---- */}
      {paid && (
        <div className="fl-paid" role="dialog" aria-modal="true" aria-label="Bill paid">
          <div className="fl-paidc">
            <span className="fl-paidt" aria-hidden="true">✓</span>
            <h3>{paid.table} · bill paid</h3>
            <p>{rupees(paid.total)} by {paid.via}. The table is free again.</p>
            {canWhatsApp ? (
              paidState === "sent" ? (
                <div className="fl-paidok">Bill sent on WhatsApp to ••••{paidPhone.replace(/\D/g, "").slice(-4)} ✓</div>
              ) : (
                <>
                  {!paid.phone && (
                    <label className="fl-paidin">Guest&apos;s WhatsApp number
                      <span><b>+91</b><input type="tel" inputMode="numeric" maxLength={14} placeholder="98765 43210" value={paidPhone} onChange={(e) => { setPaidPhone(e.target.value.replace(/[^\d ]/g, "")); setPaidState(""); }} /></span>
                    </label>
                  )}
                  <button className="fl-wa" onClick={sendPaidBill} disabled={paidState === "sending"}>
                    <svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.5 15.2L2 22l4.9-1.3A10 10 0 1 0 12 2Zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .1-1.7-.1-.4-.2-1-.4-1.6-.7-2.9-1.2-4.7-4.1-4.9-4.3-.1-.2-1.1-1.5-1.1-2.8 0-1.3.7-2 .9-2.2.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.3 0 .5l-.4.6c-.2.2-.3.4-.1.7.2.3.9 1.4 1.9 2.3 1.3 1.1 2.3 1.5 2.6 1.6.3.1.5.1.6-.1l.7-.9c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.1.1.6-.1 1.2Z" /></svg>
                    {paidState === "sending" ? "Sending…" : paid.phone ? `Send bill on WhatsApp · ••••${paid.phone.slice(-4)}` : "Send bill on WhatsApp"}
                  </button>
                  {paidState === "failed" && <p className="fl-paiderr">{paidPhone.replace(/\D/g, "").length < 10 ? "Enter the guest's 10-digit number." : "Couldn't send — check the number and try again."}</p>}
                </>
              )
            ) : (
              <p className="fl-muted">WhatsApp bills come with the Growth plan. <Link href="/settings/plan">Upgrade</Link></p>
            )}
            <button className="fl-paiddone" onClick={() => setPaid(null)}>Done</button>
          </div>
        </div>
      )}

      {/* ---- table panel ---- */}
      {open && (
        <div className="fl-back" onClick={() => setOpenId(null)}>
          <div className="fl-panel" role="dialog" aria-label={`${tableLabel(open.t)} details`} onClick={(e) => e.stopPropagation()}>
            <div className="fl-ph">
              <div><h4>{tableLabel(open.t)} <small>· {open.t.kind}{open.t.area ? ` · ${open.t.area}` : ""}</small></h4>
                {open.session
                  ? <p>Session #{open.session.code} · started {new Date(open.session.opened_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })} · {open.session.phones} {open.session.phones === 1 ? "phone" : "phones"} · last activity {mins(open.session.last_activity_at, now)} min ago</p>
                  : <p>No guests at this table.</p>}
              </div>
              <span className={`fl-badge ${open.stage}`}>{STAGE_LABEL[open.stage]}</span>
              <button className="fl-x" onClick={() => setOpenId(null)} aria-label="Close">×</button>
            </div>

            {open.session && (
              <div className="fl-pb">
                <div className="fl-box">
                  <b className="fl-bt">Orders in this session</b>
                  {open.orders.length === 0 && <p className="fl-muted">No orders yet.</p>}
                  {open.orders.map((o) => (
                    <div key={o.id} className="fl-item">
                      <span>#{o.order_no} · {o.items.map((i) => `${i.qty} × ${i.name}`).join(", ")}{o.note && <em className="fl-note">✎ {o.note}</em>}</span>
                      <span className={`fl-os ${o.status}`}>{STATUS_LABEL[o.status] ?? o.status}</span>
                    </div>
                  ))}
                  {!!open.session.booking_charge && <div className="fl-item"><span>Table booking</span><span>{rupees(open.session.booking_charge)}</span></div>}
                  <div className="fl-item tot"><b>Table bill</b><b>{rupees(open.bill)}</b></div>
                </div>

                <div className="fl-side">
                  {open.session.accepted === false && (
                    <div className="fl-box fl-req">
                      <b className="fl-bt">New guests at this table</b>
                      <div className="fl-reqrow"><span>They can order once you accept the table.</span>
                        <button disabled={!!busy} onClick={() => act("accept", () => acceptSession(open.session!.id))}>{busy === "accept" ? "…" : "Accept table"}</button></div>
                    </div>
                  )}
                  {(open.waiter || open.billAsked) && (
                    <div className="fl-box fl-req">
                      <b className="fl-bt">Guest asked</b>
                      {open.waiter && (
                        <div className="fl-reqrow"><span>🛎 Call waiter · {mins(open.session.waiter_call_at!, now)} min ago</span>
                          <button disabled={!!busy} onClick={() => act("seen", () => clearWaiterCall(open.session!.id))}>{busy === "seen" ? "…" : "Mark attended"}</button></div>
                      )}
                      {open.billAsked && <div className="fl-reqrow"><span>₹ Bill my amount · {mins(open.session.bill_asked_at!, now)} min ago</span></div>}
                    </div>
                  )}
                  <div className="fl-box">
                    <b className="fl-bt">Waiter</b>
                    {staff.length === 0 ? <p className="fl-muted">Add staff in <Link href="/staff">Staff &amp; Admin</Link> to assign them.</p> : (
                      <div className="fl-chips">
                        {staff.map((s) => (
                          <button key={s.id} className={open.session!.waiter_id === s.id ? "on" : ""} disabled={!!busy}
                            onClick={() => act("waiter", () => assignWaiter(open.session!.id, open.session!.waiter_id === s.id ? null : s.id))}>{s.name}</button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="fl-box">
                    <b className="fl-bt">Payment received</b>
                    <div className="fl-pay">
                      <button disabled={!!busy || open.orders.length === 0} onClick={() => act("upi", () => closeTable(open, "UPI"))}>{busy === "upi" ? "Closing…" : "UPI ✓ · close table"}</button>
                      <button disabled={!!busy || open.orders.length === 0} onClick={() => act("cash", () => closeTable(open, "Cash"))}>{busy === "cash" ? "Closing…" : "Cash ✓ · close table"}</button>
                    </div>
                    <p className="fl-muted">Marks every order paid, adds stamp-card ticks, and frees the table for the next guests.</p>
                  </div>
                  <div className="fl-box">
                    <b className="fl-bt">Other</b>
                    <div className="fl-chips">
                      <Link href="/orders" className="fl-lnk">Bills &amp; WhatsApp →</Link>
                      <button className="danger" disabled={!!busy} onClick={() => {
                        if (!window.confirm(`Free ${tableLabel(open.t)} without payment? Its orders stay in Orders as unpaid.`)) return;
                        act("free", async () => { await freeSession(open.session!.id); setOpenId(null); });
                      }}>Free this table</button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
