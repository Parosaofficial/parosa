"use client";

import { useState } from "react";
import Link from "next/link";
import { COMPARE, COMPARE_FIRST, PLANS } from "@/lib/plans";

/*
 * The pricing block — plan cards (monthly / yearly), founding offer and the
 * comparison table. Shared by the homepage (#pricing) and www.parosa.food/pricing,
 * so prices only ever change in src/lib/plans.ts.
 */

const Tick = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;

/** `page`: the standalone /pricing page — the title is the page's h1. */
export function PricingSection({ page = false }: { page?: boolean }) {
  const [yearly, setYearly] = useState(false);
  const [allRows, setAllRows] = useState(false);
  const Title = page ? "h1" : "h2";

  return (
    <section className="lp-sec alt" id="pricing">
      <div className="lp-wrap">
        <div className="lp-center" data-reveal>
          <div className="lp-eyebrow">Pricing</div>
          <Title className="lp-h2">Simple, transparent pricing</Title>
          {page && <p className="lp-planlead">One flat monthly fee per outlet. 0% commission on every order, always. Start with a 14-day free trial — no card needed.</p>}
          <div className="lp-toggle" role="tablist" aria-label="Billing period">
            <button role="tab" aria-selected={!yearly} className={!yearly ? "on" : ""} onClick={() => setYearly(false)}>Monthly</button>
            <button role="tab" aria-selected={yearly} className={yearly ? "on" : ""} onClick={() => setYearly(true)}>Yearly <em>2 months free</em></button>
          </div>
        </div>
        <div className="lp-founder" data-reveal>🎉 Founding offer: the first 100 restaurants keep their price <b>for life</b></div>
        <div className="lp-plans">
          {PLANS.map((p) => (
            <div key={p.id} className={`lp-plan${p.popular ? " pop" : ""}`} data-reveal>
              {p.popular && <span className="badge">Most popular</span>}
              <div className="pn">{p.name}</div>
              <div className="pt">{p.blurb}</div>
              <div className="pp"><b>₹{(yearly ? p.yearly : p.price).toLocaleString("en-IN")}</b><span>{yearly ? "/year" : "/month"} + GST</span></div>
              <div className="pb">{yearly ? `You save ₹${(p.price * 12 - p.yearly).toLocaleString("en-IN")}` : "billed monthly"}</div>
              <ul>
                {p.includes.map((f) => <li key={f}><Tick />{f}</li>)}
                {p.coming?.map((f) => <li key={f} className="soon"><Tick />{f}<em>Coming soon</em></li>)}
              </ul>
              <Link href="/signup" className={`lp-btn ${p.popular ? "white" : "outline"} block`}>Start free trial</Link>
            </div>
          ))}
        </div>
        <p className="lp-planfoot">14-day free trial with every feature · 0% commission on every plan · prices per outlet</p>

        <div className="lp-compare" data-reveal>
          <div className="lp-cmp-h">Compare plans</div>
          <div className="lp-cmp-scroll">
            <table>
              <thead><tr><th scope="col">Feature</th>{PLANS.map((p) => <th key={p.id} scope="col">{p.name}</th>)}</tr></thead>
              <tbody>
                {COMPARE.slice(0, allRows ? COMPARE.length : COMPARE_FIRST).map((r) => (
                  <tr key={r.label}><th scope="row">{r.label}</th>{r.cells.map((c, i) => <td key={i} className={c === "✓" ? "y" : c === "—" ? "n" : ""}>{c}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
          <button className="lp-cmp-more" aria-expanded={allRows} onClick={() => setAllRows((v) => !v)}>
            {allRows ? "Show fewer" : "View all features"} <span aria-hidden="true">↓</span>
          </button>
        </div>
      </div>
    </section>
  );
}
