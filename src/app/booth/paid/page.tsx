import { after } from "next/server";
import { confirmBoothPaymentById } from "@/lib/booth-paid";

// after() below waits out the grace time when a paid order isn't on the print queue yet
export const maxDuration = 180;

/**
 * Shown on the guest's phone after Stripe Checkout. Landing here also confirms the payment with
 * the print queue (src/lib/booth-paid.ts), in case the booth's own tab closed while they paid.
 */
export default async function BoothPaidPage({
  searchParams,
}: {
  searchParams: Promise<{ canceled?: string; session_id?: string }>;
}) {
  const { canceled, session_id: sessionId } = await searchParams;
  if (!canceled && sessionId?.startsWith("cs_")) after(() => confirmBoothPaymentById(sessionId, "guest's paid page", { watch: true }));
  return (
    <div className="booth fixed inset-0 z-40 flex flex-col items-center justify-center gap-6 px-8 text-center">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/booth/mascot.webp" alt="" className="h-56 object-contain" />
      <h1 className="t-h2 !text-[40px]">
        {canceled ? (
          <>
            No worries, <span className="pop">nothing charged.</span>
          </>
        ) : (
          <>
            You&apos;re all set! <span className="pop">Look up.</span>
          </>
        )}
      </h1>
      <p className="max-w-[28ch] t-lead">
        {canceled
          ? "Scan the code on the booth screen again whenever you're ready."
          : "Your stickers are printing at the booth right now. Your receipt is on its way to your email."}
      </p>
    </div>
  );
}
