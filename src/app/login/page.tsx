import type { Metadata } from "next";
import AuthScreen from "./AuthScreen";

export const metadata: Metadata = {
  title: "Login",
  description: "Log in to Parosa to manage your restaurant — menu, orders, bills, tables, kitchen display and loyalty.",
  alternates: { canonical: "/login" },
};
export default function Page() { return <AuthScreen />; }
