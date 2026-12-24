import type { Metadata } from "next";
import { Wordmark } from "@/components/brand";
import { confirmStudioOrder } from "@/lib/studio-notify";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "MeSticker", robots: { index: false, follow: false } };

/** Back from the checkout an Instagram chat opened. */
export default async function DmDone({ searchParams }: { searchParams: Promise<{ s?: string; oops?: string }> }) {
  const { s, oops } = await searchParams;
  const paid = typeof s === "string" && s.startsWith("cs_") ? await confirmStudioOrder(s) : false;
  const [title, text] = paid
    ? ["Your stickers are on the way!", "We'll print your sheet and mail it to you. Your receipt is in your email."]
    : s
      ? ["Thanks! We're checking your payment.", "We'll message you on Instagram as soon as it goes through."]
      : oops
        ? ["That checkout didn't open", "Go back to the chat and tap Buy again, or write to us there and we'll sort it out."]
        : ["No rush", "Nothing was charged. Your sheet is still in the chat when you're ready."];
  return (
    <main className="mx-auto flex min-h-[100svh] max-w-md flex-col items-center justify-center px-6 text-center text-ink">
      <Wordmark />
      <h1 className="mt-6 font-display text-[34px] font-extrabold leading-tight">{title}</h1>
      <p className="mt-3 text-[17px] text-ink-soft">{text}</p>
      <p className="mt-6 text-[16px] font-bold">Close this page to go back to your chat.</p>
    </main>
  );
}
