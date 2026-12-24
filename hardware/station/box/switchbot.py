"""Press a button with a SwitchBot Bot over Bluetooth, straight from this computer (no hub, no cloud).

    py switchbot.py scan                                    Bots in range, with address and battery
    py switchbot.py info  --address AA:BB:CC:DD:EE:FF
    py switchbot.py press --address AA:BB:CC:DD:EE:FF --hold 3

Prints one JSON line. Needs: py -m pip install bleak   (Windows' own Bluetooth API underneath)
Commands are the public Bot ones: https://github.com/OpenWonderLabs/SwitchBotAPI-BLE
"""
import argparse
import asyncio
import json
import sys

TX = "cba20002-224d-11e6-9fb8-0002a5d5c51b"
RX = "cba20003-224d-11e6-9fb8-0002a5d5c51b"
SERVICES = ("0000fd3d-0000-1000-8000-00805f9b34fb", "00000d00-0000-1000-8000-00805f9b34fb")
OK = (1, 5)  # done; done, running on battery-saving


def out(**d):
    print(json.dumps(d))


async def ask(client, replies, data, wait=8.0):
    while not replies.empty():
        replies.get_nowait()
    await client.write_gatt_char(TX, bytes.fromhex(data), response=False)
    return await asyncio.wait_for(replies.get(), wait)


async def scan(BleakScanner):
    found = await BleakScanner.discover(timeout=8, return_adv=True)
    bots = []
    for dev, adv in found.values():
        for uuid in SERVICES:
            d = adv.service_data.get(uuid)
            if d and (d[0] & 0x7F) == ord("H"):  # H = Bot
                bots.append({"address": dev.address, "battery": d[2] & 0x7F if len(d) > 2 else None, "signal": adv.rssi})
                break
    out(ok=bool(bots), bots=bots, **({} if bots else {"error": "no SwitchBot Bot in range"}))


async def talk(BleakScanner, BleakClient, a):
    dev = None
    for _ in range(2):
        dev = await BleakScanner.find_device_by_address(a.address, timeout=10)
        if dev:
            break
    if not dev:
        return out(ok=False, sent=False, error="the button presser isn't in Bluetooth range, or its battery is empty")
    sent = False
    battery = None
    try:
        async with BleakClient(dev, timeout=15) as client:
            replies = asyncio.Queue()
            await client.start_notify(RX, lambda _, d: replies.put_nowait(bytes(d)))
            info = await ask(client, replies, "5702")
            if len(info) < 11:
                return out(ok=False, sent=False, error="the button presser has a password set, or isn't a Bot")
            battery = info[1]
            if a.cmd == "info":
                return out(ok=True, battery=battery, holdSeconds=info[10], pressMode=not info[9] & 16)
            if info[9] & 16:
                return out(ok=False, sent=False, battery=battery, error="set the Bot to Press mode in the SwitchBot app (it's in Switch mode)")
            # the Bot itself times the hold, so a dropped connection can't leave the finger down
            if info[10] != a.hold:
                r = await ask(client, replies, "570f08%02x" % a.hold)
                if not r or r[0] != 1:
                    return out(ok=False, sent=False, battery=battery, error="couldn't set how long the Bot holds")
            sent = True
            r = await ask(client, replies, "570100", wait=10 + a.hold)
            ok = bool(r) and r[0] in OK
            out(ok=ok, sent=True, battery=battery, **({} if ok else {"error": "the Bot answered %s" % r.hex()}))
    except Exception as e:  # out of range half-way, Bluetooth off, Bot busy
        out(ok=False, sent=sent, battery=battery, error="Bluetooth problem with the button presser: %s" % (str(e) or type(e).__name__))


def main():
    p = argparse.ArgumentParser()
    p.add_argument("cmd", choices=["scan", "info", "press"])
    p.add_argument("--address", default="")
    p.add_argument("--hold", type=int, default=0)
    a = p.parse_args()
    if not 0 <= a.hold <= 60:
        return out(ok=False, sent=False, error="hold must be 0 to 60 seconds")
    try:
        from bleak import BleakClient, BleakScanner
    except ImportError:
        return out(ok=False, sent=False, error="the Bluetooth library is missing: py -m pip install bleak")
    try:
        asyncio.run(scan(BleakScanner) if a.cmd == "scan" else talk(BleakScanner, BleakClient, a))
    except Exception as e:
        out(ok=False, sent=False, error="Bluetooth isn't available: %s" % (str(e) or type(e).__name__))


if __name__ == "__main__":
    sys.exit(main())
