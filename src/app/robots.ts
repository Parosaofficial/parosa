import type { MetadataRoute } from "next";

/*
 * www.parosa.food/robots.txt — search engines may read the public site; the
 * owner dashboard, staff POS, kitchen screen, server routes and guests' table
 * menus, bills and stamp cards stay out of search results.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/", "/dashboard", "/orders", "/menu-editor", "/tables", "/seat-reserve", "/customers",
        "/loyalty", "/analytics", "/payments", "/staff", "/settings", "/kitchen", "/kitchen-display",
        "/pos", "/pay/", "/login/staff", "/login/reset", "/login/new-password", "/signup/details",
        "/*/menu/", "/*/card/",
      ],
    }],
    sitemap: "https://www.parosa.food/sitemap.xml",
    host: "https://www.parosa.food",
  };
}
