import { NextRequest, NextResponse } from "next/server";
import {
  getStripe,
  createPaymentIntent,
  updatePaymentIntentMetadata,
  updatePaymentIntentAmount,
} from "@/lib/stripe";
import { uploadImage, uploadJson } from "@/lib/storage";
import { auth } from "@/lib/auth";
import { getSessionIdFromCookie } from "@/lib/session";
import type { ShippingAddress } from "@/types";
import { getTier, getShipping } from "@/lib/pricing";
import { sheetTotal } from "@/lib/studio-price";

// Bumped from default 10s — image uploads + Stripe PI creation can occasionally
// brush up against the limit on cold starts.
export const maxDuration = 60;

interface CartItemInput {
  generatedImage: string;             // low-res composed sheet (preview / fallback)
  stylePreset: string;
  sheetVariant: "pack" | "stack" | "original";
  tierId: string;
  sourceCartoon?: string;             // base64 of the original cartoon (for HQ regen)
  prompts?: string[];                 // variation prompts; empty = no regen
}

/**
 * Cart payload schema we drop into Vercel Blob, referenced by cartUrl in the
 * Stripe PaymentIntent metadata. Lets us carry richer per-item data than
 * the 500-char-per-value Stripe metadata limit allows.
 */
interface CartBlobItem {
  composedImageUrl: string;           // low-res sheet (Printful fallback)
  sourceCartoonUrl?: string;          // for HQ regen
  prompts: string[];
  quantity: number;
  tierId: string;
  sheetVariant: "pack" | "stack" | "original";
}

/**
 * Helper: returns the input as-is if it's already an http(s) URL, or
 * uploads it as a base64 image and returns the resulting URL.
 */
async function urlOrUpload(input: string | undefined): Promise<string | undefined> {
  if (!input) return undefined;
  if (/^https?:\/\//i.test(input)) return input;
  return uploadImage(input);
}

async function buildCartBlob(items: CartItemInput[]): Promise<{
  cartUrl: string;
  totalQty: number;
  itemCount: number;
}> {
  // We deliberately do NOT upload `generatedImage` (the composed sheet) here.
  // The composed sheet is up to ~22MB base64 — uploading it on every cart
  // change made checkout setup take 10-30 seconds.
  //
  // Instead the webhook recomposes the sheet server-side from sourceCartoonUrl
  // (which is small — 1024x1024 cartoon, optionally already a Blob URL).
  const blobItems: CartBlobItem[] = await Promise.all(
    items.map(async (item) => {
      const sourceCartoonUrl = await urlOrUpload(item.sourceCartoon);
      const tier = getTier(item.tierId);
      return {
        composedImageUrl: "", // intentionally empty — webhook recomposes
        sourceCartoonUrl,
        prompts: item.prompts || [],
        quantity: tier.qty,
        tierId: item.tierId,
        sheetVariant: item.sheetVariant,
      };
    })
  );

  const cartUrl = await uploadJson({ items: blobItems });
  const totalQty = blobItems.reduce((s, i) => s + i.quantity, 0);
  return { cartUrl, totalQty, itemCount: blobItems.length };
}

/**
 * The old 6-sticker checkout is closed: at today's prices it costs more than it earns, and no page links to it.
 * Payments already made are still fulfilled (/api/order/confirm). OLD_CHECKOUT=on opens it again.
 */
const closed = () =>
  process.env.OLD_CHECKOUT === "on" ? null : NextResponse.json({ error: "This checkout has moved. Start at mesticker.fun/make" }, { status: 410 });

export async function POST(request: NextRequest) {
  const gone = closed();
  if (gone) return gone;
  try {
    const session = await auth();
    const sessionId = getSessionIdFromCookie(request.headers.get("cookie"));

    const {
      email,
      items,
      address,
    }: {
      email?: string;
      items: CartItemInput[];
      address?: ShippingAddress;
    } = await request.json();

    if (!items?.length) {
      return NextResponse.json(
        { error: "At least one item is required" },
        { status: 400 }
      );
    }

    const { cartUrl, totalQty, itemCount } = await buildCartBlob(items);

    // the price always comes from the number of sheets, never from the browser
    const subtotalCents = sheetTotal(totalQty);
    const shippingCents = getShipping();
    const total = subtotalCents + shippingCents;

    const metadata: Record<string, string> = {
      cartUrl,
      totalQty: String(totalQty),
      itemCount: String(itemCount),
      ...(session?.user?.id ? { userId: session.user.id } : {}),
      ...(sessionId ? { sessionId } : {}),
    };

    if (email) metadata.email = email;
    if (address) {
      metadata.addressName = address.name;
      metadata.address1 = address.address1;
      metadata.address2 = address.address2 || "";
      metadata.city = address.city;
      metadata.stateCode = address.stateCode;
      metadata.countryCode = address.countryCode;
      metadata.zip = address.zip;
    }

    const paymentIntent = await createPaymentIntent(total, metadata);

    return NextResponse.json({
      clientSecret: paymentIntent.client_secret,
      paymentIntentId: paymentIntent.id,
      amount: total,
      subtotalCents,
      shippingCents,
    });
  } catch (error) {
    console.error("Order error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Order creation failed" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  const gone = closed();
  if (gone) return gone;
  try {
    const {
      paymentIntentId,
      email,
      address,
      items,
    }: {
      paymentIntentId: string;
      email?: string;
      address?: ShippingAddress;
      items?: CartItemInput[];
    } = await request.json();

    if (!paymentIntentId) {
      return NextResponse.json(
        { error: "paymentIntentId is required" },
        { status: 400 }
      );
    }

    // Only this checkout's own payments: one from another checkout (guest page, booth)
    // has its own price and must not be changed from here.
    const existing = await getStripe().paymentIntents.retrieve(paymentIntentId);
    if (!existing.metadata?.cartUrl || existing.metadata.source) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    const metadata: Record<string, string> = {};
    let amount: number | undefined; // no items sent: the price stays as it is
    if (email) metadata.email = email;
    if (address) {
      metadata.addressName = address.name;
      metadata.address1 = address.address1;
      metadata.address2 = address.address2 || "";
      metadata.city = address.city;
      metadata.stateCode = address.stateCode;
      metadata.countryCode = address.countryCode;
      metadata.zip = address.zip;
    }

    if (items && items.length > 0) {
      const { cartUrl, totalQty, itemCount } = await buildCartBlob(items);
      metadata.cartUrl = cartUrl;
      metadata.totalQty = String(totalQty);
      metadata.itemCount = String(itemCount);
      amount = sheetTotal(totalQty) + getShipping();
    }

    if (amount !== undefined) {
      await updatePaymentIntentAmount(
        paymentIntentId,
        amount,
        Object.keys(metadata).length ? metadata : undefined
      );
    } else if (Object.keys(metadata).length) {
      await updatePaymentIntentMetadata(paymentIntentId, metadata);
    }

    return NextResponse.json({ updated: true, amount });
  } catch (error) {
    console.error("Order PATCH error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Update failed" },
      { status: 500 }
    );
  }
}
