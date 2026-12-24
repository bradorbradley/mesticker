"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import SmartImage from "@/components/smart-image";
import { post } from "@/lib/net";
import { dollars } from "@/lib/studio-price";
import { cn } from "@/lib/utils";

export interface MyOrder {
  id: string; status: "paid" | "printing" | "shipped"; sheets: number; amount: number | null;
  lines: { label: string; preview: string | null; qty: number }[];
  orderedAt: string; printedAt: string | null; shippedAt: string | null;
}

const day = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");
const NOW = { paid: "Next up in our print line", printing: "Being printed", shipped: "In the mail, usually 3–7 days" } as const;

/** Everything they've ordered, newest first, and how far along each one is. */
export default function MyOrders({ k, fresh }: { k: string; /** just ordered: say so if it hasn't arrived here yet */ fresh?: boolean }) {
  const [orders, setOrders] = useState<MyOrder[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [n, setN] = useState(0);
  useEffect(() => {
    let on = true;
    setFailed(false);
    post<{ orders: MyOrder[] }>("/api/me/orders", { k }, { tries: 2 }).then((r) => on && setOrders(r.orders)).catch(() => on && setFailed(true));
    return () => { on = false; };
  }, [k, n]);
  if (!orders) return failed ? <button onClick={() => setN((x) => x + 1)} className="ms-btn2 sm mt-3 w-full">Couldn&apos;t load your orders. Try again</button> : <div className="ms-card mt-3 h-[132px] animate-pulse" aria-label="Loading your orders" />;
  if (!orders.length) return <p className="mt-1 text-[15px] text-ink-soft">{fresh ? "Your order is on its way here. Check back in a minute." : "Nothing yet. When you order, you can follow it here."}</p>;
  return (
    <ul className="mt-3 space-y-3">
      {orders.map((o) => {
        const at = o.status === "shipped" ? 2 : o.status === "printing" ? 1 : 0;
        const steps = [["Ordered", o.orderedAt], ["Printing", o.printedAt], ["Mailed", o.shippedAt]] as const;
        return (
          <li key={o.id} className="ms-card p-4">
            <div className="flex items-center gap-3">
              <div className="flex shrink-0">
                {o.lines.slice(0, 3).map((l, i) => l.preview && <SmartImage key={i} src={l.preview} w={320} lazy className={cn("aspect-[1170/2010] w-[46px] rounded-md bg-white shadow-sm ring-1 ring-hairline", i > 0 && "-ml-6")} />)}
              </div>
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 font-display text-[17px] font-extrabold leading-tight">{o.lines.map((l) => `${l.label}${l.qty > 1 ? ` ×${l.qty}` : ""}`).join(", ") || "Sticker sheets"}</p>
                <p className="mt-0.5 text-[14px] text-ink-soft">{o.sheets} {o.sheets === 1 ? "sheet" : "sheets"}{o.amount ? ` · ${dollars(o.amount)}` : o.amount === 0 ? " · a gift" : ""}</p>
              </div>
            </div>
            <ol className="mt-4 flex" aria-label={`Status: ${steps[at][0]}`}>
              {steps.map(([name, when], i) => (
                <li key={name} className="relative flex-1 text-center">
                  {i > 0 && <span className={cn("absolute right-1/2 top-[11px] h-[3px] w-full", i <= at ? "bg-pop" : "bg-hairline")} />}
                  <span className={cn("relative z-10 mx-auto flex h-[25px] w-[25px] items-center justify-center rounded-full border-2", i <= at ? "border-pop bg-pop text-white" : "border-hairline bg-white")}>{i <= at && <Check size={14} strokeWidth={3.5} />}</span>
                  <span className={cn("mt-1 block text-[13px] font-bold", i > at && "text-ink-soft")}>{name}</span>
                  <span className="block text-[12px] text-ink-soft">{i <= at ? day(when) : ""}</span>
                </li>
              ))}
            </ol>
            <p className="mt-2 text-center text-[14px] font-semibold">{NOW[o.status]}</p>
          </li>
        );
      })}
    </ul>
  );
}
