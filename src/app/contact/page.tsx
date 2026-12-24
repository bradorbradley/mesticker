import Link from "next/link";
import { ArrowLeft, Mail } from "lucide-react";
import { LEGAL } from "@/lib/legal";

export const metadata = {
  title: "Contact · MeSticker",
  description: "Get in touch with MeSticker support.",
};

export default function ContactPage() {
  return (
    <main className="min-h-dvh max-w-2xl mx-auto px-6 py-8">
      <Link
        href="/"
        className="ms-pill mb-6"
      >
        <ArrowLeft size={14} /> Back to MeSticker
      </Link>

      <h1 className="font-display text-[34px] font-extrabold leading-tight mb-1">Contact</h1>
      <p className="text-sm text-muted-foreground mb-8">
        We&apos;re a small team and we read everything.
      </p>

      <div className="ms-card p-5 flex items-start gap-4">
        <div className="w-12 h-12 rounded-full bg-sky-brand flex items-center justify-center flex-shrink-0">
          <Mail size={20} className="text-ink" />
        </div>
        <div>
          <p className="font-bold">Email us</p>
          <a
            href={`mailto:${LEGAL.email}`}
            className="text-primary ms-hit break-all font-semibold text-lg hover:underline"
          >
            {LEGAL.email}
          </a>
          <p className="text-[14px] text-muted-foreground mt-2">
            Event bookings, order issues, replacements, partnerships, press, or feedback. We respond within
            2 business days.
          </p>
        </div>
      </div>

      <div className="mt-6 text-[14px] text-muted-foreground space-y-1">
        <p>For order issues, please include your order number and a photo of the issue.</p>
        <p>For account or data deletion requests, see our <Link href="/privacy" className="text-primary font-semibold">privacy policy</Link>.</p>
      </div>
    </main>
  );
}
