import type { MetadataRoute } from "next";

/*
 * www.parosa.food/sitemap.xml — the public pages Google should list.
 * Owner dashboards, the POS, the kitchen screen and guests' menus/bills are
 * private and left out (and blocked in robots.ts).
 */
const SITE = "https://www.parosa.food";

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return [
    { url: `${SITE}/`, lastModified: now, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE}/pricing`, lastModified: now, changeFrequency: "monthly", priority: 0.9 },
    { url: `${SITE}/signup`, lastModified: now, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE}/login`, lastModified: now, changeFrequency: "yearly", priority: 0.6 },
    { url: `${SITE}/privacy`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE}/terms`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE}/delete`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
  ];
}
