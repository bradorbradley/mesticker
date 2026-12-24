"use client";

import { useEffect, useState } from "react";
import { AddressElement, Elements, ExpressCheckoutElement, LinkAuthenticationElement, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe, type ConfirmPaymentData, type Stripe, type StripeExpressCheckoutElementConfirmEvent } from "@stripe/stripe-js";
import { ChevronDown, CreditCard, LoaderCircle, Lock } from "lucide-react";
import { post } from "@/lib/net";
import { dollars } from "@/lib/studio-price";
import { track, trackRef } from "@/lib/track";

const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
const stripePromise: Promise<Stripe | null> = key ? loadStripe(key) : Promise.resolve(null);

export interface CartLine { sheet?: number; party?: string; qty: number }
/** checkout_opened counts once per visit, not each time the bag is looked at (and again after paying) */
let opened = false;

interface Props {
  k: string;
  /** what they're buying; the server prices it again when they pay */
  cart: CartLine[];
  amount: number;
  sheets: number;
  email: string | null;
  /** the style they're buying (for our numbers) */
  look: string;
  onPaid: () => void;
}

/**
 * The guest page's checkout, in place. The Apple Pay / Link button is there straight away (no
 * server call first): one tap, and the wallet gives the address and email. Card is the fallback.
 * The PaymentIntent is only made once they've said yes (`/api/me/pay`), so changing how many
 * sheets just updates the amount on the button. Apple Pay needs the domain registered in Stripe
 * (Settings → Payment method domains; mesticker.fun is). Mailed free in the US.
 */
export default function SheetCheckout(p: Props) {
  const [card, setCard] = useState(false);
  const [wallets, setWallets] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const shared = { ...p, busy, setBusy, setErr };

  const { look, sheets, amount } = p;
  useEffect(() => {
    if (opened) return;
    opened = true;
    track("checkout_opened", { look, sheets, amount: amount / 100 });
  }, [look, sheets, amount]);

  // a wallet button that's slow to report back must not leave them with nothing to pay with
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 6000);
    return () => clearTimeout(t);
  }, []);
  const showCard = card || wallets === false || (slow && wallets === null);

  // two Elements groups on purpose: an empty card form must never hold up a wallet payment
  return (
    <div>
      {wallets !== false && (
        <div className="relative min-h-[54px]">
          <Group amount={p.amount}><Wallets {...shared} onReady={setWallets} /></Group>
          {wallets === null && <div className="absolute inset-x-0 top-0 h-[54px] animate-pulse rounded-xl bg-hairline" />}
        </div>
      )}
      {wallets && (
        <button type="button" onClick={() => setCard((c) => !c)} className="mt-2 flex h-11 w-full items-center justify-center gap-1.5 text-[15px] font-bold text-ink-soft" aria-expanded={card}>
          <CreditCard size={16} /> Pay with card instead <ChevronDown size={16} className={card ? "rotate-180 transition-transform" : "transition-transform"} />
        </button>
      )}
      {showCard && <Group amount={p.amount}><CardForm {...shared} /></Group>}
      {busy && !showCard && <p className="mt-2 flex items-center justify-center gap-1.5 text-[13px] font-semibold text-ink-soft"><LoaderCircle className="animate-spin" size={14} /> Placing your order…</p>}
      {err && <p role="alert" className="ms-oops mt-2">{err}</p>}
      <p className="mt-2 flex items-center justify-center gap-1.5 text-[13px] text-ink-soft"><Lock size={12} /> Secure checkout by Stripe · free US shipping</p>
    </div>
  );
}

function Group({ amount, children }: { amount: number; children: React.ReactNode }) {
  return (
    <Elements
      stripe={stripePromise}
      options={{
        mode: "payment",
        amount,
        currency: "usd",
        paymentMethodTypes: ["card", "link"], // must match /api/me/pay
        appearance: {
          theme: "stripe",
          // the brand kit's colours (Stripe draws these fields itself, so no CSS variables here)
          variables: { colorPrimary: "#D90F5B", colorText: "#3A0A1E", colorTextSecondary: "#6B2A45", colorTextPlaceholder: "#6B2A45", colorDanger: "#A83200", borderRadius: "14px", fontFamily: "Figtree, system-ui, sans-serif", fontSizeBase: "16px" },
        },
        fonts: [{ cssSrc: "https://fonts.googleapis.com/css2?family=Figtree:wght@400;600;700&display=swap" }],
      }}
    >
      {children}
    </Elements>
  );
}

interface Shared extends Props { busy: boolean; setBusy: (b: boolean) => void; setErr: (e: string | null) => void }

/** They said yes: make the order, then charge it. */
function usePay({ k, cart, amount, look, onPaid, busy, setBusy, setErr }: Shared) {
  const stripe = useStripe();
  const elements = useElements();
  return async (extra: Partial<ConfirmPaymentData>) => {
    if (!stripe || !elements || busy) throw new Error("busy");
    setBusy(true);
    setErr(null);
    try {
      const sub = await elements.submit();
      if (sub.error) throw new Error(sub.error.message ?? "Check your details");
      const r = await post<{ clientSecret?: string; paymentIntentId: string; amount: number }>("/api/me/pay", { k, cart, track: trackRef(look) });
      if (!r.clientSecret) throw new Error("Something changed in your bag. Reload the page and try again.");
      // never charge anything but the price they were shown
      if (r.amount !== amount) throw new Error("The price changed. Reload the page and try again.");
      const { error, paymentIntent } = await stripe.confirmPayment({
        elements,
        clientSecret: r.clientSecret,
        redirect: "if_required",
        confirmParams: { return_url: `${window.location.origin}/me/${k}?paid=${r.paymentIntentId}`, ...extra },
      });
      if (error) throw new Error(error.message ?? "That didn't go through, try again");
      if (paymentIntent?.status === "succeeded" || paymentIntent?.status === "processing") {
        await fetch("/api/me/pay/confirm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ k, pi: r.paymentIntentId }) }).catch(() => {});
        opened = false;
        return onPaid();
      }
      throw new Error("That didn't go through, try again");
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
      throw e;
    }
  };
}

/** Elsewhere Stripe's Apple Pay button only shows a QR code to scan with an iPhone, and takes Link's place. */
const onApple = () => /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);

function Wallets({ onReady, ...p }: Shared & { onReady: (any: boolean) => void }) {
  const pay = usePay(p);
  const onExpress = async (e: StripeExpressCheckoutElementConfirmEvent) => {
    const a = e.shippingAddress?.address;
    await pay({
      ...(e.billingDetails?.email ? { receipt_email: e.billingDetails.email } : {}),
      ...(a ? { shipping: { name: e.shippingAddress?.name || e.billingDetails?.name || "", address: { line1: a.line1 ?? "", line2: a.line2 ?? undefined, city: a.city ?? "", state: a.state ?? "", postal_code: a.postal_code ?? "", country: a.country ?? "US" } } } : {}),
    }).catch(() => e.paymentFailed({ reason: "fail" }));
  };

  return (
    <ExpressCheckoutElement
      onConfirm={onExpress}
      onClick={({ resolve }) =>
        resolve({
          emailRequired: true,
          shippingAddressRequired: true,
          allowedShippingCountries: ["US"],
          shippingRates: [{ id: "free", amount: 0, displayName: "Free US shipping", deliveryEstimate: { minimum: { unit: "business_day", value: 3 }, maximum: { unit: "business_day", value: 7 } } }],
          lineItems: [{ name: `${p.sheets} sticker sheet${p.sheets === 1 ? "" : "s"}`, amount: p.amount }],
        })
      }
      onReady={({ availablePaymentMethods }) => {
        const any = !!availablePaymentMethods && Object.values(availablePaymentMethods).some(Boolean);
        onReady(any);
      }}
      onLoadError={() => onReady(false)}
      options={{ buttonType: { applePay: "buy", googlePay: "buy" }, buttonHeight: 54, layout: { maxColumns: 1, maxRows: 2, overflow: "auto" }, paymentMethodOrder: ["apple_pay", "google_pay", "link"], paymentMethods: { applePay: onApple() ? "always" : "never", googlePay: "auto", link: "auto", amazonPay: "never", paypal: "never" } }}
    />
  );
}

function CardForm(p: Shared) {
  const { amount, busy, email: knownEmail } = p;
  const stripe = useStripe();
  const elements = useElements();
  const pay = usePay(p);
  const [email, setEmail] = useState(knownEmail ?? "");
  const onCard = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const addr = await elements?.getElement(AddressElement)?.getValue();
    const v = addr?.value;
    await pay({
      ...(email.trim() ? { receipt_email: email.trim() } : {}),
      ...(v ? { shipping: { name: v.name, address: { ...v.address, line2: v.address.line2 ?? undefined } } } : {}),
    }).catch(() => {});
  };

  return (
    <form onSubmit={onCard} className="mt-2 space-y-3">
      {/* the email fills in everything else for anyone who has used Link before */}
      <LinkAuthenticationElement options={knownEmail ? { defaultValues: { email: knownEmail } } : undefined} onChange={(e) => setEmail(e.value.email)} />
      <AddressElement options={{ mode: "shipping", allowedCountries: ["US"] }} />
      <PaymentElement options={{ layout: "tabs", wallets: { applePay: "never", googlePay: "never" } }} />
      <button type="submit" disabled={busy || !stripe} className="ms-btn w-full">
        {busy ? <LoaderCircle className="animate-spin" size={20} /> : <Lock size={17} />} Pay {dollars(amount)}
      </button>
    </form>
  );
}
