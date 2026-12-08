# Mission: a print station that just works

Brief for the Claude session running on the station laptop (Windows, PixCut S1 on USB).
The owner follows along from their phone. Work alone; message them only for physical actions
(load paper or ribbon, power-cycle the printer, plug or unplug the cable) or a final decision.

## Goal

A guest's sheet goes from the booth to a printed, kiss-cut sheet with **no human action**
except loading paper and ribbon. Pick **one** path and make it boringly reliable:

- **Reliable:** prints every job; never ends up stuck on "busy · decoding"; recovers from
  errors without a power cycle wherever the printer allows it.
- **Fast:** order in → printing starts within about 10 s; no fixed countdowns.
- **Quality:** the cut lines up with the stickers; kiss-cut shapes as designed.
- When something truly needs a human (paper, ribbon, tray), it says exactly that, in plain
  words, on the admin page and as a phone alert. It never fails silently.

## Hard limits

- **7 sticker sheets total** for all testing. Log each one in `~/MeSticker Orders/sheets-used.log`
  (time, path tested, result). Do everything you can without paper first (status polling,
  declaring then cancelling jobs, unplug tests, soak tests).
- Keep the kiss-cut sticker shape as it is.
- Don't commit secrets. Push to a `claude/…` branch and open a PR. Don't merge to `main`
  without the owner saying so in chat. The booth pages deploy from `main`.

## What exists already (read before changing anything)

There are three ways to print today. Too many. That is the problem to end.

1. **Browser WebUSB:** print admin page in Chrome → `pixcut/webusb.mjs` + `pixcut/protocol.mjs`.
   It was used at the Kaborymas party: ghost "decoding" hangs, a tab that sleeps, USB claim fights.
2. **Native Node over libusb:** `autopilot.mjs --direct` → `pixcut/print.mjs` / `pixcut/usb.mjs`.
   Same protocol, no browser.
3. **StixCut UI automation:** `autopilot.mjs` (Windows default) → `print-win.mjs` clicks Print &
   Cut in StixCut. Its free tier allows 3 jobs a day; the lifetime license is $89.

The protocol (`pixcut/protocol.mjs`) comes from the same reverse-engineering as StixCut's own
maker: 4075-byte chunks, each acknowledged, 120 ms pacing. It is probably correct. Failures at
the parties came from:

- the cable (now replaced with a shorter one)
- power and the surface
- missing cleanup: until now a failed upload never cancelled its job; fixed in this PR
- the browser tab

Also read: `README.md`, `WINDOWS.md`, and the post-mortem
(https://claude.ai/artifact/9PBkWWZHy2n44fPss6ihqd).

## Plan

1. **Inventory (no paper).** Record:
   - Windows version, Node and Chrome versions
   - which driver owns the printer (WinUSB, or Liene/StixCut's)
   - whether `node pixcut/print.mjs` (query/probe) sees the printer
   - whether StixCut is installed and licensed
2. **Stress the native path (no paper).** Over libusb:
   - 30 min of status polling
   - 20 declare → cancel loops
   - pull the cable mid-upload (ask the owner, once) → check the job is cancelled and the
     printer comes back to idle with no power cycle
   - the same test after a printer-side error
   - Build the recovery routine that works: cancel every id from `get-job-id-list`, wait for
     idle, reopen USB.
3. **Decide the path.** Default: native Node (option 2), hardened, running headless as a startup
   task (`windows/install-task.ps1`), so there is no browser and no StixCut license. Use StixCut
   automation instead only if the native path can't pass step 2. Then make the chosen path the
   only one the station starts.
4. **Harden it:**
   - one job at a time
   - wait for idle before declaring
   - cancel on any error
   - retry once after recovery
   - a watchdog for "receiving file / decoding" lasting more than 60 s
   - auto-reconnect USB
   - a station heartbeat to the server
   - plain-English alerts on the admin page and on the phone
5. **Paper tests (7 sheets max):**
   - 1 baseline sheet from a real booth order
   - 2 cut-alignment checks; adjust `pixcut/align.mjs` / calibration if it's off
   - 2 back-to-back runs through the full booth flow, to measure order-to-print time
   - keep 2 in reserve
6. **Fallback, always on:** if a sheet fails twice, save it as a PNG the owner can print by hand
   in StixCut, and alert.
7. **Report.** Send the owner a short phone message:
   - the chosen path and why
   - success rate and seconds per sheet
   - sheets used
   - anything they need to do before Saturday (Dec 12, Milligan party)
