import type { Metadata } from "next";
import Link from "next/link";
import { Brand } from "../Landing";
import { PricingSection } from "../PricingSection";
import { PLANS } from "@/lib/plans";
import "../landing.css";

/*
 * www.parosa.food/pricing — the plans on their own page, so search engines can
 * show a "Pricing" link under Parosa (the homepage keeps the same block at #pricing).
 */

const from = Math.min(...PLANS.map((p) => p.price));

export const metadata: Metadata = {
  title: "Pricing",
  description: `Parosa plans from ₹${from}/month per outlet: QR menu & table ordering, WhatsApp bills, kitchen display, loyalty cards and table booking. 0% commission. 14-day free trial.`,
  alternates: { canonical: "/pricing" },
  openGraph: { title: "Parosa pricing — simple plans, 0% commission", url: "/pricing" },
};

const QA = [
  { q: "Is there a free trial?", a: "Yes. Every new restaurant gets 14 days with every feature, no card needed. Pick a plan in Settings → Plan whenever you're ready." },
  { q: "Do you take a commission on orders?", a: "Never. You pay one flat monthly fee per outlet. Every rupee your guests pay goes straight to you." },
  { q: "Is GST included?", a: "Prices are shown plus 18% GST." },
  { q: "Can I change plans later?", a: "Yes — move up or down any time in Settings → Plan. Yearly billing gives you 2 months free." },
];

export default function PricingPage() {
  const faq = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: QA.map((x) => ({ "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: x.a } })),
  };
  return (
    <div className="lp">
      <header className="lp-nav sc">
        <div className="lp-wrap lp-navin">
          <Link href="/" className="lp-home" aria-label="Parosa — home"><Brand /></Link>
          <div className="lp-navcta" style={{ marginLeft: "auto" }}>
            <Link href="/login" className="lp-btn line">Login</Link>
            <Link href="/signup" className="lp-btn white">Get Started</Link>
          </div>
        </div>
      </header>

      <PricingSection page />

      <section className="lp-sec" aria-labelledby="pq">
        <div className="lp-wrap">
          <div className="lp-center"><h2 className="lp-h2" id="pq">Pricing questions</h2></div>
          <div className="lp-qs">
            {QA.map((x) => (
              <div key={x.q} className="lp-q open">
                <div className="ans" style={{ gridTemplateRows: "1fr" }}><div><p><b>{x.q}</b><br />{x.a}</p></div></div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="lp-foot">
        <div className="lp-wrap lp-footin">
          <Link href="/" className="lp-home" aria-label="Parosa — home"><Brand /></Link>
          <nav className="lp-flinks" aria-label="Footer">
            <Link href="/">Home</Link>
            <Link href="/signup">Create account</Link>
            <Link href="/login">Login</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/delete">Delete account</Link>
          </nav>
        </div>
      </footer>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faq) }} />
    </div>
  );
}
