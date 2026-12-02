"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { currentLocation, joinSession, rememberSession, rememberedSession, requestHelp, restaurantHere, sessionStatus, tableLabel, type HereResult, type JoinResult } from "@/lib/tables";
import { listenLive } from "@/lib/live";
import "./sessiongate.css";

/*
 * Table sessions on the guest menu (migration 0015).
 *
 * A scan opens the table's session, or joins it when other phones at the table
 * already have one. The guest must be at the restaurant (the distance check
 * runs in the database): until then a solid screen covers the menu — there is
 * no "see the menu only" way round it. When the owner closes the session, the
 * phone starts fresh.
 */

type Phase =
  | "off"        // no sessions here (food court, preview, or the database isn't updated yet)
  | "checking"   // first call to the database
  | "ask"        // need the phone's location
  | "locating"
  | "far"
  | "setup"      // 0019: the restaurant hasn't pinned its location yet
  | "waiting"    // 0019: the staff must accept this new table first
  | "denied"     // location refused or unavailable
  | "joined"     // other phones already at this table → confirm joining
  | "ok"
  | "browse"     // menu only, no ordering
  | "closed"     // the owner turned this table off (same link — it works again when turned on)
  | "unknown"    // a QR for a table that no longer exists
  | "paid";      // the owner closed the session after payment

export type TableSessionState = {
  phase: Phase;
  sessionId: string | null;
  sessionCode: string | null;
  tableName: string | null;
  canOrder: boolean;
  /** The guest asked for the bill (from this phone or another at the table). */
  billAsked: boolean;
  /** First name of the waiter looking after this table, once assigned. */
  waiterName: string | null;
  /** Ring the staff: a waiter, or the bill. */
  request: (kind: "waiter" | "bill") => Promise<void>;
  /** Call when an order is refused because the session ended. */
  expired: () => void;
  /** Menus without tables: the guest's checked location, sent with each order (0019). */
  coords: { lat: number; lng: number } | null;
};

const POLL_MS = 30000;
const POLL_WAIT_MS = 5000; // waiting for the staff to accept the table
const POLL_LIVE_MS = 60000; // safety net while live updates are connected (0021)
const POLL_BILL_MS = 8000; // waiting for the owner to close the bill

export function useTableSession({ restaurantId, slug, table, enabled }: { restaurantId: string; slug: string; table: string; enabled: boolean }) {
  const [phase, setPhase] = useState<Phase>(enabled ? "checking" : "off");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessionCode, setSessionCode] = useState<string | null>(null);
  const [billAsked, setBillAsked] = useState(false);
  const [waiterName, setWaiterName] = useState<string | null>(null);
  const [tableName, setTableName] = useState<string | null>(null);
  const [others, setOthers] = useState(0);
  const [distance, setDistance] = useState(0);
  const [denied, setDenied] = useState("");
  const [noTables, setNoTables] = useState(false);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [live, setLive] = useState(false);   // live updates for this table session
  const [ping, setPing] = useState(0);       // bumps when the database signals a change
  const alive = useRef(true);
  // set back to true on (re)mount — React's dev double-mount runs the cleanup once first
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // menus without tables (0019): the location is checked on its own, then the menu opens
  const applyHere = useCallback((h: HereResult | null, at: { lat: number; lng: number } | null) => {
    if (!alive.current) return;
    if (!h || h.status === "unknown") { setPhase("off"); return; }
    if (h.status === "setup") { setPhase("setup"); return; }
    if (h.status === "need_location") { setPhase("ask"); return; }
    if (h.status === "far") { setDistance(h.distance_m); setPhase("far"); return; }
    setCoords(at);
    setPhase("ok");
  }, []);

  const apply = useCallback((r: JoinResult | null) => {
    if (!alive.current) return;
    if (!r) { setPhase("off"); return; }
    if (r.status === "no_table") {
      setNoTables(true);
      restaurantHere(restaurantId, null).then((h) => applyHere(h, null));
      return;
    }
    if (r.status === "unknown") { setPhase("unknown"); return; }
    if ("table_name" in r && r.table_name) setTableName(tableLabel({ name: r.table_name }));
    if (r.status === "off") { setPhase("closed"); return; }
    if (r.status === "setup") { setPhase("setup"); return; }
    if (r.status === "need_location") { setPhase("ask"); return; }
    if (r.status === "far") { setDistance(r.distance_m); setPhase("far"); return; }
    setSessionId(r.session_id);
    setSessionCode(r.code);
    rememberSession(slug, table, r.session_id);
    if (r.status === "waiting") { setPhase("waiting"); return; }
    if (r.status === "joined" && r.phones > 1) { setOthers(r.phones - 1); setPhase("joined"); }
    else setPhase("ok");
  }, [slug, table, restaurantId, applyHere]);

  const start = useCallback(async (fresh = false) => {
    if (!enabled) return;
    const prev = fresh ? null : rememberedSession(slug, table);
    apply(await joinSession(restaurantId, table, null, prev));
  }, [enabled, restaurantId, slug, table, apply]);

  // first check when the menu opens
  useEffect(() => {
    if (!enabled) return;
    joinSession(restaurantId, table, null, rememberedSession(slug, table)).then(apply);
  }, [enabled, restaurantId, slug, table, apply]);

  const allow = useCallback(async () => {
    setPhase("locating");
    try {
      const at = await currentLocation();
      if (noTables) applyHere(await restaurantHere(restaurantId, at), at);
      else apply(await joinSession(restaurantId, table, at, rememberedSession(slug, table)));
    } catch (e) {
      const code = (e as GeolocationPositionError)?.code;
      setDenied(code === 1
        ? "Location is off for this site. Turn it on in your browser settings."
        : "We couldn't get your location. Step near a window and try again.");
      setPhase("denied");
    }
  }, [restaurantId, slug, table, apply, applyHere, noTables]);

  // live updates for this table: bill closed, waiter assigned, table accepted… → check now
  useEffect(() => {
    if (!sessionId) return;
    return listenLive(`session:${sessionId}`, () => setPing((n) => n + 1), setLive);
  }, [sessionId]);

  // waiting for the staff to accept this table → check now on a signal, else every few seconds
  useEffect(() => {
    if (phase !== "waiting" || !sessionId) return;
    const check = () => { joinSession(restaurantId, table, null, sessionId).then(apply); };
    if (ping) check();
    const t = setInterval(check, live ? POLL_LIVE_MS : POLL_WAIT_MS);
    return () => clearInterval(t);
  }, [phase, sessionId, restaurantId, table, apply, ping, live]);

  const reset = useCallback(() => {
    rememberSession(slug, table, null);
    setSessionId(null);
    setSessionCode(null);
    setBillAsked(false);
    setPhase("checking");
    start(true);
  }, [slug, table, start]);

  // the owner closes the session after payment → thank the guest and start fresh next time
  useEffect(() => {
    if (!sessionId || (phase !== "ok" && phase !== "joined")) return;
    const check = async () => {
      const s = await sessionStatus(sessionId);
      if (!alive.current || !s) return;
      if (s.status !== "closed") { if (s.bill_asked) setBillAsked(true); setWaiterName(s.waiter_name ?? null); return; }
      rememberSession(slug, table, null);
      setSessionId(null);
      setBillAsked(false);
      if (s.close_reason === "paid") setPhase("paid");
      else { setPhase("checking"); start(true); }
    };
    if (ping) void check();
    const t = setInterval(check, live ? POLL_LIVE_MS : billAsked ? POLL_BILL_MS : POLL_MS);
    return () => clearInterval(t);
  }, [sessionId, phase, slug, table, start, billAsked, ping, live]);

  // the waiter's name as soon as the table is confirmed (the poll above keeps it fresh)
  useEffect(() => {
    if (!sessionId) return;
    let live = true;
    sessionStatus(sessionId).then((s) => { if (live && s) setWaiterName(s.waiter_name ?? null); });
    return () => { live = false; };
  }, [sessionId]);

  const request = useCallback(async (kind: "waiter" | "bill") => {
    if (!sessionId) throw new Error("no session");
    await requestHelp(sessionId, kind);
    if (kind === "bill") setBillAsked(true);
  }, [sessionId]);

  const state: TableSessionState = {
    phase,
    sessionId,
    sessionCode,
    tableName,
    canOrder: phase === "off" || phase === "ok",
    billAsked,
    waiterName,
    request,
    expired: reset,
    coords,
  };
  const ui = { phase, others, distance, denied, tableName, allow, browse: () => setPhase("browse"), join: () => setPhase("ok"), retry: () => { setPhase("checking"); start(); }, reset };
  return { state, ui };
}

type Ui = ReturnType<typeof useTableSession>["ui"];

/** Full-screen steps shown over the menu: location, too far, join the table, table off, bill paid. */
export function SessionGate({ ui, restaurantName, reviewUrl, stamp }: { ui: Ui; restaurantName: string; reviewUrl?: string | null; stamp?: ReactNode }) {
  const { phase } = ui;
  if (phase === "off" || phase === "ok" || phase === "browse") return null;
  const where = ui.tableName ?? "your table";
  const km = ui.distance >= 1000 ? `${(ui.distance / 1000).toFixed(1)} km` : `${ui.distance} m`;
  // until the guest is confirmed at the table, nothing of the menu shows through
  const solid = phase !== "joined";

  return (
    <div className={`sg-wrap${solid ? " solid" : ""}`} role="dialog" aria-modal="true" aria-label="Table check">
      <div className="sg-card">
        <div className="sg-name">{restaurantName}</div>
        {phase === "checking" && (<><span className="sg-spin" aria-hidden="true" /><p className="sg-sub">Getting {where} ready…</p></>)}

        {(phase === "ask" || phase === "locating") && (
          <>
            <span className="sg-ic" aria-hidden="true">📍</span>
            <h2>Confirm you&apos;re at the restaurant</h2>
            <p className="sg-sub">We check your location once. The menu and ordering open only for guests at the table.</p>
            <button className="sg-btn" onClick={ui.allow} disabled={phase === "locating"}>{phase === "locating" ? "Checking…" : "Allow location"}</button>
          </>
        )}

        {phase === "far" && (
          <>
            <span className="sg-ic" aria-hidden="true">🧭</span>
            <h2>You&apos;re not at the restaurant</h2>
            <p className="sg-sub">Please visit {restaurantName} to see the menu and order. You&apos;re about {km} away.</p>
            <button className="sg-btn" onClick={ui.allow}>I&apos;m here — check again</button>
          </>
        )}

        {phase === "denied" && (
          <>
            <span className="sg-ic" aria-hidden="true">🔒</span>
            <h2>Location needed</h2>
            <p className="sg-sub">{ui.denied} The menu opens once we know you&apos;re at the restaurant.</p>
            <button className="sg-btn" onClick={ui.allow}>Try again</button>
          </>
        )}

        {phase === "setup" && (
          <>
            <span className="sg-ic" aria-hidden="true">🛠</span>
            <h2>Not taking QR orders yet</h2>
            <p className="sg-sub">{restaurantName} is still setting up QR ordering. Please ask the staff to take your order.</p>
          </>
        )}

        {phase === "waiting" && (
          <>
            <span className="sg-spin" aria-hidden="true" />
            <h2>Confirming {where}…</h2>
            <p className="sg-sub">A staff member is confirming your table. The menu opens on its own in a moment.</p>
          </>
        )}

        {phase === "joined" && (
          <>
            <span className="sg-ic" aria-hidden="true">👥</span>
            <h2>Join {where}&apos;s order?</h2>
            <p className="sg-sub">{ui.others === 1 ? "1 person at this table is" : `${ui.others} people at this table are`} already ordering. Anything you add goes on the same table bill.</p>
            <button className="sg-btn" onClick={ui.join}>Join table</button>
          </>
        )}

        {phase === "closed" && (
          <>
            <span className="sg-ic" aria-hidden="true">🍽</span>
            <h2>{where} isn&apos;t taking orders right now</h2>
            <p className="sg-sub">Please ask the staff — they&apos;ll seat you or take your order.</p>
          </>
        )}

        {phase === "unknown" && (
          <>
            <span className="sg-ic" aria-hidden="true">🔎</span>
            <h2>This table wasn&apos;t found</h2>
            <p className="sg-sub">This QR isn&apos;t linked to a table any more. Please ask the staff for help.</p>
          </>
        )}

        {phase === "paid" && <PaidScreen restaurantName={restaurantName} reviewUrl={reviewUrl} stamp={stamp} />}
      </div>
    </div>
  );
}

const CLOSE_AFTER_S = 45; // long enough to tap "Rate us on Google" first

/**
 * Bill paid: thank the guest, offer the Google review, then close this visit.
 * Browsers only let a page close itself when a script opened it, so if the tab
 * stays open the screen turns into a plain "visit closed" card — the menu is
 * gone and a new scan starts a fresh visit.
 */
function PaidScreen({ restaurantName, reviewUrl, stamp }: { restaurantName: string; reviewUrl?: string | null; stamp?: ReactNode }) {
  const [left, setLeft] = useState(CLOSE_AFTER_S);
  useEffect(() => {
    const t = setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (left !== 0) return;
    try { window.close(); } catch { /* not allowed — the closed card shows instead */ }
  }, [left]);

  if (left === 0) {
    return (
      <>
        <span className="sg-ic ok" aria-hidden="true">✓</span>
        <h2>Visit closed</h2>
        <p className="sg-sub">Thank you for dining at {restaurantName}. You can close this page now — scan the QR on your table to order again next time.</p>
      </>
    );
  }
  return (
    <>
      <span className="sg-ic ok" aria-hidden="true">✓</span>
      <h2>Thank you! Visit again 🙏</h2>
      <p className="sg-sub">Your bill is paid. We hope you enjoyed your meal at {restaurantName}.</p>
      {stamp}
      {reviewUrl && (
        <div className="sg-rate">
          <b>How was your meal?</b>
          <span className="sg-stars" aria-hidden="true">★★★★★</span>
          <a className="sg-btn" href={reviewUrl} target="_blank" rel="noopener noreferrer">Rate us on Google</a>
        </div>
      )}
      <p className="sg-closing" role="timer">This page closes in {left}s</p>
    </>
  );
}
