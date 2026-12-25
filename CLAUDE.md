# MeSticker

A mobile-optimized web app to turn photos into cartoon-style kiss-cut stickers.

## Quick Start

```bash
cp .env.example .env.local   # Fill in API keys
npm install
npm run dev                   # http://localhost:3000
```

## Architecture

- **Framework**: Next.js 15 (App Router), TypeScript, Tailwind CSS
- **UI**: shadcn/ui components, Lucide icons, Framer Motion animations
- **Image Pipeline**: OpenAI gpt-image-1 (style transfer + transparent background) → Vercel Blob (storage)
- **Payments**: Stripe (Payment Intents + Payment Element)
- **Fulfillment**: Printful API (kiss-cut stickers, direct catalog ordering)

## Project Structure

```
src/
  app/
    page.tsx              # Main single-page app with step management
    layout.tsx            # Root layout with metadata
    globals.css           # Tailwind + custom styles
    api/
      generate/route.ts   # Image generation pipeline
      order/route.ts      # Create order + Stripe payment intent
      order/confirm/route.ts  # Stripe webhook → Printful order
      images/[id]/route.ts    # Dev fallback image serving
  components/
    ui/                   # shadcn/ui components
    camera-capture.tsx    # Camera viewfinder + shutter + gallery upload
    style-carousel.tsx    # Swipeable style preset cards
    image-reveal.tsx      # Before/after reveal slider (ported from v1)
    loading-state.tsx     # Generation loading animation
    order-form.tsx        # Quantity + shipping address form
    payment-form.tsx      # Stripe Payment Element
    order-confirmation.tsx # Success screen
    progress-steps.tsx    # 3-step progress indicator
    gallery.tsx           # Past creations gallery
  lib/
    utils.ts              # cn() utility
    presets.ts            # Style preset definitions + prompts
    openai.ts             # OpenAI image generation client
    printful.ts           # Printful API client
    stripe.ts             # Stripe server-side helpers
    storage.ts            # Image upload/storage
  hooks/
    use-creations.ts      # localStorage gallery hook
  types/
    index.ts              # Shared TypeScript types
```

## Commands

```bash
npm run dev          # Start dev server
npm run build        # Production build
npm run typecheck    # TypeScript type checking
npm run lint         # ESLint
```

## Key Patterns

- All API keys are read from environment variables (see .env.example)
- Image data flows as base64 strings between pipeline steps to avoid format conversion headaches
- The only time we need a URL (not base64) is for Printful, which needs a public image URL for printing
- shadcn components: install with `npx shadcn@latest add <component-name>`
- Use the `cn()` utility from `@/lib/utils` for conditional class names
- Mobile-first: design for 375px width, max-w-md container
- The app is a single page — state machine with 3 steps: capture → style → order

## Codebase Patterns

(This section gets updated as the codebase evolves)

### Party sheet (the default studio sheet template) — `src/lib/party-sheet.ts`, themes in `src/lib/party-themes.ts`
- 1170x2010 px (3.9x6.7" at 300 dpi). Rounded trim frame in the theme's colours with a dotted band; the frame is a full-sheet PNG passed as `frame` to the print queue.
- Title logo top centre = the person's/people's NAME(S) by default (prefilled from the project name, editable); an empty title means no title. Two small themed decor stickers in the top corners.
- 12 big stickers, 3 per row, 4 rows (cells 353x372 at x 55/408/761, y from 300, 6px gap); fewer picks repeat.
- Every piece gets the white die-cut outline with a thin grey cut line (`borderSticker`).
- A small on-theme "@mesticker.fun" pill tag at the bottom (Fredoka Bold, baked as a mask in `party-sheet-tag.ts`, so no font is needed on the server).
- Print-queue items are in inches (px/300); the tag item has `brand: true`.
- Title + decor art: Gemini image on a white background, cut out with the white flood fill, kept on the project (`ds_projects.art`) so re-making doesn't redraw it.
- Only ONE person per sticker unless the photo has several people; everyone in the photo appears in every sticker. Several studio photos of the same person: the project's "One person" switch (`opts.samePerson`) makes the extra photos likeness references only.
- Studio default drawing style: "Chibi cartoon" (`DEFAULT_STUDIO_STYLE`), which never forces an outfit.

### Guest page core loop (/make → /me/<key>) — `src/components/sticker-home.tsx`
- Door B: mesticker.fun "Try it" → `/make` (selfie or upload, no style choice) → `/api/make` makes a "web" creation → `/me/<key>` starts straight on the countdown and draws the first sheet in the default "MeSticker" look. Door A: booth/invite links open `/me/<key>` on the sheet they already have.
- One flow: Waiting (party-style countdown: photo in a spinning rainbow ring, sticker shapes orbiting, confetti; an optional First name + Email form; never blocks the reveal or the sheet). Name + email are REQUIRED to check out (and to make more sheets): Buy shows them inline if missing, then re-titles the sheet with the name before paying. Untitled guest sheets keep the decor in the corners (`decorInCorners`). No Instagram before purchase → reveal (`ImageRevealSlider` with `sweep`: photo wipes to cartoon) with the sheet filling in right below (party-template look, 12 stickers pop in), auto-scroll to it → order card (− n + stepper, live price) → in-place checkout (`sheet-checkout.tsx`: Stripe Express Checkout = Apple/Google Pay first, card + AddressElement fallback) → Thanks view (sticker video, order status, then a plain Follow button). Styles row sits BELOW the order card.
- Logged-in layout: top bar = mesticker logo (→ /) + Profile. Bottom pill tabs, left to right: **Library** (a grid whose first tile is always **+ Create new**; tapping a card opens that sheet INSIDE Library, view "sheet": "‹ Library" back, ‹ "3 of 12" › arrows, name + pencil, slider, sheet sized to fit the screen whole (`SHEET_FIT`, tap to zoom) with its versions carousel, Buy now / Add to bag, "What should change?") · **Create** (only for making a new one: camera + style row, countdown → reveal → the sheet filling in; never shows an existing sheet) · **Shop** (the bag: every sheet with − n + and remove, total by `sheetTotal`, "add 1 more" nudge, Pay = Apple/Google Pay or card; bag count badge). 
- Swipes on a sheet (`SwipeArea`): the name/cartoon area = next/previous sheet in Library order; the sheet itself = its versions; the before/after handle keeps its drag. A finished new sheet settles into Library without moving (same `screen` key; only the tab changes). History: a sheet always sits on a Library entry (`openSheet`, `settleInLibrary`; state `{v, g}`, g = `s<groupId>` / `p<orderId>`), so back = sheet → Library (same scroll spot) → the tab before. Links without `?tab=` (booth, share claim, QR) open on the sheet view; `?tab=create|library|shop` open that tab.
- Every new sheet fits its photo (`src/lib/scene-theme.ts`; MeSticker, Chibi and Simpsons): while the main sticker draws, a vision call reads the PLACE, clothes, objects and activity (never anyone's ethnicity, looks or age) and returns a theme (trim, tag, lettering, 2 corner stickers) plus 11 poses; 12 s timeout, then the style's own trim and poses. The theme is stored as JSON in `studio_sheets.theme`; `partyTheme()` takes an id or that JSON (its id is a content hash, so art caches never mix with ours) and `sceneTheme()` fixes colours for contrast. Versions keep it; "make it X themed" / "make the border blue" in the change box makes a new one. Owner preview, draws nothing: studio action `concept {photoUrl}`.
- Styles: `src/lib/sticker-styles.ts`. Offered (`OFFERED_STYLES`, in this order): MeSticker (default), Chibi, Simpsons, Groovy (id "retro"), then the **Design with me** tile last. Comic Hero is `retired` (kept only for sheets already made in it). Preview tiles `public/styles/preview-*.webp` (an invented person).
- Buying: a sheet has **Buy now · $10** + **Add to bag** twice (`BuyRow`: under the cartoon, and under the sheet); Library cards have a one-tap bag button. Buy now opens a panel with − n + and the checkout for just that sheet; the bag (localStorage per page) pays inside Shop, with their other sheets as one-tap adds below. `sheet-checkout.tsx` uses Stripe's deferred flow (`mode: "payment"`, types card + link, matching `/api/me/pay`): the Apple Pay / Link button shows at once, the PaymentIntent is made only when they confirm, email + address come from the wallet (no name/email form before paying, except a name for a sheet with none on it); card is behind "Pay with card instead". Wallets and card are separate `Elements` groups on purpose. Apple Pay needs the domain registered in Stripe (payment method domains: mesticker.fun). A gift page with a free sheet still goes through Stripe Checkout (`giftPays`). Each queue item remembers its own trim (`frame` on the item); the mail queue's Print sends one printer job per trim.
- Logged in on a device = `ms_me` httpOnly cookie (their /me key, set by `/api/me/remember` when the page opens; Profile → Log out clears it). `/make` with the cookie redirects to `/me/<key>?tab=create`; without it, the camera. `?new=1` forces the camera.
- "Take a selfie" buttons use `SelfieInput` (`src/components/selfie-input.tsx`): a phone opens its own camera; a laptop ignores `capture`, so it opens the webcam on the page. Don't write a bare `capture="user"` input.
- New visitors: drawing starts right after the snap, but the reveal waits until name + email are saved (`locked` in sticker-home; returning people with an account see it straight away).
- Library cards have a ⋯ menu: Rename (all versions / a party sheet's page label) and Delete (soft: `studio_sheets.hidden` for the sheet and its versions, `guest_creations.page_hidden` for a party sheet) via `/api/me/sheet-edit`.
- Versions: "Not quite right? Tell us what to change" under a sheet → `/api/me/make {versionOf, feedback}` (same photo, look and title; the note is folded into the hero and every pose prompt under our recipe; counts as a sheet). Versions share `studio_sheets.group_id`; exactly one is `active` (used by Library, Checkout and the bag). A sheet with several versions shows a swipe carousel (snap per page, dots, In use / Use this one, × to delete a version, never the last).
- Party-template layout: stickers are trimmed to their cut line and laid out row by row (width by shape, spread evenly, ≥36 px ≈ 3 mm between cut lines), then each grows into free space while its real shape stays 36 px from the others (`growBoxes`). Owner `relayoutSheet {sheetId}` re-lays an existing guest sheet with the current layout (no art redrawn).
- Log in with Google (the main login): `GoogleButton` → `/api/me/google[?k]` (NextAuth Google; `signIn` callback requires `email_verified`). From a page (`?k`, e.g. the new-visitor gate or Profile) it saves the Google name + email on that page and returns to it; otherwise it opens their newest page for that email (any event) on Create, or sends a new visitor to `/make?new=1` signed in (`/api/make` saves the Google name + email on their first page). Sets `ms_me`; Log out (`DELETE /api/me/remember`) clears it and the Auth.js session cookie. Profile shows "Signed in with Google (email)".
- Log in by email: `/mine` → `/api/me/email-login` emails a link to their newest page (Resend; same answer whether or not the email is known). A page merges party sheets from every guest record with the same email (`guestIdsForEmail`); the cart accepts them.
- "Design your own" tile and "Change something" (on any sheet) open **Design with me** (`src/components/design-chat.tsx`, `/api/me/design`, agent in `src/lib/design-agent.ts`, chats in `design_chats` via `src/lib/design-chat.ts`): a voice-first chat (tap-to-talk, "Type instead", quick-reply chips, paperclip to add another person/pet photo) with an art-director agent (OpenAI chat + tools: plan_sheet, draw_preview, draw_sheet, redraw_sticker, set_title, set_main_photo, reply). It plans 12 stickers, shows the main sticker, makes the sheet (saved as a style + a normal party-template sheet the page fills via `/api/me/sheet/pose` + `/api/me/finish`), then edits in place. Turns stream as NDJSON. Guardrails: our caricature recipe in the system prompt, a trademark-name check (rewrite as an original look-alike), moderation, budgets (20 turns/chat, 8 previews, 15 sticker redraws, 60 turns/day; sheets count toward the 5 free). Extra people/pets: `studio_sheets.refs` (photos + who is in each sticker), drawn with `drawWithRefs`.
- Speed (booth parity): `/api/me/make` counts people and describes the PHOTO's outfit in parallel (~2 s; only for styles that keep their own clothes: default, chibi, yellow), then starts the main sticker (medium) AND all 11 poses (`drawPose` in `src/lib/sheet-poses.ts`, the booth's fast "extra" tier) at once; poses keep drawing after the response (`after()`), marked by `studio_sheets.prefetch_at` / `prefetch_failed`, and `/api/me/sheet/pose` waits for an in-flight one instead of drawing it twice. Saving a name (`/api/me/contact`) letters the title right away (`warmName`), so laying out the sheet never waits on the title art. Title/decor art: `studio_art` rows double as a lock (`claimArt`: url "" = being drawn), so a layout waits for an in-flight drawing instead of drawing it again; OpenAI art is "medium" quality (`ART_QUALITY` overrides). Layout speed: stickers are shrunk to print size before the die-cut outline and `growBoxes` samples shapes in JS (a layout went from ~34 s to ~9 s on Vercel; `[party-studio] finish` logs each step).
- A sheet = hero (`/api/me/make`) + 11 poses (`/api/me/sheet/pose`) laid out on the party template by `/api/me/finish` (`src/lib/party-studio.ts`; title/decor/trim art cached in `studio_art`). Title = their first name. The hero's full outfit is described once (`vision.describeOutfit`, `studio_sheets.outfit`) and every pose prompt gets an OUTFIT LOCK so clothes match across the sheet.
- Account = email for now (`NEXT_PUBLIC_PHONE_ACCOUNTS=1` switches the form to phone once Twilio is set up; `src/lib/sms.ts`, `/mine` login by texted code). First sheet needs no account, more need one; 5 free sheets, +5 per paid order.
- Payment: `/api/me/pay` builds the bag (`src/lib/studio-cart.ts`, shared with the Stripe Checkout route `/api/me/order`, still used for a gift's free sheet) and creates a PaymentIntent (metadata source "booth", kind "studio") recorded in `studio_orders` by its pi_ id; `/api/me/pay/confirm` and the webhook (`/api/order/confirm`) call `confirmStudioOrder` (handles cs_ and pi_) → paid in the owner's mail queue + alert.
- Prices: $10 / $18 for 2 / $27 for 3, then $9 each (`studio-price.ts`); the booth charges the same for 1–3 (`booth-config.ts`). The old 6-sticker checkout (`/api/order`) is closed unless `OLD_CHECKOUT=on`. Every price on a page comes from its helpers, never typed in; the old checkout (`/api/order`) prices on the server from the number of sheets (`node --experimental-strip-types --test tests/order-price.test.mjs`).
- Changing a sheet happens on the page: under the sheet a box ("What should change? …", mic = voice to text via /api/me/talk, ↑ = send) → `/api/me/edit {k, sheet, text}`: the request is read against the sheet's 12 stickers (`vision.planSheetEdit`; a studio sheet's per-position ideas are captioned once with `stickerCaptions` and stored in `ideas`) → a new DRAFT version (`cloneAsVersion(…, {activate:false})`): changed stickers cleared (the main one redrawn there), the name changed, or a whole restyle → the page fills it in as a drafting card at the end of the versions carousel (`fillDraft`), then it's a normal version (Use this one / ×). Unfinished drafts resume on reload. Studio-sheet versions keep the studio's own trim (`composePartySheet({frame})` when `projectId` + `extras.frame`).
- Studio sheets on a guest page can be changed too: "Change something on it" on a look-"gift" sheet opens Design with me seeded with the project's drawing ideas and real photo; the first change copies it as a version (`prepareGiftCopy`: the project's trim theme, title and decor on the party template, reusing the project's title/decor art via the `studio_art` keys, look "chibi", the studio photo as likeness, `project_id` kept so the name on top is never re-lettered with the guest's name).
- The sheet view shows the sheet's name above the slider with a pencil (rename) and a "Printed (×n)" badge; Library cards show it too. Printed = mail orders printing/shipped whose line preview is that sheet picture (`printedByPreview`), plus `ds_projects.printed` for a studio gift sheet, or the booth queue order done for a party sheet.
- Changes asked for in the Instagram chat go through the same `/api/me/edit` as the page (`changeSheet` in `src/lib/ig/bot.ts`): one message can hold several (name, theme, clothes, drawing style, single stickers). A name-only change draws no stickers and doesn't count toward the daily limit. Check how a request is read without drawing: studio action `planEdit {sheetId, text}`.
- Generation limits are ON (5 free sheets, `STUDIO_SHEET_LIMIT`, +5 per paid order; only sheets made since `LIMITS_SINCE` count) unless `GEN_LIMITS=off` (`LIMITS_ON` in `studio.ts`): `sheetsLeft` then reports 999 left and the Design with me budgets are 999/9999; the page hides any count ≥ 900 (no "N free sheets left" copy). The name + email account gate, moderation and the trademark rewrite always apply.
- Owner → guest: studio action `giveToGuest {projectId, to}` (`invites.giveToGuest`) puts a finished design-studio sheet on someone's existing page (look "gift", `studio_sheets.project_id`, idempotent; its trim in `frame`, no theme so it's never re-lettered; doesn't use up their free sheets; prints its exact layout). Booth links land on the party sheet (`landParty`); style tiles never show a demo face (their own drawing in that style, else a colour + icon tile).

- Send to the person on it: the sheet view (Send next to the sheet name) and Library ⋯ → "Send to {name}" (name guessed from the label before " - ") → `/api/me/share` makes a claim link `mesticker.fun/s/<code>` (same sheet + name → same link; `sheet_shares` = the referral record: sender, recipient, claimed_at) and opens the share sheet (Copy / Text fallback). `/s/<code>` shows the sheet ("{Sender} made this for you", OG image = the sheet) and a first name + email form → `/api/share/claim`: a new page (guest `invited_by` = sender) with a COPY of the sheet and all its versions, logged in on that device; an email that already has a page gets the copy there and an emailed link (never handed to whoever typed it). The sender sees "Sent to Diane" / "Diane joined ✓". Code: `src/lib/sheet-share.ts`.
- QR on printed sheets: every print path (studio print/printSheet, mail queue, booth party sheets) adds a `backing: true` item (`src/lib/sheet-qr.ts` `withQr`): QR + "scan for your stickers" beside the pill, printed on the backing (no cut line; `pixcut/sheet.mjs` draws backing pieces under the stickers). It's a short link `/q/<CODE>` (uppercase in the QR, `/Q/` redirects) → the sheet's page, or its claim link if it was sent to someone. Image: `/api/qr/<CODE>?side=l|r` (no DB). Fits where there's room (party GRID bottom is 1800 to leave it space). Owner switch: studio `qrOnSheets {on}`. Test: `node --experimental-strip-types --test hardware/station/pixcut/qr-backing.test.mjs`.

### Walk-up booth look (/booth, "Flash") — `src/app/booth/flash.css`, `src/components/booth/flash.tsx`
- Everything is under `.booth-flash` (no event look): pink rays, ink outlines, sunshine buttons, no emoji, tap targets 84px+ on the laptop. Components party pages share (camera, top bar, `/booth/snap`, `/booth/get`) ask `useFlash()` first, so `/booth/<event>` keeps its own theme; the staff panel renders outside it.

### Unattended print station (the booth laptop) — `hardware/station/box/`, guide `hardware/station/WINDOWS.md`
- `station.mjs` = the logic (fetch loop + print loop; USB, site, button and plug are passed in), `store.mjs` = its notes on disk, `power.mjs` + `switchbot.py` = button robot / smart plug, `panel.mjs` = owner page on 127.0.0.1:4747, `main.mjs` = commands. Print files come ready-made from `/api/booth/print-job`.
- Rules: a sheet is noted "committed" on disk BEFORE the printer gets its last chunk (`beforeCommit` in `protocol.mjs`); a committed sheet is never reprinted unless the printer was seen stuck before taking paper, else the owner is asked. The power button is pressed only after looking over USB, never for a jam/paper/ribbon/cover alert. The PixCut stays off when power returns, so a plug alone can't restart it.
- The station's report has `pause` (what a person must do); the booth opened with `?kiosk=1` shows "back in a minute" from it (`kiosk-helper.tsx`). Queue action `alert` (station key always required) → `tellOwner`.
- Tests (pretend printer, a few seconds): `node --test hardware/station/box/test/*.test.mjs`.

### MeSticker Booth app (Windows, Electron) — `hardware/booth-app/`
- Own package.json; the website build never touches it. `src/main.mjs` = the kiosk window + owner window, `src/keeper.mjs` = a separate process that runs the station (`hardware/station/box`, unchanged entry `run()`) and reopens a frozen or closed app, `src/settings.mjs` = PIN (scrypt) and the station key (sealed with Electron `safeStorage`). Never log or pass the key on a command line.
- Exactly one station: the keeper holds a named pipe, the station holds its port. The station's local page needs the app's token.
- The app opens the booth with `?app=1` (`src/lib/booth-screen.ts`): no staff panel or free switch in the page itself. Turning free mode ON always needs the station key; an order first seen unpaid stays unpaid when it is resent.
- Look: `ui/brand/` (brand kit: "Fresh peel" for PIN/setup/admin, "Flash" for `offline.html`).
- `npm test`, `npm run test:app` (needs Playwright; `PLAYWRIGHT=<path>`), `npm run dist` (installer; also the manual GitHub action).

### Brand look (the website and guest pages)
- Tokens are CSS variables in `src/app/globals.css`, named in `tailwind.config.ts` (`pop`, `ink`, `liner`, `blush`, `sunshine`, `sky-brand`, `hairline`, `ok`, `problem`...). No hex colours in components, except product art and Stripe's own fields (`sheet-checkout.tsx`).
- Two moods. "Fresh peel" (liner page, white `.ms-card`, one pink `.ms-btn`, dashed `.ms-btn2` and `.ms-input`, `.ms-pill` helpers) is every normal screen. "Flash" (`.ms-burst` + `<Rays />`, `.ms-flash` around the content, `.ms-shout`, `.ms-caption`) is ONLY for the countdown, the reveal and order placed.
- Shared pieces: `src/components/brand.tsx` (`Wordmark`, `LogoOnBullseye`, `Curl`, `Spark`, `Rays`). The couple in the logo are the founders: never redraw, recolour or retype the logo; pictures are in `public/brand/`.
- Fonts are local (`src/fonts`, `next/font`): Baloo 2 = `font-display font-extrabold`, Figtree = body, Titan One = `font-flash` (Flash screens only).
- `/booth`, `/admin` and `/studio` keep the classic look (purple, Fredoka + Nunito): `src/components/site-frame.tsx` wraps them in `.look-classic`, which re-declares the same variables. A new owner page elsewhere needs its path added there.
- Text at least 13px (4.5:1), taps at least 44px (`.ms-hit` grows a small control's touch area), Reduce Motion honoured. Sheets, themes, prompts and anything printed don't use these tokens.

### Visitor numbers (PostHog) — `src/lib/track.ts`, `track-url.ts`, `track-server.ts`
- Started once, in `instrumentation-client.ts`. Only page views and the funnel: `photo_added` → `sheet_made` → `checkout_opened` → `order_paid` (sent by the server from `confirmStudioOrder`, once per order; the booth's own screen sends it for booth sales), and `booking_requested`. Properties: `surface` (web, guest_page, booth), `look`, `sheets`, `amount` (dollars), `reorder`, `version`, `first_utm_source` (first one wins, carried to the order through the Stripe metadata `ph_*`).
- Guest links are private: every address in every event goes through `cleanProps` (an allowlist; a new public page must be added to `PUBLIC` or it shows as `/:other`). Never send photos, names, emails, phones or typed ideas. No click capture, recordings, surveys or flags. Admin, studio and booth staff pages send nothing.
- `internal: true` = us: previews, any device that opened /admin, /studio or the mail queue, or a link with `?internal=1` (`?internal=0` undoes it). Booth screens are never internal. Leave it out of every report.
- PostHog ignores headless browsers, so an automated test needs a normal user agent, no `navigator.webdriver` and no `userAgentData`.

### Instagram chat (make and buy a sheet in DMs) — `src/lib/ig/`, `/api/instagram/webhook`
- Off (503) until `IG_ACCESS_TOKEN` + `IG_APP_SECRET` are set. Everything about the Meta app is an env var in `api.ts` (host, version, account id); never log the token.
- Flow (`bot.ts`): each chat is at one step (`ig_chats.stage`), each step is one question with buttons, and `ask()` repeats that question for anything we can't place: **photo** → **review** (first sticker: Looks good / Change it; typing = feedback, redraws that one) → **theme** (type it / Choose for me = the theme that fits their photo; clothes match the theme unless they told us what they wear, `own_clothes`) → **sheet** (the other 11 draw; the name is asked meanwhile with a "No name" button, the sheet never waits for it) → **done** (Buy / Buy 2 / Change something).
- Idiot-proofing: messages sent within 2.5 s are answered as one (`putInbox`/`takeInbox`); buttons carry their sheet id, so an old one only shows where they are now; steps move once (`moveStage`); a failure keeps the step and offers Try again (`ig_chats.retry`), never a person.
- It calls the guest page's own routes (`/api/me/make {pause}`, `/me/edit`, `/sheet/pose`, `/finish`) in-process on a page with event "instagram" (no email needed; `IG_DAILY_DRAWS` 6 sheets per person, `IG_HOURLY_DRAWS` 60 for everyone; counted in units, sheet = 4, a try on the first sticker = 1). A change = a version.
- Feedback: anything about looks, clothes, pose, theme, style or name is a change, also as a statement ("I'm in a brown dress"). Sent while drawing it's held (`ig_chats.pending`, `holdChange`) and worked in before anything is shown. Corrections of hair/glasses/face go behind the outfit in `studio_sheets.outfit` (`joinOutfit`), so every sticker gets them.
- Reading (`read.ts`): unclear → the current question again; a question the facts don't answer → offers a person; only refunds, complaints, existing orders or "a real person" hand over. After that, a message about stickers wakes the bot (not within 30 min of the owner typing there). When OpenAI is down, simple word rules (`byRule`) keep the chat going, and "out of credit" tells the customer to try later and alerts the owner once an hour.
- Typed text is read by the brain (`brain.ts` `think`): one call that sees the last 16 lines (`ig_chats.recent`), the stage, the 12 stickers and a small picture of them, and returns `{reply, steps[]}`; `act` in `bot.ts` does the steps (only the listed ones exist). Buttons stay for the big decisions. When the model is down, `byRule` answers. "Start over" is matched without the model, works while drawing and after a hand-off, clears everything but the order, and raises `ig_chats.run` so a drawing still going stops silently (`wanted()`). A theme or wish said early waits in `ig_chats.wish`.
- The chat draws in the "cute" look (`cute-look.ts`, a retired style so the page doesn't offer it): `planBold` plans 12 stickers with their own outfit, face and head angle; stickers 2-12 are drawn six to a picture (`group-draw.ts`), what doesn't come out alone; rows 2/3/3/4. Clothes for one sticker sit behind ` WEARING: ` in its idea (`sheet-ideas.ts`) and beat the sheet's outfit lock.
- A sheet never goes out without its name art or corner stickers: refused art is asked again in other words, then `spare-art.tsx` makes our own.
- `toPerson` tells them, `tellOwner`, bot quiet 24 h. A person typing in the Instagram app also quiets it (echo we didn't send, 12 h). Tapping a button brings it back; so does a new photo when it only went quiet because something broke (`ig_chats.quiet`).
- Pictures go out as `/dm/pic/<image id>.jpg` (`picture.ts`: JPEG on white), never `/api/images/…`: robots.txt closes `/api/` and Meta's fetcher obeys it. If Instagram still refuses, the file itself is uploaded; if that fails too, the sheet carries on with a link and the reason shows in /admin.
- Buy = `/dm/buy/<signed sheet id>?n=` → Stripe Checkout for that sheet, no login → `/dm/done`. `confirmStudioOrder` tells the chat once (`ig/paid.ts`), also from the Stripe webhook if they never come back.
- Tables: `ig_chats` (state; the last 16 lines in `recent`, cleared on start over and after two quiet days), `ig_messages` (ids, dedupe + own echoes), `ig_draws` (limits). Owner page `/api/instagram/setup` subscribes the account and sets the starter buttons.

### Who does the AI work — `src/lib/ai.ts`
- Google by default; `AI_ENGINE=openai` goes back. No premium picture model anywhere: Nano Banana 3 with minimal thinking, one log line per picture with its cost (`[google] picture`). Import `openai` from `@/lib/ai` for every text/vision call, never `new OpenAI()`: on Google the same call goes to Google's OpenAI-compatible address (mini models → `GOOGLE_QUICK_MODEL`, others → `GOOGLE_SMART_MODEL`). Pictures go through `generation.ts`, which uses `nanoBanana` (Nano Banana 3, transparent by itself) on Google. Also `hear` (voice), `askIfAllowed` (moderation). `withEngine("google", fn)` runs one thing on the other engine.

### Weak signal (phones on LTE)
- On screen, show our images with `<SmartImage src w={320|480|800}>` (`src/components/smart-image.tsx`): a small webp from `/api/images/<id>?w=` (made once, kept in R2 as `w<w>-<id>`), a shimmer while loading, retries, then "Tap to load". Print, layout and zoom use the original URL; never save a `?w=` URL.
- Guest-page calls use `post` from `src/lib/net.ts` (never raw `fetch`): kind wording, and `tries` for calls that are safe to repeat. `/api/me/make` is safe because the page sends a `req` id (`src/lib/make-once.ts`, table `make_requests`): the same id never draws or counts twice, also after a reload.

### MCP owner look-ups (for agents like Muse) — `src/lib/owner-search.ts`, tools in `src/app/api/mcp/route.ts`
- Endpoint `https://mesticker.fun/api/mcp` (Streamable HTTP), auth = `MCP_SECRET` as `Authorization: Bearer <secret>` (or `?key=`). Read-only.
- `find_people {query}` (name, or email when the query has an @; emails only returned for email queries) → person_id (event_guests id, or `order:<id>` for a gift page), first name, events, page link, sheet counts.
- `list_sheets {person?, query?, event?, limit?}` → ids `party:<orderId>` (guest_creations), `sheet:<id>` (studio_sheets, active version, incl. design-studio sheets given via giveToGuest), `project:<id>` (ds_projects; by text, or the ones given to that person). Query matches label/title/theme/look/ideas/project name+opts.
- `get_sheet {id}` → sheet image, print frame, original photo(s), main sticker, every sticker URL in reading order (from the laid-out items, else hero+poses), title, style/theme, versions, page link.

### Owner admin (/admin) — `src/app/admin`, `src/components/admin/*`, `src/lib/admin/*`, `/api/admin/*`
- Look: the brand kit's quiet "Fresh peel" mood, scoped to `.ms-admin` (`src/app/admin/admin.css`: tokens, fonts, buttons, badges; pictures in `public/admin/`). One pink `main` button per screen, the rest `second` / `row`; a status is always an icon and a word (`Badge`).
- Phone-first app for the owner: **Now** (one big status, failed prints, what's printing, paper and ribbon), **Queue** (booth + mail orders in one list; tap a row for actions), **Chats** (Instagram: who, where they are, their sheet, the last problem, "Let the bot answer again"; `ig/chats.ts`), **Numbers**, **Alerts**. Separate from /booth/admin (the print page) and /booth/mail, which work as before.
- Login: Google + an allowlist (`gate.ts`: `ADMIN_EMAILS`, else `OWNER_EMAIL`, else `LEGAL.email`; fails closed). Every `/api/admin/*` route starts with `denied(req)`; POSTs must be same-origin JSON.
- Never print twice by accident: `rules.ts` `refuse()` runs on the server. A failure that may have come out (`mayHaveComeOut`) needs the owner's answer to "Did it come out?"; every status change is one conditional UPDATE, so double taps do nothing. Mail orders print through the `/api/me/mail` code.
- Database: `/api/admin/status` reads only R2 (station report + queue version) and is asked every 10 s while someone's looking; orders are read again only when the version moves. Numbers are kept 10 minutes. Small admin documents live in R2 as `sys/admin-*.json` (`docs.ts`).
- Phone alerts: web push with node:crypto (`web-push.ts`), key derived from `AUTH_SECRET` (nothing to set up; changing the secret means turning alerts on again). Sent by `alertPhone` from `tellOwner`, `tellPhone` (station health) and a failed order; one per problem per cool-down (`alert-rules.ts`), quiet hours, no guest names or addresses. Emails are unchanged. The service worker (`/admin/sw.js`) is scoped to /admin and caches nothing.
- Tests: `node --experimental-strip-types --test src/lib/admin/admin.test.mjs`.

### Home page and its characters — `src/components/landing-hero.tsx`, `src/components/home/`
- Two doors: Order online (→ /make) and Book your event (→ /events); then selfie → sheet, "Say it. We print it.", use-case cards, the peel-a-sticker laptop, prices, the booth. Use cases live in `home/use-cases.ts`: each has a card and a page at `/for/<slug>` (pets keeps /pets), each showing a sheet in a different style.
- The faces of the brand are Bradley and Phoebe, the couple in the logo (`c-us-*.webp`, `c-phoebe-*.webp`, and the style tiles `public/styles/preview-*.webp`). The old redhead ("Maya") is gone: don't bring her back.
- The wait (`src/components/wait-show.tsx`): the two of them run the guest's photo through the sticker shop in five scenes (snap, paint, machine, cut, party) with the countdown in the corner; tapping the stage slaps stickers on it. Signed-in people see only "Name your sheet" under it, never a login form.
- Signed in (Google or an emailed link): `signInPage` (`me-account.ts`) puts a new page on the account that already has that email. Never use `saveContact` for a verified login: it silently skips an email another page already has, and the page keeps asking.
- Whenever a page moves to another guest record (paying or signing in with an email that already has an account), its sheets, orders, photos and styles must move too: `bringAlong` (also mends old pages when they open). Otherwise they vanish and "Couldn't find that sheet" shows.
- Orders: `/api/me/orders` + `src/components/my-orders.tsx` (Ordered → Printing → Mailed, dates from the mail queue buttons), under Shop, on the thank-you page and from Profile.
- Sticker video: `src/components/sticker-video.tsx` records a 9 s vertical clip with a beat on the guest's own phone (canvas + MediaRecorder) and opens the phone's share menu. No AI, no cost, no Instagram DM needed. Hidden on phones that can't record.
- Every style shown can be tried on the spot: `SnapButton` opens the camera, keeps the photo in sessionStorage (`src/lib/snap.ts`) and goes to `/make?look=<id>` (`src/lib/looks.ts`: our styles + ready-made ideas) or `/make?idea=<their words>`; the look is carried to `/me/<key>` and their first sheet is made in it (logged in: Create opens with it picked).
- Wording: say "see your stickers first, order if you love them", never "free sheet" or "make mine free" (sheets aren't free). We "print" stickers, we don't "draw" them. The yellow style is called "Simpsons" (owner's call); prompts still only describe it.
- The cast is invented and mixed on purpose (ages, races, genders): keep it that way. `public/home/c-<name>.webp`, sizes in `home/cuts.ts`, names in `whoIs` (`home/cast.tsx`). `Peek` = a character that pops up on scroll and talks when tapped; `PopSheet` = a real sheet whose 12 stickers pop in. Everything respects Reduce Motion.
