/**
 * Where the booth page is open. `?kiosk=1`: the booth's own screen. `?app=1` as well: inside the MeSticker
 * Booth app (hardware/booth-app), where the owner's controls are behind a PIN instead of a held logo.
 */
const remembered = (param: string, key: string) => {
  try {
    if (new URLSearchParams(window.location.search).get(param) === "1") sessionStorage.setItem(key, "1");
    return sessionStorage.getItem(key) === "1";
  } catch {
    return false;
  }
};
export const isKiosk = () => remembered("kiosk", "mesticker-kiosk");
export const inBoothApp = () => remembered("app", "mesticker-app");

/** The app sends this to the booth page when the owner, past the PIN, wants the staff panel. */
export const STAFF_EVENT = "mesticker-staff";
