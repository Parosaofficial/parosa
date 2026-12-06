import { Landing } from "./Landing";
import type { Metadata } from "next";
import { PLANS } from "@/lib/plans";

export const metadata: Metadata = { alternates: { canonical: "/" } };

// The landing page uses the site's plain Mukta font (loaded in layout.tsx) — no extra fonts.

// Tells Google who Parosa is (name, logo, site) and what it sells — helps the
// search result show the right name, logo and links under it.
const SITE = "https://www.parosa.food";
const structured = [
  {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Parosa",
    url: SITE,
    logo: `${SITE}/icon.png`,
    email: "support.parosa@gmail.com",
    sameAs: [
      "https://www.instagram.com/parosa_official/",
      "https://www.linkedin.com/in/parosa-grow-your-bill-ab7722454",
      "https://x.com/parosa_food",
      "https://www.youtube.com/@Parosa-QRMenuLoyalty",
    ],
  },
  {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Parosa",
    url: SITE,
  },
  {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Parosa",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web, Android",
    url: SITE,
    offers: PLANS.map((p) => ({ "@type": "Offer", name: p.name, price: p.price, priceCurrency: "INR", url: `${SITE}/pricing` })),
  },
];

export default function Page() {
  return (
    <>
      <Landing />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structured) }} />
    </>
  );
}
