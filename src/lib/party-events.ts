/**
 * Booked events with their own booth link (mesticker.fun/booth/<slug>).
 *
 * free: the host prepaid, so guests never pay; orders print as soon as they're made.
 * collectGuest: before the camera, guests give an email (their stickers are emailed to them)
 * and see the consent checkboxes (terms, media release, marketing).
 * theme/style: fed to the image model like the staff panel's event settings.
 */
export interface PartyEvent {
  slug: string;
  name: string;
  /** shown on the sign-up screen, e.g. "December 12" */
  when?: string;
  free: boolean;
  collectGuest: boolean;
  theme?: string;
  style?: string;
  /** most orders one guest can make at this event */
  maxOrdersPerGuest: number;
  /** themed look: a CSS class on the booth (booth.css) and art in /public */
  look?: {
    themeClass: string;
    /** the event's logo sticker, printed at the top of every sheet */
    logo: string;
    /** the @mesticker.fun handle pill in the event's colours */
    pill: string;
    /** printed trim around the sheet (transparent PNG, 1170x2010: the printable area) */
    frame?: string;
    /** the hosts as chibi characters: the booth's mascots and the welcome video's cast */
    /** img: shown in the booth (name on the robe); cut: the same with a white sticker edge; ref: the plain drawing the group stickers are drawn from */
    hosts: { name: string; img: string; cut?: string; ref?: string }[];
    /** a cameo in the welcome video (e.g. Santa) */
    cameo?: { name: string; img: string; cut?: string };
    /** welcome video backdrops: the party (home) and the adventure */
    scene?: string;
    scenes?: { street?: string; roof?: string };
    /** little decorations for the sheet's corner slots: one pool per slot, one picked per guest */
    decor?: string[][];
    /** welcome video music (loops) */
    music?: string;
    /** the invite, shown on the start screen */
    invite?: string;
  };
  /** the poses on the event sheet, instead of the usual per-person ideas */
  poses?: string[];
  /** stickers of the guest together with the hosts or the cameo (drawn from their images), after the poses */
  groups?: { idea: string; with: "hosts" | "cameo" }[];
  /** the sheet, slot by slot after the logo and the main sticker: sticker indexes (poses, then groups) */
  sheet?: number[];
  /** poses (by index) that get the guest's name on a ribbon */
  namePoses?: number[];
  /** other ideas for some pose slots, one picked per guest, so every sheet is a little different */
  poseAlts?: Record<number, string[]>;
}

export const PARTY_EVENTS: Record<string, PartyEvent> = {
  christmascarol: {
    slug: "christmascarol",
    name: "387 Christmas Carols",
    free: true,
    collectGuest: true,
    when: "December 4",
    theme: "cozy Christmas: festive winter outfit in warm red and cream, a touch of holly",
    maxOrdersPerGuest: 5,
    look: {
      themeClass: "theme-carol",
      logo: "/events/carol/logo.png",
      pill: "/events/carol/handle-pill.png",
      frame: "/events/carol/frame.png",
      hosts: [
        // Fred and Alex are the twins; Augustine has the dark curly hair
        { name: "Fred", img: "/events/carol/host-left-name.webp", cut: "/events/carol/host-left-cut.webp", ref: "/events/carol/host-left.webp" },
        { name: "Augustine", img: "/events/carol/host-middle-name.webp", cut: "/events/carol/host-middle-cut.webp", ref: "/events/carol/host-middle.webp" },
        { name: "Alex", img: "/events/carol/host-right-name.webp", cut: "/events/carol/host-right-cut.webp", ref: "/events/carol/host-right.webp" },
      ],
      cameo: { name: "Santa", img: "/events/carol/host-santa.webp", cut: "/events/carol/host-santa-cut.webp" },
      scene: "/events/carol/scene.webp",
      scenes: { street: "/events/carol/scene-street.webp", roof: "/events/carol/scene-roof.webp" },
      music: "/events/carol/music.mp3",
      // little stickers that fill the gaps: beside the logo (top) and beside the pill (bottom)
      decor: [
        ["/events/carol/decor/tree.webp", "/events/carol/decor/gifts.webp", "/events/carol/decor/ornaments.webp"],
        ["/events/carol/decor/wreath.webp", "/events/carol/decor/cookie.webp", "/events/carol/decor/holly.webp"],
        ["/events/carol/decor/merry.webp", "/events/carol/decor/canes.webp"],
        ["/events/carol/decor/canes.webp", "/events/carol/decor/holly.webp", "/events/carol/decor/gifts.webp"],
      ],
      invite: "/events/carol/invite.jpg",
    },
    // the order matters: the sheet and the story use these by index (0–2 name stickers, then 3–5 groups)
    poses: [
      // 0–2 get the guest's name on a ribbon
      "riding a flying reindeer across a huge glowing full moon, waving, scarf flying, inside a round badge with a deep blue starry night-sky background",
      "popping out of a giant red Christmas stocking with a white fluffy cuff, arms up, inside a round badge with a warm cozy fireplace background",
      "their happy face peeking out of a shiny red glass Christmas ornament bauble with a gold cap and a ribbon bow on top",
    ],
    groups: [
      { with: "hosts", idea: "the guest in the middle of the three choir singers, all four singing Christmas carols together holding lit candles and open songbooks, joyful, musical notes floating around them" },
      { with: "hosts", idea: "the guest and the three choir singers each popping out of their own giant red Christmas stocking, four stockings hanging in a row on a fireplace mantel with garland, arms up, laughing" },
      { with: "cameo", idea: "the guest riding in Santa's red sleigh right next to Santa, both waving, presents piled behind them, flying over snowy rooftops past a huge full moon, inside a round badge with a starry night-sky background" },
    ],
    // after logo + main: carols group, the 3 name stickers, stockings group, sleigh (then the pill)
    sheet: [3, 0, 1, 2, 4, 5],
    namePoses: [0, 1, 2],
    // every sheet is a little different: the name stickers swap scenes per guest
    poseAlts: {
      0: ["riding a flying reindeer over snowy rooftops at night, waving, scarf flying, inside a round badge with a starry sky and a big moon"],
      1: ["popping out of a giant green-and-red striped Christmas stocking hung on a mantel, arms up, inside a round badge with a glowing Christmas tree behind"],
      2: ["their happy face peeking out of a shiny gold glass Christmas ornament bauble with a red ribbon bow on top"],
    },
  },
};

export const getPartyEvent = (slug: unknown): PartyEvent | null => (typeof slug === "string" && PARTY_EVENTS[slug]) || null;
