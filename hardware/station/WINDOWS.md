# The booth on one Windows laptop

The touchscreen laptop shows the booth full screen. A separate program in the background prints: no
browser, no StixCut. If the booth screen freezes or closes, printing goes on, and the screen comes back by itself.

What it does on its own:

- Takes paid orders, keeps them on the laptop, and prints one sheet at a time. Sheets already on the laptop
  print even with no internet.
- When the printer hangs: cancels, reconnects, then has a small robot press the printer's power button.
- Counts paper and ribbon. Warns you at 5 sheets left and stops taking orders before it runs out.
- Never prints a sheet twice by guessing. If it can't tell whether a sheet came out, it asks you.
- Tells you by email when it needs you, and the booth shows "Back in a minute".

## The easy way: the MeSticker Booth app

One installer, no Node, Git, Python or Chrome.

1. Close the old print page (`/booth/admin`) everywhere, and quit StixCut and the Liene app.
2. Open `MeSticker-Booth-Setup-….exe`. It isn't signed yet, so Windows may say "Windows protected your PC":
   **More info** → **Run anyway**. It takes over from the older setup below and uses its settings.
3. Pick an owner PIN, then follow the setup screen: station key, printer, button robot, tests.
4. Later: hold the booth's **top left corner for 3 seconds** and type the PIN. There you see the printer, paper, ribbon,
   orders and today's sales, and switch **Guests pay / Free party**.

Setup's optional **speed test** sends a sheet at 120, 60, 30, 10 and 0 ms between pieces, never the last piece, and cancels
each one. It should use no paper, but that isn't proven on the real printer: take the tray out first. The normal speed is
120 ms. A second try of a sheet always goes at 120 ms. The log shows how long each step of an order took.

A guest with a keyboard can still press the Windows key, and an edge swipe can still open Windows' own panels. Put the
keyboard out of reach, and turn on Windows' *assigned access* if that isn't enough.

Building it (developers): `cd hardware/booth-app && npm ci && npm run dist` on Windows, or the GitHub action
*Booth app (Windows installer)*. `npm test` and `npm run test:app` run it with a pretend printer.

The rest of this page is the older setup, without the app.

## What you need

| | |
|---|---|
| The laptop, on its charger | the printer on USB, straight into the laptop |
| **SwitchBot Bot** (the "Bot" button robot) | presses the printer's power button. No SwitchBot hub needed |
| Smart plug, optional: **Shelly Plug** Gen2 or newer | only for a printer so stuck that its own button does nothing |

The PixCut stays off when its power comes back until its button is pressed. So the robot is the part that
matters. A plug alone can't restart it.

## 1. Install (once, about 15 minutes)

1. **Close the old print page** (`/booth/admin`) in every browser, on every computer. Quit StixCut and the Liene
   app. Two stations at once would fight over orders. If you forget, the new one notices, waits and tells you.
2. Install [Node.js 22 or newer](https://nodejs.org), [Git](https://git-scm.com/download/win), and
   [Google Chrome](https://www.google.com/chrome/). (Edge works too, but asks for the camera again after every restart.)
3. In PowerShell:

   ```powershell
   git clone https://github.com/bradorbradley/mesticker.git $HOME\mesticker   # skip if it's there; then: git pull
   cd $HOME\mesticker
   npm install
   ```

4. The settings file is `%USERPROFILE%\.mesticker-station\env` (named exactly `env`, no `.txt`). If this laptop
   printed before, it's there already. It needs one line, `MCP_SECRET=` and the value from Vercel → Settings →
   Environment Variables. Never paste that value in a chat.
5. Start everything:

   ```powershell
   powershell -ExecutionPolicy Bypass -File hardware\station\windows\install-unattended.ps1
   ```

   For a party's own page add `-BoothUrl https://mesticker.fun/booth/milligan`. For printing only, add `-NoBooth`.
   Run the same line again after a `git pull` to update.
6. The booth opens. Tap **Allow** for the camera, once.

It starts by itself when you log in. So the laptop also has to log in by itself after a power cut, or you type the PIN.
Set Settings → System → Power: *never* sleep on charger, and lid close = *do nothing*.

## 2. Set up the button robot

1. In the SwitchBot phone app add the Bot, choose **Press** mode, and don't set a password. Then close the app: the Bot
   talks to one thing at a time.
2. Stick it on so its finger pushes the printer's power button all the way. Press it from the app to check.
3. Install [Python](https://www.python.org/downloads/) (default options), then in PowerShell:

   ```powershell
   py -m pip install bleak==3.1.0
   cd $HOME\mesticker
   node hardware\station\box\main.mjs scan-button
   ```

4. Add what it found to the settings file:

   ```
   BUTTON_TYPE=switchbot
   BUTTON_ADDRESS=AA:BB:CC:DD:EE:FF
   ```

5. Run the installer line again, load the printer, switch it on, and test. It uses no paper:

   ```powershell
   node hardware\station\box\main.mjs test-button
   ```

   It switches the printer off, checks that it's gone, switches it on, waits until it's ready and shows the times.
   - *"still on"*: change how long it holds: `BUTTON_OFF_HOLD=0` is a quick press; try 2, 3 or 5 seconds. (3 is only our first guess.)
   - *"didn't come back"*: try `BUTTON_ON_HOLD=1` or `2`.
   - After each change run the installer line again.

A home-made presser works too: `BUTTON_TYPE=http` and `BUTTON_URL=http://192.168.1.60/press`. It gets
`POST {"hold": 3}` and presses for that many seconds (0 = a quick press).

## 3. The smart plug (optional)

Add the Shelly to the same Wi-Fi, plug **only the printer** into it, set its power-on default to **On**, leave its
password off, and give it a fixed address in your router. Then:

```
PLUG_TYPE=shelly
PLUG_HOST=192.168.1.50
```

`node hardware\station\box\main.mjs test-plug` cuts the power for 10 seconds, then has the robot press the button.
The plug turns itself back on even if the laptop dies in that moment.

## 4. Before the first real party

Load 18 sheets, press **I reloaded paper**, close the box and run:

```powershell
node hardware\station\box\main.mjs stress 18
```

It asks you to type `PRINT 18` first, because it uses 18 sheets and takes about 1¼ hours. It writes a line per sheet
(time, tries, restarts, result) to `MeSticker Orders\station\stress-….csv`. Aim for 18 × "printed" with nobody touching it.

## Every day

**The station's page** has big buttons: hold the booth's **top left corner for 3 seconds**, or open *MeSticker
print station* on the desktop.

| When | Do |
|---|---|
| You filled the tray or changed the ribbon | **I reloaded paper** / **I changed the ribbon** |
| "Look in the tray: sheet 1 may already be there" | look, then **It's here** or **Print it again** |
| You want to switch the printer off | press **Pause** first, or the robot will switch it on again. **Go** when you're back |
| You need the laptop | **Close the booth screen**. *Open the booth* on the desktop brings it back |

Remove it all: `powershell -ExecutionPolicy Bypass -File hardware\station\windows\uninstall-unattended.ps1`

## When it restarts the printer, and when it never does

It looks at the printer over USB before every press. It restarts only a printer that is off, silent, or stuck on one step
far longer than normal. That's at most once per order and 3 times an hour. It leaves the power alone for a paper jam,
empty tray, ribbon or open cover. If it loses sight of a printing sheet, it waits 5½ minutes from when that sheet was sent before touching the button.

## More settings (all optional)

| | |
|---|---|
| `PAPER_SHEETS=18` `RIBBON_SHEETS=36` `WARN_AT=5` | full tray, full ribbon, when to warn |
| `INCLUDE_UNVERIFIED=1` | also print orders with no payment (cash, free mode) |
| `POWER_CYCLES_PER_HOUR=3` | the most restarts in an hour |
| `BUTTON_OFF_HOLD=3` `BUTTON_ON_HOLD=0` | seconds the robot holds the button |

Logs: `MeSticker Orders\station\station.log` (what it did) and `runner.log` (starts and crashes).
For developers: the code is `hardware/station/box/`; `node --test hardware/station/box/test/*.test.mjs` runs it against a pretend printer.
