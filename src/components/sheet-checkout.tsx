"use client";

import { useState } from "react";
import { AddressElement, Elements, ExpressCheckoutElement, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe, type Stripe, type StripeExpressCheckoutElementConfirmEvent } from "@stripe/stripe-js";
import { ChevronDown, LoaderCircle, Lock } from "lucide-react";
import { dollars } from "@/lib/studio-price";
import { cn } from "@/lib/utils";

const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
const stripePromise: Promise<Stripe | null> = key ? loadStripe(key) : Promise.resolve(null);

/**
 * The guest page's checkout, in place: what they're getting up top, then Apple Pay / Google Pay
 * (one tap, address and email from the wallet), else a plain card form laid out in the order a
 * person expects: where to mail it (address autocomplete, their name filled in), then the card.
 * Mailed free in the US.
 */
export default function SheetCheckout(p: { k: string; clientSecret: string; paymentIntentId: string; amount: number; sheets: number; email: string | null; name?: string | null; preview?: string | null; onPaid: () => void }) {
  return (
    <Elements
      stripe={stripePromise}
      options={{
        clientSecret: p.clientSecret,
        appearance: {
          theme: "stripe",
          variables: { colorPrimary: "#C2185B", colorText: "#1E1B2E", borderRadius: "12px", fontFamily: "Nunito, system-ui, sans-serif" },
        },
        fonts: [{ cssSrc: "https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700&display=swap" }],
      }}
    >
      <Inner {...p} />
    </Elements>
  );
}

function Inner({ k, paymentIntentId, amount, sheets, email: knownEmail, name, preview, onPaid }: { k: string; paymentIntentId: string; amount: number; sheets: number; email: string | null; name?: string | null; preview?: string | null; onPaid: () => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [card, setCard] = useState(false);
  const [wallets, setWallets] = useState<boolean | null>(null);
  const [email, setEmail] = useState(knownEmail ?? "");
  const returnUrl = () => `${window.location.origin}/me/${k}?paid=${paymentIntentId}`;

  const done = async () => {
    await fetch("/api/me/pay/confirm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ k, pi: paymentIntentId }) }).catch(() => {});
    onPaid();
  };

  const onExpress = async (e: StripeExpressCheckoutElementConfirmEvent) => {
    if (!stripe || !elements) return;
    setBusy(true);
    setErr(null);
    const a = e.shippingAddress?.address;
    const { error, paymentIntent } = await stripe.confirmPayment({
      elements,
      redirect: "if_required",
      confirmParams: {
        return_url: returnUrl(),
        ...(e.billingDetails?.email ? { receipt_email: e.billingDetails.email } : {}),
        ...(a ? { shipping: { name: e.shippingAddress?.name || e.billingDetails?.name || "", address: { line1: a.line1 ?? "", line2: a.line2 ?? undefined, city: a.city ?? "", state: a.state ?? "", postal_code: a.postal_code ?? "", country: a.country ?? "US" } } } : {}),
      },
    });
    if (error) {
      setErr(error.message ?? "That didn't go through, try again");
      setBusy(false);
    } else if (paymentIntent?.status === "succeeded" || paymentIntent?.status === "processing") await done();
    else setBusy(false);
  };

  const onCard = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!stripe || !elements) return;
    setBusy(true);
    setErr(null);
    const sub = await elements.submit();
    if (sub.error) {
      setErr(sub.error.message ?? "Check your details");
      return setBusy(false);
    }
    const addr = await elements.getElement(AddressElement)?.getValue();
    const v = addr?.value;
    const { error, paymentIntent } = await stripe.confirmPayment({
      elements,
      redirect: "if_required",
      confirmParams: {
        return_url: returnUrl(),
        ...(email.trim() ? { receipt_email: email.trim() } : {}),
        ...(v ? { shipping: { name: v.name, address: { ...v.address, line2: v.address.line2 ?? undefined } } } : {}),
        // the card form doesn't ask for a billing address again: it's the mailing address they just typed
        ...(v ? { payment_method_data: { billing_details: { name: v.name, ...(email.trim() ? { email: email.trim() } : {}), address: { ...v.address, line2: v.address.line2 ?? "" } } } } : {}),
      },
    });
    if (error) {
      setErr(error.message ?? "That didn't go through, try again");
      setBusy(false);
    } else if (paymentIntent?.status === "succeeded" || paymentIntent?.status === "processing") await done();
    else setBusy(false);
  };

  const step = "flex items-center gap-2 text-[15px] font-extrabold text-[#1E1B2E]";
  const num = "flex h-6 w-6 items-center justify-center rounded-full bg-[#1E1B2E] text-[12px] text-white";
  return (
    <div>
      {/* what they're paying for */}
      <div className="mb-3 flex items-center gap-3 rounded-2xl bg-[#FFF7EC] p-2.5">
        {preview && <img src={preview} alt="" className="h-14 w-auto rounded-md bg-white shadow-sm ring-1 ring-black/5" />}
        <div className="min-w-0 flex-1 leading-tight">
          <div className="text-[15px] font-bold">{sheets} sticker sheet{sheets === 1 ? "" : "s"}</div>
          <div className="text-[12px] font-semibold text-[#2E7D4F]">Free shipping · arrives in 3–7 days</div>
        </div>
        <div className="text-[18px] font-extrabold">{dollars(amount)}</div>
      </div>
      <div className="min-h-[52px]">
        <ExpressCheckoutElement
          onConfirm={onExpress}
          onClick={({ resolve }) =>
            resolve({
              emailRequired: true,
              shippingAddressRequired: true,
              allowedShippingCountries: ["US"],
              shippingRates: [{ id: "free", amount: 0, displayName: "Free US shipping", deliveryEstimate: { minimum: { unit: "business_day", value: 3 }, maximum: { unit: "business_day", value: 7 } } }],
              lineItems: [{ name: `${sheets} sticker sheet${sheets === 1 ? "" : "s"}`, amount }],
            })
          }
          onReady={({ availablePaymentMethods }) => {
            const any = !!availablePaymentMethods && Object.values(availablePaymentMethods).some(Boolean);
            setWallets(any);
            if (!any) setCard(true);
          }}
          options={{ buttonType: { applePay: "buy", googlePay: "buy" }, buttonHeight: 52, paymentMethods: { applePay: "auto", googlePay: "auto", link: "auto", amazonPay: "never", paypal: "never" } }}
        />
        {wallets === null && <div className="h-[52px] animate-pulse rounded-xl bg-[#F1ECF5]" />}
      </div>

      {wallets && (
        <button type="button" onClick={() => setCard((c) => !c)} className="mt-3 flex w-full items-center justify-center gap-1.5 text-[14px] font-bold text-[#4A4560]" aria-expanded={card}>
          Or pay with card <ChevronDown size={16} className={card ? "rotate-180 transition-transform" : "transition-transform"} />
        </button>
      )}

      {card && (
        <form onSubmit={onCard} className="mt-3 space-y-3">
          <p className={step}><span className={num}>1</span> Where should we mail your stickers?</p>
          <AddressElement options={{ mode: "shipping", allowedCountries: ["US"], autocomplete: { mode: "automatic" }, ...(name ? { defaultValues: { name } } : {}) }} />
          {!knownEmail && (
            <label className="block text-[13px] font-bold text-[#1E1B2E]">
              Email for your receipt
              <input type="email" required autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@email.com" className="mt-1 h-11 w-full rounded-xl border border-[#E0DAE6] bg-white px-3 text-[16px] outline-none focus:border-[#C2185B]" />
            </label>
          )}
          <p className={cn(step, "pt-1")}><span className={num}>2</span> Pay with card</p>
          <PaymentElement options={{ layout: "tabs", wallets: { applePay: "never", googlePay: "never" }, fields: { billingDetails: { address: "never" } } }} />
          <button type="submit" disabled={busy || !stripe} className="flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[#1E1B2E] text-[17px] font-bold text-white disabled:opacity-60">
            {busy ? <LoaderCircle className="animate-spin" size={20} /> : <Lock size={17} />} Pay {dollars(amount)}
          </button>
        </form>
      )}
      {busy && !card && <p className="mt-2 flex items-center justify-center gap-1.5 text-[13px] font-semibold text-[#6B6580]"><LoaderCircle className="animate-spin" size={14} /> Placing your order…</p>}
      {err && <p className="mt-2 rounded-xl bg-[#FDE8EF] px-3 py-2 text-center text-[13px] font-semibold text-[#A3124B]">{err}</p>}
      <p className="mt-3 flex items-center justify-center gap-1.5 text-[12px] text-[#6B6580]"><Lock size={12} /> Secure checkout by Stripe · free US shipping</p>
    </div>
  );
}
