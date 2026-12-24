import type { Metadata, Viewport } from "next";
import AdminApp from "@/components/admin/admin-app";
import { signIn, signOut } from "@/lib/auth";
import { whoIsIt } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "MeSticker Admin",
  description: "For the owner.",
  robots: { index: false, follow: false },
  manifest: "/admin.webmanifest",
  icons: { apple: "/booth/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "MeSticker", statusBarStyle: "default" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#FFF7EC" };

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
    <main className="ph-no-capture flex min-h-dvh flex-col items-center justify-center bg-[#FFF7EC] px-6 text-center text-[#1E1B2E]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/booth/mascot.webp" alt="" className="h-52 w-auto" />
      <h1 className="mt-6 font-display text-[30px] font-bold leading-tight">{email ? "This isn't the owner's account" : "Hi, boss"}</h1>
      <p className="mt-2 max-w-[300px] text-[16px] leading-snug text-[#4A4560]">{email ? `You're signed in as ${email}.` : "Sign in to see the printer and your orders."}</p>
      <form action={email ? logOut : logIn} className="mt-7 w-full max-w-[300px]">
        <button className="h-14 w-full rounded-full bg-[#C2185B] text-[17px] font-extrabold text-white shadow-[0_8px_24px_rgba(194,24,91,0.28)] transition active:scale-[0.98]">{email ? "Use another account" : "Sign in with Google"}</button>
      </form>
    </main>
  );
}
