import type { CutName } from "@/components/home/cast";

/** What people make sheets for: the cards on the home page, and a page each at /for/<slug> (pets has its own page). */
export interface UseCase {
  slug: string;
  href: string;
  name: string;
  hook: string;
  title: string;
  blurb: string;
  /** a real sheet from our sheet maker: public/home/sheet-<id>.webp */
  sheet: string;
  sheetAlt: string;
  cast: [CutName, CutName];
  say: [string, string];
  /** the card's colour */
  bg: string;
  ideas: { title: string; text: string }[];
}

const page = (slug: string) => `/for/${slug}`;

export const USE_CASES: UseCase[] = [
  {
    slug: "gifts", href: page("gifts"), name: "Gifts", hook: "They'll never see it coming",
    title: "The gift nobody else is giving them", blurb: "Send us a photo of someone you love. We draw 12 cartoon stickers of them doing their favorite things, then print and mail the sheet.",
    sheet: "elders", sheetAlt: "A sheet of 12 stickers of two grandparents, titled Nana & Pop", cast: ["elders-hug", "elders-dance"], say: ["Aww, it's us!", "Best gift ever"], bg: "bg-bubble",
    ideas: [{ title: "Parents and grandparents", text: "Gardening, fishing, dancing in the kitchen. Tell us what they love." }, { title: "Your best friend", text: "Every inside joke, now a sticker." }, { title: "Just because", text: "It fits in a card. It ends up on their water bottle." }],
  },
  {
    slug: "pets", href: "/pets", name: "Pets", hook: "Sock thief? Sticker it.",
    title: "Your pet, forever cute", blurb: "Dogs, cats and everyone with paws.",
    sheet: "dog", sheetAlt: "A sheet of 12 stickers of a dachshund, titled Biscuit", cast: ["dog-sock", "dog-frisbee"], say: ["Not my sock", "Woof!"], bg: "bg-sky-brand",
    ideas: [],
  },
  {
    slug: "birthdays", href: page("birthdays"), name: "Birthdays", hook: "12 stickers of the birthday star",
    title: "Put the birthday star on everything", blurb: "Cake, balloons, confetti and them, 12 times. Stick them on the cards, the cups and the presents.",
    sheet: "jordan", sheetAlt: "A birthday sheet of 12 stickers, titled Jordan", cast: ["jordan-jump", "jordan-gift"], say: ["It's my day!", "For me?!"], bg: "bg-sunshine",
    ideas: [{ title: "Seal the presents", text: "Their face on the wrapping. Obviously." }, { title: "Party favors", text: "One sheet is 12 stickers to hand around." }, { title: "Milestones", text: "Put the big number, or the nickname, across the top." }],
  },
  {
    slug: "couples", href: page("couples"), name: "Couples", hook: "Cuter than your camera roll",
    title: "The two of you, times 12", blurb: "One photo of you both. Pick a trip, a memory or an inside joke and we draw you two living it.",
    sheet: "couple", sheetAlt: "A ski trip sheet of a couple, titled Maya & Jordan", cast: ["ski-hug", "ski-run"], say: ["Brrr. Cute.", "Race you!"], bg: "bg-blush",
    ideas: [{ title: "Anniversaries", text: "Relive the first date, as cartoons." }, { title: "Long distance", text: "Something to stick on the laptop until next time." }, { title: "Valentine's Day", text: "Flowers die. Stickers stick." }],
  },
  {
    slug: "weddings", href: page("weddings"), name: "Weddings", hook: "Say \"I do\" 12 different ways",
    title: "Your wedding, in stickers", blurb: "The dress, the first dance, the cake. Use them on invites, favors and thank-you cards.",
    sheet: "wedding", sheetAlt: "A wedding sheet of 12 stickers of a couple, titled Maya & Jordan", cast: ["wed-dance", "wed-bouquet"], say: ["Our song!", "Catch!"], bg: "bg-white",
    ideas: [{ title: "Save the dates", text: "Seal every envelope with the two of you." }, { title: "Favors", text: "A sheet at every table gets peeled before dessert." }, { title: "A booth at the reception", text: "We can bring the sticker booth and make every guest their own sheet." }],
  },
  {
    slug: "holidays", href: page("holidays"), name: "Holidays", hook: "Better than another mug",
    title: "Holiday cards, but make it you", blurb: "Matching sweaters, a tree, a sled. Your people in full holiday mode, ready for cards and gift tags.",
    sheet: "holiday", sheetAlt: "A Christmas sheet of 12 stickers of a couple, titled Merry Us", cast: ["xmas-sled", "xmas-tree"], say: ["Wheee!", "Taller!"], bg: "bg-sky-brand",
    ideas: [{ title: "Gift tags", text: "Everyone knows who it's from." }, { title: "Stocking stuffers", text: "Flat, light and all about them." }, { title: "Any holiday", text: "Halloween, Hanukkah, New Year. Say it and we draw it." }],
  },
  {
    slug: "teams", href: page("teams"), name: "Teams", hook: "Work besties, now official",
    title: "Swag your team will actually use", blurb: "Your people as cartoons on their laptops, instead of one more logo pen.",
    sheet: "team", sheetAlt: "An office sheet of 12 stickers of two coworkers, titled Dream Team", cast: ["team-five", "team-pizza"], say: ["Nailed it", "Pizza Friday!"], bg: "bg-sunshine",
    ideas: [{ title: "New hires", text: "A sheet of themselves on day one." }, { title: "Goodbyes", text: "Better than a card with 14 signatures." }, { title: "Offsites", text: "We can bring the booth, too." }],
  },
  {
    slug: "trips", href: page("trips"), name: "Trips", hook: "Souvenirs starring you",
    title: "The souvenir with you in it", blurb: "Surfing, sandcastles, a flamingo floatie. Even the things you only said you'd do.",
    sheet: "maya", sheetAlt: "A beach vacation sheet of 12 stickers, titled Maya", cast: ["maya-surf", "maya-float"], say: ["Cowabunga!", "Do not disturb"], bg: "bg-bubble",
    ideas: [{ title: "Girls' trips", text: "One sheet each, one group photo to start." }, { title: "Family vacations", text: "Everyone in the photo ends up on the sheet." }, { title: "Bucket lists", text: "Haven't been yet? Draw it anyway." }],
  },
];
