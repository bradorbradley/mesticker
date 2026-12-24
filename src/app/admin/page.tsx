import type { Metadata, Viewport } from "next";
import "./admin.css";
import AdminApp from "@/components/admin/admin-app";
import { signIn, signOut } from "@/lib/auth";
import { whoIsIt } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "MeSticker Admin",
  description: "For the owner.",
  robots: { index: false, follow: false },
  manifest: "/admin.webmanifest",
  icons: { apple: "/admin/icon-180.png" },
  appleWebApp: { capable: true, title: "MeSticker", statusBarStyle: "default" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#FFF1F6" };

async function logIn() {
  "use server";
  await signIn("google", { redirectTo: "/admin" });
}
async function logOut() {
  "use server";
  await signOut({ redirectTo: "/admin" });
}

/** The owner's admin: is everything OK, and what needs me? (docs: CLAUDE.md, "Owner admin") */
export default async function AdminPage() {
  const { email, owner } = await whoIsIt();
  if (owner && email) return <AdminApp email={email} logOut={logOut} />;
  return (
    <main className="ms-admin ph-no-capture flex min-h-dvh flex-col items-center justify-center px-6 text-center">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/admin/logo.webp" alt="MeSticker" className="h-auto w-[230px]" />
      <h1 className="mt-6 font-display text-[30px] font-extrabold leading-tight">{email ? "This isn't the owner's account" : "Hi, boss"}</h1>
      <p className="mt-2 max-w-[300px] text-[16px] leading-snug text-[color:var(--ink-soft)]">{email ? `You're signed in as ${email}.` : "Sign in to see the printer and your orders."}</p>
      <form action={email ? logOut : logIn} className="mt-7 w-full max-w-[300px]">
        <button className="ms-btn relative w-full transition-transform duration-100">{email ? "Use another account" : "Sign in with Google"}</button>
      </form>
    </main>
  );
}
