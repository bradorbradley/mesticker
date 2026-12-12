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
    hosts: { name: string; img: string; cut?: string; ref?: string; /** a real photo, for the album gallery */ photo?: string }[];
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
    /** the event's own words: the start button's emoji and the cheer on the last screen (two parts, the second in colour) */
    emoji?: string;
    cheer?: [string, string];
    /** false: no story and games while it prints (not written for this event yet) */
    story?: boolean;
    /** which stickers (pose indexes) star in the story: after the presents are won back, and the finale. Default 4 and 3. */
    storyPoses?: { saved: number; finale: number };
  };
  /** after the party: the landing page shows these recap links instead of the booth */
  recap?: { album?: string; photos?: string; video?: string };
  /** the printed sheet's layout (default event15) */
  layout?: "event15" | "event19";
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
    recap: {
      album: "/booth/album/christmascarol?o=2e74224e-3b15-480f-bdbe-68337ab89d0f",
    },
    name: "387 Christmas Carols",
    free: true,
    collectGuest: true,
    when: "December 4",
    theme: "cozy Christmas: festive winter outfit in warm red and cream, a touch of holly",
    maxOrdersPerGuest: 999,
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


/**
 * Birthright Israel Excel's Hanukkah party (the night after the carols). Same booth, its own look:
 * royal blue, white, gold and silver. The "hosts" are three Hanukkah mascots until the real hosts are
 * decided (their story video comes later, so `story` is off).
 */
PARTY_EVENTS.hanukkah = {
  slug: "hanukkah",
  name: "Excel Hanukkah Party",
  free: true,
  collectGuest: true,
  when: "December 5",
  theme: "Hanukkah party: festive outfit in royal blue, white and gold with a little sparkle",
  maxOrdersPerGuest: 999,
  look: {
    themeClass: "theme-hanukkah",
    logo: "/events/hanukkah/logo.png",
    pill: "/events/hanukkah/handle-pill.png",
    frame: "/events/hanukkah/frame.png",
    hosts: [
      { name: "Dreidel", img: "/events/hanukkah/host-dreidel.webp", cut: "/events/hanukkah/host-dreidel-cut.webp" },
      { name: "Candle", img: "/events/hanukkah/host-candle.webp", cut: "/events/hanukkah/host-candle-cut.webp" },
      { name: "Sufganiyah", img: "/events/hanukkah/host-donut.webp", cut: "/events/hanukkah/host-donut-cut.webp" },
    ],
    cameo: { name: "Camel", img: "/events/hanukkah/host-camel.webp", cut: "/events/hanukkah/host-camel-cut.webp" },
    decor: [
      ["/events/hanukkah/decor/menorah.webp", "/events/hanukkah/decor/gift.webp", "/events/hanukkah/decor/star.webp"],
      ["/events/hanukkah/decor/dreidel.webp", "/events/hanukkah/decor/donut.webp", "/events/hanukkah/decor/latkes.webp"],
      ["/events/hanukkah/decor/happy.webp", "/events/hanukkah/decor/gelt.webp"],
      ["/events/hanukkah/decor/gelt.webp", "/events/hanukkah/decor/star.webp", "/events/hanukkah/decor/donut.webp"],
    ],
    emoji: "🕎",
    cheer: ["Happy", "Hanukkah!"],
    story: false,
  },
  // same order as the carols: 0–2 name stickers, then 3–5 groups (mascots, mascots, the camel)
  poses: [
    "proudly lighting a big golden nine-branch Hanukkah menorah with all nine candles glowing, inside a round badge with a deep blue starry night-sky background",
    "riding on top of a giant spinning blue-and-gold dreidel, arms up, laughing, inside a round badge with gold sparkles and swirling motion lines",
    "their happy face peeking out of the middle of a giant jelly donut dusted with powdered sugar, with a dollop of red jelly on top",
  ],
  groups: [
    { with: "hosts", idea: "the guest in the middle of the three mascots (the dreidel, the candle and the jelly donut), all four dancing a joyful circle dance holding hands, gold chocolate coins and stars flying around them" },
    { with: "hosts", idea: "the guest and the three mascots (the dreidel, the candle and the jelly donut) sitting around a big pile of gold chocolate gelt coins playing a game of dreidel, cheering, a glowing menorah behind them" },
    { with: "cameo", idea: "the guest riding the camel, waving, past the golden stone walls and domes of Jerusalem at night under a starry sky with a crescent moon, inside a round badge" },
  ],
  sheet: [3, 0, 1, 2, 4, 5],
  namePoses: [0, 1, 2],
  poseAlts: {
    0: ["holding up a glowing golden nine-branch Hanukkah menorah like a trophy, confetti falling, inside a round badge with a royal blue background and silver stars"],
    1: ["spinning a giant blue-and-silver dreidel like a top champion, a rain of gold chocolate coins around, inside a round badge with a starry blue background"],
    2: ["happily holding a giant plate stacked high with golden potato latkes, giving a thumbs up, inside a round badge with a blue-and-white background"],
  },
};

/**
 * Kaborymas (5th annual, Kabir and Tory's Christmas party in NYC, December 4). No names on the
 * stickers; most are the guest alone, two are the guest with the hosts (the sleigh from the
 * invite, and the stockings).
 */
PARTY_EVENTS.kaborymas = {
  slug: "kaborymas",
  recap: {
    album: "/booth/album/kaborymas?o=455729a8-de6f-4c13-b516-b0080aed60d1",
  },
  name: "Kaborymas",
  free: true,
  collectGuest: true,
  when: "Friday, December 4",
  theme: "cozy Christmas: festive winter outfit in warm red and cream, a touch of holly",
  maxOrdersPerGuest: 999,
  look: {
    themeClass: "theme-carol",
    logo: "/events/kaborymas/logo.png",
    pill: "/events/kaborymas/handle-pill.png",
    // the Carol booth's trim, Santa, room and music: same Christmas story and games
    frame: "/events/carol/frame.png",
    hosts: [
      { name: "Kabir", img: "/events/kaborymas/host-kabir.webp", photo: "/api/images/photo-mxagehnz-9eda079e2503.jpg" },
      { name: "Tory", img: "/events/kaborymas/host-tory.webp", photo: "/api/images/photo-mxagehya-ffdd706d1de7.jpg" },
    ],
    cameo: { name: "Santa", img: "/events/carol/host-santa.webp", cut: "/events/carol/host-santa-cut.webp" },
    scene: "/events/carol/scene.webp",
    scenes: { street: "/events/carol/scene-street.webp", roof: "/events/carol/scene-roof.webp" },
    music: "/events/carol/music.mp3",
    decor: [
      ["/events/carol/decor/tree.webp", "/events/carol/decor/gifts.webp", "/events/carol/decor/ornaments.webp"],
      ["/events/carol/decor/wreath.webp", "/events/carol/decor/cookie.webp", "/events/carol/decor/holly.webp"],
      ["/events/carol/decor/merry.webp", "/events/carol/decor/canes.webp"],
      ["/events/carol/decor/canes.webp", "/events/carol/decor/holly.webp", "/events/carol/decor/gifts.webp"],
    ],
    emoji: "🎅",
    cheer: ["Merry", "Kaborymas!"],
  },
  // the Carol sheet and stickers, with Kabir and Tory as the hosts and no names on anything
  poses: [
    "riding a flying reindeer across a huge glowing full moon, waving, scarf flying, inside a round badge with a deep blue starry night-sky background",
    "popping out of a giant red Christmas stocking with a white fluffy cuff, arms up, inside a round badge with a warm cozy fireplace background",
    "their happy face peeking out of a shiny red glass Christmas ornament bauble with a gold cap and a ribbon bow on top",
  ],
  groups: [
    { with: "hosts", idea: "the guest in the middle of the two hosts, all three singing Christmas carols together holding lit candles and open songbooks, joyful, musical notes floating around them" },
    { with: "hosts", idea: "the guest and the two hosts each popping out of their own giant red Christmas stocking, three stockings hanging in a row on a fireplace mantel with garland, arms up, laughing" },
    { with: "cameo", idea: "the guest riding in Santa's red sleigh right next to Santa, both waving, presents piled behind them, flying over snowy rooftops past a huge full moon, inside a round badge with a starry night-sky background" },
  ],
  sheet: [3, 0, 1, 2, 4, 5],
  namePoses: [],
  poseAlts: {
    0: ["riding a flying reindeer over snowy rooftops at night, waving, scarf flying, inside a round badge with a starry sky and a big moon"],
    1: ["popping out of a giant green-and-red striped Christmas stocking hung on a mantel, arms up, inside a round badge with a glowing Christmas tree behind"],
    2: ["their happy face peeking out of a shiny gold glass Christmas ornament bauble with a red ribbon bow on top"],
  },
};

export const getPartyEvent = (slug: unknown): PartyEvent | null => (typeof slug === "string" && PARTY_EVENTS[slug]) || null;

/** The Milligan Merry Christmas Eggnog Extravaganza (Saturday, December 12): Toby and Alex's party, the Carol story and trim. */
PARTY_EVENTS.milligan = {
  slug: "milligan",
  name: "The Milligan Eggnog Extravaganza",
  free: true,
  collectGuest: true,
  when: "Saturday, December 12",
  theme: "elegant black-tie Christmas: a festive burgundy velvet and cream holiday outfit, a touch of holly",
  maxOrdersPerGuest: 999,
  look: {
    themeClass: "theme-carol",
    logo: "/api/images/sticker-mxdk6rkg-6ce7453f5632.png",
    pill: "/events/kaborymas/handle-pill.png",
    frame: "/events/carol/frame.png",
    hosts: [
      { name: "Toby", img: "/api/images/sticker-mxdkcvsy-06ef09cc7d01.png" },
      { name: "Alex", img: "/api/images/sticker-mxdkcwco-e49a288f7bd7.png" },
    ],
    cameo: { name: "Santa", img: "/events/carol/host-santa.webp", cut: "/events/carol/host-santa-cut.webp" },
    scene: "/events/carol/scene.webp",
    scenes: { street: "/events/carol/scene-street.webp", roof: "/events/carol/scene-roof.webp" },
    music: "/events/carol/music.mp3",
    decor: [
      ["/events/carol/decor/tree.webp", "/events/carol/decor/gifts.webp", "/events/carol/decor/ornaments.webp"],
      ["/events/carol/decor/wreath.webp", "/events/carol/decor/cookie.webp", "/events/carol/decor/holly.webp"],
      ["/events/carol/decor/merry.webp", "/events/carol/decor/canes.webp"],
      ["/events/carol/decor/canes.webp", "/events/carol/decor/holly.webp", "/events/carol/decor/gifts.webp"],
    ],
    emoji: "🥂",
    cheer: ["Cheers to the", "Milligans!"],
  },
  layout: "event19",
  poses: [
    "chugging a giant mug of eggnog, a big whipped-cream mustache, eyes wide and delighted. Just the character with their prop, full body, in their festive burgundy velvet party outfit: no background, no badge, no frame.",
    "hopelessly tangled in a string of glowing Christmas lights, a funny 'oops!' face. Just the character with their prop, full body, in their festive burgundy velvet party outfit: no background, no badge, no frame.",
    "wearing felt reindeer antlers and a red clown nose, cheeky grin, double thumbs up. Just the character with their prop, full body, in their festive burgundy velvet party outfit: no background, no badge, no frame.",
    "belting out a Christmas carol from a songbook, eyes squeezed shut, mouth wide open. Just the character with their prop, full body, in their festive burgundy velvet party outfit: no background, no badge, no frame.",
    "sneaking a gingerbread cookie behind their back with a guilty side-eye. Just the character with their prop, full body, in their festive burgundy velvet party outfit: no background, no badge, no frame.",
    "shaking a wrapped present next to their ear, squinting suspiciously. Just the character with their prop, full body, in their festive burgundy velvet party outfit: no background, no badge, no frame.",
    "doing a goofy happy dance while holding a giant candy cane. Just the character with their prop, full body, in their festive burgundy velvet party outfit: no background, no badge, no frame.",
    "puckering up for a kiss under a sprig of mistletoe, blushing. Just the character with their prop, full body, in their festive burgundy velvet party outfit: no background, no badge, no frame.",
    "snuggled in a cozy plaid blanket with a mug of cocoa, blissfully eyes closed. Just the character with their prop, full body, in their festive burgundy velvet party outfit: no background, no badge, no frame.",
    "jaw-dropped shocked face opening a present, gold sparkles bursting out. Just the character with their prop, full body, in their festive burgundy velvet party outfit: no background, no badge, no frame.",
  ],
  groups: [
    { with: "hosts", idea: "the guest in the middle of the two hosts, all three dressed up in festive burgundy velvet party clothes, clinking glasses of eggnog and laughing, full bodies, sparkles around them, no background" },
    { with: "hosts", idea: "the guest riding in Santa's red sleigh with the two hosts, all three waving and laughing, gift sacks behind them, inside a round badge with a starry night sky and snowy rooftops" },
  ],
  // after the logo and the hero: the guest with the hosts, 8 poses, the sleigh badge, 2 more poses
  sheet: [10, 0, 1, 2, 3, 4, 5, 6, 7, 11, 8, 9],
  namePoses: [],
  poseAlts: {
    4: ["caught red-handed stealing the last Christmas cookie from Santa's plate, crumbs everywhere, wide eyes. Just the character with their prop, full body, in their festive burgundy velvet party outfit: no background, no badge, no frame."],
    5: ["struggling to carry a wobbly tower of wrapped presents, tongue out in concentration. Just the character with their prop, full body, in their festive burgundy velvet party outfit: no background, no badge, no frame."],
    9: ["laughing so hard they're crying, clutching their belly, a glass of eggnog sloshing. Just the character with their prop, full body, in their festive burgundy velvet party outfit: no background, no badge, no frame."],
  },
};
