import { ImageResponse } from "next/og";

// The picture shown when www.parosa.food is shared on WhatsApp, Facebook, LinkedIn or X.
export const alt = "Parosa — QR menus & billing for Indian restaurants";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: "72px 84px", background: "linear-gradient(160deg, #7A1A20, #3F080C)", color: "#fff", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
          <div style={{ width: 92, height: 92, borderRadius: 999, border: "4px solid #E9C46A", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 46, fontWeight: 800, color: "#F3D9A4" }}>P</div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 54, fontWeight: 800, letterSpacing: 8 }}>PAROSA</div>
            <div style={{ fontSize: 22, letterSpacing: 6, color: "#E9CFD0" }}>SERVE · SAVOUR</div>
          </div>
        </div>
        <div style={{ fontSize: 64, fontWeight: 800, lineHeight: 1.1, marginTop: 56, maxWidth: 980 }}>Bring guests back. Grow every bill.</div>
        <div style={{ fontSize: 30, color: "#F2D7D9", marginTop: 22, maxWidth: 980 }}>Digital QR menu, table ordering, WhatsApp bills, kitchen display and loyalty cards for Indian restaurants.</div>
        <div style={{ display: "flex", gap: 14, marginTop: 40 }}>
          {["0% commission", "14-day free trial", "www.parosa.food"].map((t) => (
            <div key={t} style={{ fontSize: 24, fontWeight: 700, background: "#ffffff1f", border: "1px solid #ffffff40", borderRadius: 999, padding: "10px 22px" }}>{t}</div>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
