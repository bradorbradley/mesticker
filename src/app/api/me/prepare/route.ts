import { NextRequest, NextResponse } from "next/server";
import { ownerAuthorized } from "@/lib/owner-auth";
import { getCreation } from "@/lib/guests";
import { setSheetLabelPrompt, clearSheet, deleteSheet, getStudioSheet, claimDeckSheet, deckOrderPeople, dropSheet, resetDeckSheet, setSheetHero, setSheetPose, sheetById, studioOn, studioPhoto } from "@/lib/studio";
import { DECK, SAFE_POSES, customPosePrompt, customPrompt, deckLook, deckPosePrompt } from "@/lib/studio-themes";
import { drawSticker, fillRefusedPose, finishSheet, studioSource } from "@/lib/studio-draw";
import { countPeople, describeWithoutNames } from "@/lib/vision";
import { meKey } from "@/lib/me-link";

export const maxDuration = 300;

/**
 * Owner only: make a guest's ready-made sheets in full before their link goes out, so the page
 * opens with every sheet finished. POST { orderId, looks?, reset? } → { url, sheets }
 * (reset: redraw those looks from scratch, e.g. after a prompt change)
 */
export async function POST(req: NextRequest) {
  if (!(await ownerAuthorized(req))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!studioOn()) return NextResponse.json({ error: "Not available" }, { status: 503 });
  const { orderId, looks, reset, redraw, remove } = (await req.json().catch(() => ({}))) as { orderId?: string; looks?: string[]; reset?: boolean; redraw?: number[]; remove?: number[] };
  const creation = typeof orderId === "string" ? await getCreation(orderId) : null;
  if (!orderId || !creation) return NextResponse.json({ error: "no such order" }, { status: 404 });
  const photoUrl = (await studioPhoto(orderId).catch(() => null)) ?? creation.photoUrl;
  if (!photoUrl) return NextResponse.json({ error: "no photo" }, { status: 400 });
  const ownerId = creation.guestId ?? `order:${orderId}`;

  // owner fixes to sheets the guest made: delete broken ones, or draw them again from their own photo
  if (remove?.length || redraw?.length) {
    // only this guest's own sheets
    const mine = async (id: number) => {
      const s = await getStudioSheet(Number(id), ownerId, orderId);
      return s && !s.bonus ? s : null;
    };
    for (const id of remove ?? []) if (await mine(id)) await deleteSheet(id);
    const redone = await Promise.all(
      (redraw ?? []).map(async (id) => {
        const s0 = await mine(id);
        if (!s0) return { id, status: "not found" };
        await clearSheet(id);
        const src = (await studioSource(orderId, s0.photoUrl))!;
        const look = deckLook(s0.look);
        const crowd = s0.people > 1 ? ` There are ${s0.people} people in the photo: draw ALL ${s0.people} of them together, each one recognizable.` : "";
        try {
          // a typed idea is reworded without brand or character names up front (the image model refuses those)
          const idea = look ? null : s0.promptIdea ?? (await describeWithoutNames(s0.label ?? "a fun party"));
          if (idea) await setSheetLabelPrompt(id, idea);
          await setSheetHero(id, await drawSticker(src, (look ? look.prompt + (look.hero ?? "") : customPrompt(idea!)) + crowd));
          const tries = await Promise.allSettled(
            s0.ideas.map(async (p0, i) => {
              const p = look ? deckPosePrompt(look, p0, s0.people) : customPosePrompt(idea!, s0.label ? p0.split(s0.label).join(idea!) : p0, s0.people);
              const safe = look ? deckPosePrompt(look, SAFE_POSES[i % SAFE_POSES.length], s0.people) : customPosePrompt(idea!, SAFE_POSES[i % SAFE_POSES.length], s0.people);
              await setSheetPose(id, i, await drawSticker(src, p).catch(() => drawSticker(src, safe)));
            })
          );
          for (const [i, t] of tries.entries()) if (t.status === "rejected") await fillRefusedPose(id, i);
          return { id, sheetUrl: await finishSheet(id) };
        } catch (e) {
          console.error("[me/prepare] redraw", id, e);
          return { id, status: "failed" };
        }
      })
    );
    return NextResponse.json({ removed: remove ?? [], redrawn: redone });
  }
  const todo = DECK.filter((d) => !looks?.length || looks.includes(d.id));
  if (reset) await Promise.all(todo.map((d) => resetDeckSheet(orderId, d.id)));
  const source = (await studioSource(orderId, photoUrl))!;
  const people = (await deckOrderPeople(orderId)) ?? (await countPeople(source).catch(() => 1));

  const results = await Promise.all(
    todo.map(async (look) => {
      try {
        const slot = await claimDeckSheet({ orderId, ownerId, look: look.id, photoUrl, people, ideas: look.poses });
        if (slot === "pending") return { look: look.id, status: "busy" };
        let id: number;
        if (typeof slot === "number") {
          id = slot;
          try {
            const crowd = people > 1 ? ` There are ${people} people in the photo: draw ALL ${people} of them together, each one recognizable.` : "";
            await setSheetHero(id, await drawSticker(source, look.prompt + (look.hero ?? "") + crowd, "print"));
          } catch (e) {
            await dropSheet(id).catch(() => {});
            throw e;
          }
        } else id = slot.id;
        const s = (await sheetById(id))!;
        const tries = await Promise.allSettled(
          s.poses.map(async (done, i) => {
            if (done) return;
            // a pose the image model refuses is swapped for a safe one, so the sheet still fills up
            const url = await drawSticker(source, deckPosePrompt(look, s.ideas[i], people)).catch(() => drawSticker(source, deckPosePrompt(look, SAFE_POSES[i % SAFE_POSES.length], people)));
            await setSheetPose(id, i, url);
          })
        );
        // the few poses still refused: reuse the sheet's other poses there
        for (const [i, t] of tries.entries()) if (t.status === "rejected") await fillRefusedPose(id, i);
        return { look: look.id, sheetUrl: await finishSheet(id) };
      } catch (e) {
        console.error("[me/prepare]", look.id, e);
        return { look: look.id, status: "failed" };
      }
    })
  );
  return NextResponse.json({ url: `https://mesticker.fun/me/${meKey(orderId)}`, sheets: results });
}
