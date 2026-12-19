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
- One flow: Waiting (party-style countdown: photo in a spinning rainbow ring, sticker shapes orbiting, confetti; an optional First name + Email form; never blocks the reveal or the sheet). Name + email are REQUIRED to check out (and to make more sheets): Buy shows them inline if missing, then re-titles the sheet with the name before paying. Untitled guest sheets keep the decor in the corners (`decorInCorners`). No Instagram before purchase → reveal (`ImageRevealSlider` with `sweep`: photo wipes to cartoon) with the sheet filling in right below (party-template look, 12 stickers pop in), auto-scroll to it → order card (− n + stepper, live price) → in-place checkout (`sheet-checkout.tsx`: Stripe Express Checkout = Apple/Google Pay first, card + AddressElement fallback) → Thanks view (then Instagram: follow + "Get my sticker video" ig.me DM, handle saved). Styles row sits BELOW the order card.
- Logged-in layout: top bar = mesticker logo (→ /) + Profile (name/email, log out). Bottom pill tab bar (once they have a sheet): **Checkout** (top to bottom: photo↔cartoon slider, or the big cartoon when there's no real photo; then the whole sheet; a sticky order bar (− n +, price, Order) fixed just above the tabs; name/email and payment open in a bottom panel), **Create** (live front camera, style row with preview tiles `public/styles/preview-*.webp` (an invented person, never a customer) or their own drawing in that style, plus Choose your own (type a style); nothing draws until the shutter: 3-2-1 countdown, flash, then the countdown/reveal flow), **Library** (one card per sheet/party sheet showing the big CARTOON with the sheet thumbnail; tap → Checkout). A failed draw stays on the making screen with Try again (never jumps back); errors clear on tab change; no site footer on /me. Owner: studio `hideSheet {sheetId, hidden}` hides a guest's sheet (soft, `studio_sheets.hidden`). Tabs slide direction-aware (framer-motion); every tab change is pushed to history so the phone's back button works. Booth links open on Checkout with their party sheet.
- Styles: `src/lib/sticker-styles.ts` (default "MeSticker", Chibi, "Simpsons" (yellow, never named in prompts), "1970s" (groovy70s theme); Comic Hero is retired but kept so old sheets finish; tiles in `public/styles/`).
- No chat or voice on the guest page (Design with me and the talk button were removed): the only control is the style. Create offers MeSticker, Chibi, Simpsons, 1970s and **Choose your own** (a text box + example chips → `/api/me/make` `idea`, made into a saved style). No "Change something" on sheets. `studio_sheets.refs` (other people/pets) still drives `/api/me/sheet/pose` for sheets designed earlier.
- A sheet = hero (`/api/me/make`) + 11 poses (`/api/me/sheet/pose`) laid out on the party template by `/api/me/finish` (`src/lib/party-studio.ts`; title/decor/trim art cached in `studio_art`). Title = their first name. The hero's full outfit is described once (`vision.describeOutfit`, `studio_sheets.outfit`) and every pose prompt gets an OUTFIT LOCK so clothes match across the sheet.
- Account = email for now (`NEXT_PUBLIC_PHONE_ACCOUNTS=1` switches the form to phone once Twilio is set up; `src/lib/sms.ts`, `/mine` login by texted code). First sheet needs no account, more need one; 5 free sheets, +5 per paid order.
- Payment: `/api/me/pay` builds the bag (`src/lib/studio-cart.ts`, shared with the Stripe Checkout route `/api/me/order`, still used for a gift's free sheet) and creates a PaymentIntent (metadata source "booth", kind "studio") recorded in `studio_orders` by its pi_ id; `/api/me/pay/confirm` and the webhook (`/api/order/confirm`) call `confirmStudioOrder` (handles cs_ and pi_) → paid in the owner's mail queue + alert.
- Prices: $10 / $18 for 2 / $27 for 3 (`studio-price.ts`).
- Every guest sheet is on the standard template (trim in the theme colours, title, 12 stickers, the plain "@mesticker.fun" pill; `isStandard` in `party-studio.ts`). Older sheets (13-up layout, frameless gifts) are moved onto it by `standardizeSheet` when the page calls `/api/me/finish` for them (the page does this on open, one at a time); a gift's pieces are already bordered (`prebordered`). An invite's designed sheet keeps its own trim (on `studio_gifts.frame`). `public/brand/handle-pill.png` is just "@mesticker.fun" (no icon lines).
- The Checkout sheet preview moves a little: `LiveSheet` draws the trim + each piece from the print layout (`src/lib/sheet-layers.ts`) with a gentle bob/sway; without layers the picture floats.
- Library: each sheet card has ⋯ → rename or delete (`/api/me/sheet/edit`; delete hides it, still counts toward free sheets).
- Checkout card form: order summary up top, then "1 Where should we mail your stickers?" (AddressElement with autocomplete, name prefilled) and "2 Pay with card" (no second billing address: the mailing address is sent as billing).
- Owner → guest: studio action `giveToGuest {projectId, to}` (`invites.giveToGuest`) puts a finished design-studio sheet on someone's existing page (look "gift", `studio_sheets.project_id`, idempotent; its trim in `frame`, no theme so it's never re-lettered; doesn't use up their free sheets; prints its exact layout). Booth links land on the party sheet (`landParty`); style tiles never show a demo face (their own drawing in that style, else a colour + icon tile).
