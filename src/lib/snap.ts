/** A photo taken on the home page, handed over to the page that makes the sheet (same tab, minutes at most). */
const KEY = "ms-snap";

export function shrinkPhoto(file: File, max = 1280): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onerror = () => reject(new Error("Couldn't read that photo"));
    fr.onload = () => {
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * s);
        c.height = Math.round(img.height * s);
        c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL("image/jpeg", 0.88));
      };
      img.onerror = () => reject(new Error("Couldn't read that photo, try a JPG or PNG"));
      img.src = String(fr.result);
    };
    fr.readAsDataURL(file);
  });
}

export function keepSnap(photo: string) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ photo, at: Date.now() }));
  } catch {} // no room: the next page simply asks for the photo
}

/** the photo they just took, once */
export function takeSnap(): string | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    const s = raw ? (JSON.parse(raw) as { photo: string; at: number }) : null;
    return s && Date.now() - s.at < 300_000 && s.photo.startsWith("data:image/") ? s.photo : null;
  } catch {
    return null;
  }
}
