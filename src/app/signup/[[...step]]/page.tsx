import type { Metadata } from "next";
import SignupFlow from "../SignupFlow";

// /signup (create account) and /signup/details (address + logo) — one form, one URL per step.
export const metadata: Metadata = {
  title: "Sign Up",
  description: "Create your Parosa account in a minute — digital QR menu, table ordering and WhatsApp bills for your restaurant. 14-day free trial, no card needed.",
  alternates: { canonical: "/signup" },
};
export default function Page() { return <SignupFlow />; }
