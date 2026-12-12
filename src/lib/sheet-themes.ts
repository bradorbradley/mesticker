/**
 * Themed sticker sheets (/sheets): a theme sets the look of the whole sheet,
 * and the guest's keywords remix it. Each theme has 5 default poses; with
 * keywords, /api/sheets/plan rewrites them (and the hero outfit) to match.
 */

export interface SheetTheme {
  id: string;
  name: string;
  emoji: string;
  blurb: string;
  /** example sheet shown in the gallery */
  example: string;
  /** accent color for the card / chips */
  color: string;
  /** outfit + vibe for the hero sticker */
  look: string;
  /** five more stickers for the sheet */
  poses: string[];
  /** one-tap remix ideas */
  remixes: string[];
}

export const SHEET_THEMES: SheetTheme[] = [
  {
    id: "christmas",
    name: "Christmas",
    emoji: "🎄",
    blurb: "Santa hats, cocoa & mistletoe",
    example: "/sheets/christmas.webp",
    color: "#c62828",
    look: "wearing a cozy red-and-green Christmas sweater and a Santa hat, festive and cheerful",
    poses: [
      "holding a steaming mug of hot cocoa with marshmallows, cozy smile",
      "wrapped in glowing Christmas fairy lights, laughing",
      "holding a big wrapped present with a gold bow",
      "blowing a kiss under a sprig of mistletoe",
      "giving a thumbs up next to a small decorated Christmas tree",
    ],
    remixes: ["martini", "ugly sweater", "snow day", "reindeer antlers", "gingerbread"],
  },
  {
    id: "birthday",
    name: "Birthday",
    emoji: "🎂",
    blurb: "Cake, candles & confetti",
    example: "/sheets/birthday.webp",
    color: "#e91e63",
    look: "wearing a sparkly party hat, celebratory and excited",
    poses: [
      "blowing out candles on a big birthday cake",
      "popping a confetti cannon with confetti flying",
      "hugging a bunch of colorful balloons",
      "wearing a golden birthday crown and winking",
      "blowing a party noisemaker with cheeks puffed",
    ],
    remixes: ["30th", "princess", "retro 90s", "pool party", "champagne"],
  },
  {
    id: "girlsnight",
    name: "Girls' Night",
    emoji: "🍸",
    blurb: "Martinis, olives & sparkle",
    example: "/sheets/girlsnight.webp",
    color: "#8d6e2f",
    look: "wearing a chic black going-out outfit and gold earrings, glamorous",
    poses: [
      "clinking a martini glass with an olive, mid-cheers",
      "lounging on the rim of a giant martini glass",
      "holding an olive on a cocktail pick and winking",
      "wearing oversized sunglasses with a confident smirk",
      "blowing a kiss while holding a cocktail shaker",
    ],
    remixes: ["espresso martini", "Christmas", "disco", "wine night", "pink"],
  },
  {
    id: "bachelorette",
    name: "Bachelorette",
    emoji: "👰",
    blurb: "Veils, champagne & disco",
    example: "/sheets/bachelorette.webp",
    color: "#ec407a",
    look: "wearing a white veil and a pink 'bride' style sash outfit, joyful",
    poses: [
      "popping a bottle of champagne with bubbles spraying",
      "dancing under a sparkly disco ball",
      "wearing heart-shaped sunglasses and laughing",
      "showing off a sparkling engagement ring",
      "cheering with arms up holding a champagne flute",
    ],
    remixes: ["Nashville", "cowgirl", "beach", "Vegas", "disco"],
  },
  {
    id: "nye",
    name: "New Year's",
    emoji: "🥂",
    blurb: "Champagne, sparklers & midnight",
    example: "/sheets/nye.webp",
    color: "#b8860b",
    look: "dressed up in sparkly black-and-gold party clothes, celebratory",
    poses: [
      "popping champagne with golden bubbles",
      "waving a lit sparkler",
      "blowing a party horn in a shiny party hat",
      "jumping in a shower of gold confetti",
      "toasting with a champagne flute at midnight",
    ],
    remixes: ["disco", "glitter", "masquerade", "cozy at home", "Times Square"],
  },
  {
    id: "gameday",
    name: "Game Day",
    emoji: "🏈",
    blurb: "Foam fingers & nachos",
    example: "/sheets/gameday.webp",
    color: "#2e7d32",
    look: "wearing a sports jersey and a cap, hyped fan energy",
    poses: [
      "cheering with a giant foam finger",
      "eating a huge plate of loaded nachos",
      "spiking a football in a touchdown celebration",
      "yelling with face paint on the cheeks",
      "holding a big shiny trophy overhead",
    ],
    remixes: ["basketball", "soccer", "tailgate", "Super Bowl", "baseball"],
  },
  {
    id: "wedding",
    name: "Wedding",
    emoji: "💍",
    blurb: "Bouquets, cake & first dance",
    example: "/sheets/wedding.webp",
    color: "#6b8f71",
    look: "dressed in elegant wedding attire, romantic and happy",
    poses: [
      "holding a bouquet of white flowers and smiling",
      "cutting a tiered wedding cake",
      "dancing a first dance with a twirl",
      "toasting with a glass of champagne",
      "holding up a hand with a wedding ring and beaming",
    ],
    remixes: ["guest", "rustic", "beach", "black tie", "honeymoon"],
  },
  {
    id: "halloween",
    name: "Halloween",
    emoji: "🎃",
    blurb: "Witches, pumpkins & candy",
    example: "/sheets/halloween.webp",
    color: "#e65100",
    look: "wearing a witch hat and a spooky-cute costume",
    poses: [
      "flying on a broomstick with a big grin",
      "in a vampire cape showing little fangs",
      "carving a jack-o'-lantern pumpkin",
      "holding a trick-or-treat bag full of candy",
      "peeking out from under a cute ghost sheet",
    ],
    remixes: ["vampire", "zombie", "cute ghost", "haunted house", "black cat"],
  },
];

export const findSheetTheme = (id: string | undefined) => SHEET_THEMES.find((t) => t.id === id);

/** A blank-canvas theme for "just type what you want". */
export const CUSTOM_THEME: SheetTheme = {
  id: "custom",
  name: "Your idea",
  emoji: "✨",
  blurb: "Describe it",
  example: "",
  color: "#7c4dff",
  look: "dressed to match the theme",
  poses: [
    "big happy laugh with a thumbs up",
    "waving hello with a bright smile",
    "striking a confident pose with hands on hips",
    "blowing a kiss",
    "jumping for joy",
  ],
  remixes: [],
};
