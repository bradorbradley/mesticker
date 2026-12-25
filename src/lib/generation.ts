/**
 * Image generation — uses OpenAI image-edit API.
 *
 * Model is configurable via OPENAI_IMAGE_MODEL env var.
 * Falls back through current models if the configured one is unavailable.
 *
 * Two tiers:
 *   - generatePreview: low quality, fast, for the interactive flow
 *   - generatePrint:   high quality, for Printful fulfillment after purchase
 *
 * Background handling: requests transparent background where supported,
 * with a remove.bg safety net if the model output is opaque.
 */

import OpenAI, { toFile } from "openai";
import { removeBackground } from "@/lib/removebg";
import { nanoBanana, onGoogle, usageTotals } from "@/lib/ai";

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY ?? "",
});

// gpt-image-1 was shut down 2026-10-23 ("The model 'gpt-image-1' does not
// exist"); gpt-image-1.5 / 1-mini follow on 2026-12-01. We try the configured
// model first, then fall back through current models so a stale
// OPENAI_IMAGE_MODEL env var can't take generation down.
const MODEL_CANDIDATES = Array.from(
  new Set(
    [
      process.env.OPENAI_IMAGE_MODEL,
      "gpt-image-2.5-flare",
      "gpt-image-2.5-sunburst",
      "gpt-image-2",
    ].filter((m): m is string => !!m)
  )
);

// Remember the first model that worked so later requests skip dead ones.
let workingModel: string | null = null;

export const COST_PREVIEW = 0.011;
export const COST_PRINT = 0.08;

function countUsage(model: string | null, u: { output_tokens?: number; input_tokens_details?: { text_tokens?: number; image_tokens?: number } } | undefined) {
  usageTotals.model = model ?? "";
  usageTotals.calls++;
  usageTotals.textIn += u?.input_tokens_details?.text_tokens ?? 0;
  usageTotals.imageIn += u?.input_tokens_details?.image_tokens ?? 0;
  usageTotals.out += u?.output_tokens ?? 0;
}

async function prepareImageFile(imageBase64: string) {
  const match = imageBase64.match(/^data:(image\/[\w+.-]+);base64,/);
  const mime = match?.[1] ?? "image/png";
  const ext = mime.split("/")[1].replace("jpeg", "jpg").replace(/\W.*/, "");
  const base64Data = imageBase64.replace(/^data:image\/[\w+.-]+;base64,/, "");
  const buffer = Buffer.from(base64Data, "base64");
  return toFile(buffer, `photo.${ext}`, { type: mime });
}

/** one photo, or several (the model sees them all: e.g. the guest plus reference characters) */
async function prepareImages(images: string | string[]) {
  return Array.isArray(images) ? Promise.all(images.map(prepareImageFile)) : prepareImageFile(images);
}

interface EditOpts {
  quality: "low" | "medium" | "high";
}

function isModelUnavailable(err: unknown): boolean {
  const e = err as { param?: string; code?: string; message?: string };
  if (e?.param === "model" || e?.code === "model_not_found") return true;
  return /model .*(does not exist|not found|not available|access)/i.test(
    e?.message ?? ""
  );
}

async function editWithModel(
  model: string,
  imageBase64: string | string[],
  prompt: string,
  opts: EditOpts
) {
  try {
    return await openai.images.edit({
      model,
      image: await prepareImages(imageBase64),
      prompt,
      quality: opts.quality,
      size: "1024x1024",
      background: "transparent",
    });
  } catch (err) {
    if (isModelUnavailable(err)) throw err;
    const msg = err instanceof Error ? err.message : "";
    // Some models don't support transparent backgrounds — retry without it
    // (remove.bg below cleans up the background when configured).
    if (/background|param|unsupported|unknown/i.test(msg)) {
      return await openai.images.edit({
        model,
        image: await prepareImages(imageBase64),
        prompt,
        quality: opts.quality,
        size: "1024x1024",
      });
    }
    throw err;
  }
}

async function editImage(
  imageBase64: string | string[],
  prompt: string,
  opts: EditOpts
): Promise<string> {
  if (onGoogle()) return nanoBanana([imageBase64].flat(), prompt, { transparent: true, careful: opts.quality !== "low" });
  const models = workingModel
    ? [workingModel, ...MODEL_CANDIDATES.filter((m) => m !== workingModel)]
    : MODEL_CANDIDATES;

  let response;
  let lastErr: unknown;
  for (const model of models) {
    try {
      response = await editWithModel(model, imageBase64, prompt, opts);
      workingModel = model;
      break;
    } catch (err) {
      if (!isModelUnavailable(err)) throw err;
      console.warn(`Image model "${model}" unavailable, trying next`);
      lastErr = err;
    }
  }
  if (!response) throw lastErr ?? new Error("No image model available");

  countUsage(workingModel, response.usage);
  const outputBase64 = response.data?.[0]?.b64_json;
  if (!outputBase64) {
    throw new Error("No image generated");
  }

  const dataUrl = `data:image/png;base64,${outputBase64}`;

  if (process.env.REMOVEBG_API_KEY) {
    try {
      return await removeBackground(dataUrl);
    } catch {
      return dataUrl;
    }
  }

  return dataUrl;
}

export async function generatePreview(
  imageBase64: string,
  stylePrompt: string
): Promise<string> {
  return editImage(imageBase64, stylePrompt, { quality: "medium" });
}

/**
 * Cheap variation preview — quality:low.
 * Used for the 9-grid tiles. Cost: ~$0.011 per call vs $0.04 for medium.
 * The webhook regenerates user-selected variations at quality:high before
 * sending to Printful, so print quality is preserved.
 */
export async function generateVariationPreview(
  imageBase64: string,
  stylePrompt: string
): Promise<string> {
  return editImage(imageBase64, stylePrompt, { quality: "low" });
}

/** Several input images (the first is the subject), e.g. the guest with reference characters. */
export async function generateFromImages(images: string[], prompt: string, quality: "low" | "medium" | "high" = "medium"): Promise<string> {
  return editImage(images, prompt, { quality });
}

/** Explicit quality, for callers (the booth) that pick their own speed/quality trade-off. */
export async function generateAtQuality(
  imageBase64: string,
  stylePrompt: string,
  quality: "low" | "medium" | "high"
): Promise<string> {
  return editImage(imageBase64, stylePrompt, { quality });
}

export async function generatePrint(
  imageBase64: string,
  stylePrompt: string
): Promise<string> {
  return editImage(imageBase64, stylePrompt, { quality: "high" });
}

/**
 * A plain illustration from a prompt alone (no photo): sheet title logos and decor art. Drawn on
 * white (the caller cuts the background out). "wide" = 1536x1024 for a title logo.
 */
export async function drawIllustration(prompt: string, wide = false, quality: "low" | "medium" | "high" = "high"): Promise<string> {
  if (onGoogle()) return nanoBanana([], prompt, { transparent: false, aspect: wide ? "3:2" : "1:1", careful: wide });
  const models = workingModel ? [workingModel, ...MODEL_CANDIDATES.filter((m) => m !== workingModel)] : MODEL_CANDIDATES;
  let lastErr: unknown;
  for (const model of models) {
    try {
      const r = await openai.images.generate({ model, prompt, quality, size: wide ? "1536x1024" : "1024x1024" });
      countUsage(model, r.usage);
      const b64 = r.data?.[0]?.b64_json;
      if (!b64) throw new Error("No image returned");
      return `data:image/png;base64,${b64}`;
    } catch (err) {
      lastErr = err;
      if (!isModelUnavailable(err)) throw err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("No image model available");
}
