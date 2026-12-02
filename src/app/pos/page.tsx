"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { RestaurantLogo } from "@/components/RestaurantLogo";
import { AppLoading } from "@/components/AppLoading";
import { createOrder, getMenu, staffCustomerLookup } from "@/lib/db";
import { clearStaffSession, useStaff } from "@/lib/useStaff";
import { rewardText, staffLoyalty, staffRedeem, type StaffLoyalty } from "@/lib/loyalty";
import type { Category, Dish, Restaurant } from "@/lib/types";
import { staffOrderToTable, type SeatedTable } from "@/lib/staffFloor";
import { WaiterCalls } from "./WaiterCalls";
import { StaffFloor } from "./StaffFloor";
import "./pos.css";

export default function POS() {
  const router = useRouter();
  const { staff, ready } = useStaff();
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [cats, setCats] = useState<Category[]>([]);
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [loading, setLoading] = useState(true);

  const [table, setTable] = useState("");
  // 0024: the floor first — tap a table to seat guests / add to its order
  const [view, setView] = useState<"floor" | "order">("floor");
  const [seated, setSeated] = useState<SeatedTable | null>(null);
  const [phone, setPhone] = useState("");
  const [custName, setCustName] = useState("");
  const [looking, setLooking] = useState(false);
  const [stamps, setStamps] = useState<StaffLoyalty | null>(null); // the guest's stamp card, after "Find"
  const [redeeming, setRedeeming] = useState(false);
  const [activeCat, setActiveCat] = useState("");
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [placing, setPlacing] = useState(false);
  const [doneNo, setDoneNo] = useState<string | null>(null);
  const [custOpen, setCustOpen] = useState(false); // phone: customer fields fold away
  const [cartOpen, setCartOpen] = useState(false);  // phone: the order opens as a sheet
  const [toast, setToast] = useState("");
  const showToast = (m: string) => { setToast(m); setTimeout(() => setToast(""), 2200); };

  useEffect(() => {
    (async () => {
      if (!staff) return;
      const m = await getMenu(staff.slug);
      if (m) { setRestaurant(m.restaurant); setCats(m.categories); setDishes(m.dishes); setActiveCat(m.categories[0]?.id ?? ""); }
      setLoading(false);
    })();
  }, [staff]);

  const byId = useMemo(() => Object.fromEntries(dishes.map((d) => [d.id, d])), [dishes]);
  const shown = useMemo(
    () => dishes.filter((d) => d.available && (search ? d.name.toLowerCase().includes(search.toLowerCase()) : d.category_id === activeCat)),
    [dishes, search, activeCat]
  );
  const { count, sub, gst, grand } = useMemo(() => {
    let c = 0, s = 0;
    for (const id in cart) { const d = byId[id]; if (d) { c += cart[id]; s += cart[id] * d.price; } }
    const g = Math.round(s * 0.05);
    return { count: c, sub: s, gst: g, grand: s + g };
  }, [cart, byId]);

  const add = (id: string) => setCart((c) => ({ ...c, [id]: (c[id] || 0) + 1 }));
  const dec = (id: string) => setCart((c) => { const q = (c[id] || 0) - 1; const n = { ...c }; if (q <= 0) delete n[id]; else n[id] = q; return n; });
  const cartLines = Object.keys(cart).map((id) => ({ d: byId[id], q: cart[id] })).filter((e) => e.d);

  const lookup = async () => {
    if (!staff || !phone.trim()) return;
    setLooking(true);
    try {
      const [name, card] = await Promise.all([
        staffCustomerLookup(staff.restaurant_id, staff.code, phone),
        staffLoyalty(staff.restaurant_id, staff.code, phone),
      ]);
      setStamps(card && card.enabled ? card : null);
      if (card && card.enabled && card.stamps >= card.goal) showToast(`🎁 Reward ready${name ? ` for ${name}` : ""}!`);
      else if (name) { setCustName(name); showToast(`Welcome back, ${name}`); }
      else showToast("New customer — add their name");
      if (name) setCustName(name);
    } catch { /* ignore */ }
    finally { setLooking(false); }
  };

  const giveReward = async () => {
    if (!staff || !stamps) return;
    setRedeeming(true);
    try {
      const left = await staffRedeem(staff.restaurant_id, staff.code, phone);
      setStamps({ ...stamps, stamps: left });
      showToast(`Reward given — ${rewardText(stamps.reward)} 🎉`);
    } catch { showToast("Could not redeem — try again"); }
    finally { setRedeeming(false); }
  };

  const place = async () => {
    if (!staff || !restaurant) return;
    if (!table.trim()) { showToast("Enter a table number"); return; }
    if (count === 0) { showToast("Add at least one item"); return; }
    setPlacing(true);
    try {
      const items = Object.keys(cart).map((id) => ({ dish_id: id, name: byId[id].name, qty: cart[id], price: byId[id].price }));
      const order = await createOrder({
        restaurantId: restaurant.id, table: table.trim(), items, subtotal: sub, gst, total: grand,
        phone: phone.trim() || undefined, customerName: custName.trim() || undefined, staffName: staff.staff_name,
        staffId: staff.staff_id, staffCode: staff.code,
      });
      // taken from the floor: the order joins that table's bill and the owner's floor
      if (seated && seated.table_code === table.trim()) await staffOrderToTable(staff, order.id, seated.session_id);
      setDoneNo(order.order_no ?? "");
      setCartOpen(false);
    } catch (e) {
      const why = String((e as { message?: string })?.message ?? "");
      showToast(/sign-in has expired|sold out|no longer on the menu|quantities|plan includes/i.test(why) ? why : "Could not place order — try again");
    }
    finally { setPlacing(false); }
  };

  const newOrder = () => { setStamps(null); setDoneNo(null); setCartOpen(false); setCart({}); setTable(""); setSeated(null); setPhone(""); setCustName(""); setSearch(""); setView("floor"); };
  const fromFloor = (t: SeatedTable) => { setSeated(t); setTable(t.table_code); setView("order"); showToast(`${t.table_name} — add the items`); };
  const logout = () => { clearStaffSession(); router.replace("/login/staff"); };

  if (!ready || !staff) return <AppLoading label="Opening POS…" />;

  return (
    <div className="pos">
      <header className="pos-top">
        <div className="pos-brand">
          {restaurant ? <RestaurantLogo restaurant={restaurant} size={36} /> : <span className="pos-lg" />}
          <div><div className="rn">{staff.restaurant_name}</div><div className="sub">POS · Take orders</div></div>
        </div>
        <div className="pos-who">
          <span className="chip"><i>{staff.staff_name.trim().slice(0, 1).toUpperCase()}</i>{staff.staff_name}</span>
          <button className="pos-out" onClick={logout} title="Log out" aria-label="Log out">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="M16 17l5-5-5-5" /><path d="M21 12H9" /></svg>
          </button>
        </div>
      </header>

      {/* tables calling this waiter: banner + vibration */}
      <WaiterCalls staff={staff} />

      <div className="pos-views" role="tablist" aria-label="POS view">
        <button role="tab" aria-selected={view === "floor"} className={view === "floor" ? "on" : ""} onClick={() => setView("floor")}>Floor</button>
        <button role="tab" aria-selected={view === "order"} className={view === "order" ? "on" : ""} onClick={() => setView("order")}>Take order{seated ? ` · ${seated.table_name}` : ""}</button>
      </div>

      {view === "floor" ? (
        <div className="pos-floor"><StaffFloor staff={staff} onSeat={fromFloor} /></div>
      ) : loading ? (
        <div style={{ padding: 50, textAlign: "center", color: "var(--muted)" }}>Loading menu…</div>
      ) : (
        <div className="pos-grid">
          {/* LEFT — order details + menu */}
          <div className="pos-main">
            <div className={`pos-card pos-cust${custOpen ? " open" : ""}`}>
              <div className="pos-row3">
                <div className="pos-f"><label>Table{seated && seated.table_code === table.trim() ? ` · ${seated.table_name}` : ""}</label><input className="pos-tbl" inputMode="numeric" placeholder="e.g. 5" value={table} onChange={(e) => setTable(e.target.value)} /></div>
                <div className="pos-f grow pos-conly"><label>Customer phone <span className="opt">· optional</span></label><div className="pos-inline"><input inputMode="numeric" placeholder="98765 43210" value={phone} onChange={(e) => { setPhone(e.target.value); setStamps(null); }} onKeyDown={(e) => e.key === "Enter" && lookup()} /><button onClick={lookup} disabled={looking || !phone.trim()}>{looking ? "…" : "Find"}</button></div></div>
                <div className="pos-f grow pos-conly"><label>Customer name <span className="opt">· optional</span></label><input placeholder="Name (saved for next time)" value={custName} onChange={(e) => setCustName(e.target.value)} /></div>
              </div>
              {stamps && (
                <div className={`pos-stamps${stamps.stamps >= stamps.goal ? " ready" : ""}`}>
                  <span className="dots">{Array.from({ length: Math.min(stamps.goal, 12) }, (_, i) => <i key={i} className={i < Math.min(stamps.stamps, stamps.goal) ? "on" : ""} />)}</span>
                  {stamps.stamps >= stamps.goal ? (
                    <><b>Reward ready · {rewardText(stamps.reward)}</b><button onClick={giveReward} disabled={redeeming}>{redeeming ? "…" : "Give reward"}</button></>
                  ) : (
                    <b>{stamps.stamps}/{stamps.goal} stamps · {stamps.goal - stamps.stamps} more to {rewardText(stamps.reward)}</b>
                  )}
                </div>
              )}
              <button className="pos-custmore" onClick={() => setCustOpen((o) => !o)}>
                {custOpen ? "Hide customer details" : custName || phone ? `Customer · ${custName || phone}` : "+ Add customer details"}
              </button>
            </div>

            <div className="pos-menuhd">
              <div className="pos-cats">
                {cats.map((c) => <button key={c.id} className={`pos-pill${!search && c.id === activeCat ? " on" : ""}`} onClick={() => { setSearch(""); setActiveCat(c.id); }}>{c.name}</button>)}
              </div>
              <div className="pos-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3-3" /></svg><input placeholder="Search dishes…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
            </div>

            <div className="pos-dishes">
              {shown.length === 0 ? (
                <div style={{ padding: 30, textAlign: "center", color: "var(--muted)", fontSize: 13, gridColumn: "1/-1" }}>No dishes here.</div>
              ) : shown.map((d) => {
                const q = cart[d.id] || 0;
                return (
                  <div key={d.id} className={`pos-dish${q > 0 ? " in" : ""}`}>
                    <button className="pos-dishtap" onClick={() => add(d.id)} aria-label={`Add ${d.name}`}>
                      <span className={`pos-vd${d.is_veg ? "" : " nv"}`} />
                      <span className="dn">{d.name}</span>
                      <span className="pr">₹{d.price}</span>
                    </button>
                    {q > 0 ? (
                      <div className="pos-dishq">
                        <button onClick={() => dec(d.id)} aria-label={`Remove one ${d.name}`}>−</button>
                        <span>{q}</span>
                        <button onClick={() => add(d.id)} aria-label={`Add one ${d.name}`}>+</button>
                      </div>
                    ) : (
                      <span className="pos-dishadd" aria-hidden="true">+</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* RIGHT — running order */}
          <aside className={`pos-cartcol${cartOpen ? " open" : ""}`}>
            <div className="pos-sheetback" onClick={() => setCartOpen(false)} />
            <div className="pos-card pos-cart">
              <div className="pos-cart-hd">
                <h3>Current order{table ? <em> · Table {table}</em> : null}</h3>
                {count > 0 && <button className="clear" onClick={() => setCart({})}>Clear</button>}
                <button className="pos-sheetx" onClick={() => setCartOpen(false)} aria-label="Close">×</button>
              </div>
              <div className="pos-cart-list">
                {cartLines.length === 0 ? (
                  <div className="pos-empty">Tap dishes to add them here.</div>
                ) : cartLines.map(({ d, q }) => (
                  <div key={d.id} className="pos-cline">
                    <div className="ci"><div className="cn">{d.name}</div><div className="cp">₹{d.price}</div></div>
                    <div className="pos-step"><button onClick={() => dec(d.id)}>−</button><span>{q}</span><button onClick={() => add(d.id)}>+</button></div>
                    <div className="clt">₹{q * d.price}</div>
                  </div>
                ))}
              </div>
              {count > 0 && (
                <div className="pos-tot">
                  <div className="tr"><span>Subtotal</span><span>₹{sub}</span></div>
                  <div className="tr"><span>GST (5%)</span><span>₹{gst}</span></div>
                  <div className="tr grand"><span>Total</span><span>₹{grand}</span></div>
                </div>
              )}
              <button className="pos-place" onClick={place} disabled={placing || count === 0}>{placing ? "Placing…" : `Place order · ₹${grand}`}</button>
              <button className="pos-sheetadd" onClick={() => setCartOpen(false)}>← Add more dishes</button>
            </div>
          </aside>
        </div>
      )}

      {/* mobile sticky bar */}
      {!loading && count > 0 && (
        <div className="pos-bottombar">
          <div><b>{count} item{count > 1 ? "s" : ""}</b><span>₹{grand}</span></div>
          <button onClick={() => setCartOpen(true)}>Review order →</button>
        </div>
      )}

      {doneNo && (
        <div className="pos-done">
          <div className="tick">✓</div>
          <h2>Order placed!</h2>
          <p>Order <b>#{doneNo}</b>{table ? ` · Table ${table}` : ""} is now on the kitchen board.</p>
          <button className="pos-place" onClick={newOrder}>+ New order</button>
        </div>
      )}

      <div className={`pos-toast${toast ? " show" : ""}`}>{toast}</div>
    </div>
  );
}
