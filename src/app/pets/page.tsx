import Link from "next/link";
import { ArrowRight, Sparkles, Truck, Star, Heart, Gift, Package, Camera } from "lucide-react";
import HowItWorks from "@/components/how-it-works";
import ImageRevealSlider from "@/components/image-reveal";
import { Wordmark } from "@/components/brand";
import { dollars, perSheet, sheetTotal } from "@/lib/studio-price";

const ONE = dollars(sheetTotal(1));
const TWO = dollars(sheetTotal(2));
const THREE = dollars(sheetTotal(3));
const EACH = dollars(perSheet(4));

export const metadata = {
  title: "Custom Pet Stickers from your photo · MeSticker",
  description:
    "Turn a photo of your dog or cat into a custom cartoon sticker sheet. 12 stickers on a sheet, kiss-cut, ships free in the US.",
  openGraph: {
    title: "Custom Pet Stickers · MeSticker",
    description: "Your pet as a cartoon. 12 stickers on a sheet, ships free in the US.",
    images: ["/og-image.png"],
  },
};

const PHOTO = "/landing/pets/photo.jpg";
const CARTOON = "/landing/pets/cartoon.png";
const SHEET = "/landing/pets/sheet.png";

const FAQS = [
  {
    q: "What if the photo angle is weird?",
    a: "Front-facing or 3/4 angle works best. If the result isn't great, you can try again — tell us what to change, or start again with another photo.",
  },
  {
    q: "How long until they arrive?",
    a: "Usually 3–7 days. Shipping is free, and we mail to US addresses only for now.",
  },
  {
    q: "What's a kiss-cut sticker?",
    a: "Each sticker is cut around its own shape, but the backing stays in one piece. You peel them off one at a time.",
  },
  {
    q: "Will it look like my actual pet?",
    a: "Yes — the AI keeps key features like fur color, ear shape, and markings. It's a stylized cartoon version, not a photo, so expect cute, not realistic.",
  },
  {
    q: "Can I order multiple sheets?",
    a: `Yes. ${ONE} for one sheet, ${TWO} for two, ${THREE} for three, then ${EACH} each after that.`,
  },
  {
    q: "Can I get my refund if I don't like it?",
    a: "Because every sticker is custom-printed, we don't offer buyer's-remorse refunds. We do replace damaged or misprinted sheets for free — see our refund policy.",
  },
];

export default function PetsPage() {
  return (
    <main className="min-h-dvh">
      <div className="mx-auto max-w-md px-6 py-8 flex flex-col gap-10">
        {/* Brand wordmark */}
        <Link
          href="/"
          className="ms-focus self-center"
        >
          <Wordmark />
        </Link>

        {/* HERO */}
        <section className="flex flex-col gap-5 text-center">
          <p className="text-[13px] text-primary font-bold">
            For pet parents
          </p>
          <h1 className="font-display text-[2.5rem] leading-[1.05] font-bold tracking-tight">
            Your pet,{" "}
            <span className="text-pop">forever cute</span>,{" "}
            on every water bottle.
          </h1>
          <p className="text-base text-muted-foreground leading-relaxed">
            Snap a photo. We turn them into a custom sheet of 12 kiss-cut
            cartoon stickers, printed and mailed to you.
          </p>

          {/* Hero reveal */}
          <div className="rounded-3xl overflow-hidden shadow-card border-4 border-white [&_.text-xs]:whitespace-nowrap [&_.text-xs]:text-[13px]">
            <ImageRevealSlider
              beforeSrc={PHOTO}
              afterSrc={CARTOON}
              height={340}
            />
          </div>
          <p className="text-[13px] text-muted-foreground -mt-2">
            Drag the handle ← → to see the magic
          </p>

          <Link
            href="/make?source=pets"
            className="ms-btn w-full"
          >
            <Sparkles size={18} />
            Make my pet&apos;s stickers
            <ArrowRight size={16} />
          </Link>
          <p className="text-[13px] text-muted-foreground flex items-center justify-center gap-3 -mt-2">
            <span className="flex items-center gap-1">
              <Truck size={12} /> Free US shipping
            </span>
            <span>·</span>
            <span>3–7 days</span>
            <span>·</span>
            <span>{ONE} a sheet</span>
          </p>
        </section>

        {/* HOW IT WORKS */}
        <section>
          <HowItWorks
            photoSrc={PHOTO}
            cartoonSrc={CARTOON}
            sheetSrc={SHEET}
            label1="Snap photo"
            label2="Cartoon-ified"
            label3="Ships to you"
          />
        </section>

        {/* WHAT YOU GET */}
        <section className="rounded-3xl border border-border bg-card p-6 flex flex-col gap-4 shadow-card">
          <div className="flex items-center gap-2">
            <Package size={20} className="text-primary" />
            <h2 className="font-display text-xl font-extrabold">What lands in your mailbox</h2>
          </div>
          <ul className="flex flex-col gap-3 text-sm">
            <li className="flex items-start gap-2">
              <Star size={14} className="text-primary mt-0.5 flex-shrink-0" />
              <span>
                <strong>One kiss-cut sticker sheet,</strong> about 4″ × 7″, with 12 stickers of your pet
              </span>
            </li>
            <li className="flex items-start gap-2">
              <Star size={14} className="text-primary mt-0.5 flex-shrink-0" />
              <span>
                <strong>12 different poses</strong> — no two stickers on the sheet are the same
              </span>
            </li>
            <li className="flex items-start gap-2">
              <Star size={14} className="text-primary mt-0.5 flex-shrink-0" />
              <span>
                <strong>Peel-and-stick backing</strong> — easy to peel one at a time, leave the rest on the sheet
              </span>
            </li>
            <li className="flex items-start gap-2">
              <Star size={14} className="text-primary mt-0.5 flex-shrink-0" />
              <span>
                <strong>Free US shipping</strong>, usually 3–7 days
              </span>
            </li>
          </ul>
        </section>

        {/* USE CASES */}
        <section className="flex flex-col gap-4">
          <h2 className="font-display text-xl font-extrabold text-center">Perfect for…</h2>
          <div className="grid grid-cols-2 gap-3">
            {[
              { icon: Camera, title: "Water bottles", body: "Cover your Hydro Flask" },
              { icon: Heart, title: "Laptops", body: "Personality at every coffee shop" },
              { icon: Gift, title: "Gifts for dog people", body: `${ONE} = thoughtful gift` },
              { icon: Package, title: "Goody bags", body: "Birthday parties, meetups" },
            ].map(({ icon: Icon, title, body }, i) => (
              <div
                key={i}
                className="rounded-2xl border border-border bg-card/50 p-4 flex flex-col gap-1.5"
              >
                <Icon size={18} className="text-primary" />
                <p className="text-sm font-bold">{title}</p>
                <p className="text-[13px] text-muted-foreground leading-snug">{body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* PRICING */}
        <section className="rounded-3xl border-2 border-primary/30 bg-primary/5 p-6 flex flex-col gap-3 shadow-card text-center">
          <h2 className="font-display text-xl font-extrabold">Simple pricing</h2>
          <div className="flex items-baseline justify-center gap-2">
            <span className="font-display text-5xl font-extrabold">{ONE}</span>
            <span className="text-sm text-muted-foreground">for one sheet</span>
          </div>
          <p className="text-sm text-muted-foreground">
            <strong className="text-foreground">{TWO}</strong> for two · <strong className="text-foreground">{THREE}</strong> for three · then {EACH} each
          </p>
          <p className="text-[13px] text-muted-foreground">
            Free US shipping
          </p>
        </section>

        {/* FAQ */}
        <section className="flex flex-col gap-3">
          <h2 className="font-display text-xl font-extrabold text-center">Common questions</h2>
          <div className="flex flex-col gap-2">
            {FAQS.map((faq, i) => (
              <details
                key={i}
                className="rounded-2xl border border-border bg-card/50 p-4 group"
              >
                <summary className="cursor-pointer text-sm font-bold flex items-center justify-between gap-2 list-none">
                  {faq.q}
                  <span className="text-primary text-xl leading-none group-open:rotate-45 transition-transform">
                    +
                  </span>
                </summary>
                <p className="text-[13px] text-muted-foreground mt-2 leading-relaxed">{faq.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* TESTIMONIAL */}
        <section className="rounded-3xl border-l-4 border-primary bg-primary/5 p-6 italic text-sm">
          <p>
            &ldquo;I made one of my golden retriever and now I&apos;m making one for every dog I know.
            They&apos;re addictive.&rdquo;
          </p>
          <p className="text-[13px] text-muted-foreground mt-2 not-italic font-semibold">
            — Verified MeSticker customer
          </p>
        </section>

        {/* CLOSING CTA */}
        <section className="text-center flex flex-col gap-3">
          <h2 className="font-display text-2xl font-extrabold leading-tight">
            Your pet on a sticker.
            <br />
            In your hand by next week.
          </h2>
          <Link
            href="/make?source=pets"
            className="ms-btn w-full"
          >
            <Sparkles size={18} />
            Start with a photo
            <ArrowRight size={16} />
          </Link>
          <p className="text-[13px] text-muted-foreground">
            Free to make. You only pay if you want it printed.
          </p>
        </section>
      </div>
    </main>
  );
}
