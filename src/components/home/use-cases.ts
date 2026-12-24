import type { CutName } from "@/components/home/cast";

/** What people make sheets for: the cards on the home page, and a page each at /for/<slug> (pets has its own page). Each shows a different style. */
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
  /** the look that sheet is in (src/lib/looks.ts), so they can try the same one */
  look: string;
  cast: [CutName, CutName];
  say: [string, string];
  /** the card's colour */
  bg: string;
  ideas: { title: string; text: string }[];
}

const page = (slug: string) => `/for/${slug}`;

export const USE_CASES: UseCase[] = [
  {
    slug: "gifts", href: page("gifts"), name: "Gifts", hook: "Grandma, but a rock legend",
    title: "The gift nobody else is giving them", blurb: "Add a photo of someone you love and turn them into 12 stickers. We print the sheet and mail it.",
    sheet: "groovy", sheetAlt: "A 1970s rock sheet of 12 stickers of two grandparents, titled Nana & Pop", look: "retro", cast: ["groovy-moto", "groovy-drums"], say: ["Hop on!", "And a one, two…"], bg: "bg-bubble",
    ideas: [{ title: "Parents and grandparents", text: "Rock stars, gardeners, bingo champions. You know them best." }, { title: "Your best friend", text: "Every inside joke, now a sticker." }, { title: "Just because", text: "It fits in a card. It ends up on their water bottle." }],
  },
  {
    slug: "pets", href: "/pets", name: "Pets", hook: "Finally, the respect they demand",
    title: "Your pet, forever cute", blurb: "Dogs, cats and everyone with paws.",
    sheet: "king", sheetAlt: "A royal sheet of 12 stickers of a dachshund with a crown, titled King Biscuit", look: "royal", cast: ["king-throne", "king-feast"], say: ["You may pet me", "More snacks"], bg: "bg-sky-brand",
    ideas: [],
  },
  {
    slug: "birthdays", href: page("birthdays"), name: "Birthdays", hook: "The birthday kid saves the day",
    title: "Make the birthday kid the superhero", blurb: "Cake, balloons, a cape and them, 12 times. Stick them on the cards, the cups and the presents.",
    sheet: "sofia", sheetAlt: "A superhero birthday sheet of 12 stickers of a little girl, titled Super Sofia", look: "birthday-hero", cast: ["sofia-fly", "sofia-cake"], say: ["To the cake!", "All mine!"], bg: "bg-sunshine",
    ideas: [{ title: "Seal the presents", text: "Their face on the wrapping. Obviously." }, { title: "Party favors", text: "One sheet is 12 stickers to hand around." }, { title: "Grown-ups too", text: "Put the big number, or the nickname, across the top." }],
  },
  {
    slug: "couples", href: page("couples"), name: "Couples", hook: "You two, Simpsons style",
    title: "The two of you, times 12", blurb: "One photo of you both, any style you like. This one is Simpsons style.",
    sheet: "duo", sheetAlt: "A Simpsons style sheet of 12 stickers of a couple, titled Min & Rafa", look: "yellow", cast: ["duo-wave", "duo-leaves"], say: ["That's us!", "Crunchy!"], bg: "bg-blush",
    ideas: [{ title: "Anniversaries", text: "Relive the first date, as cartoons." }, { title: "Long distance", text: "Something to stick on the laptop until next time." }, { title: "Valentine's Day", text: "Flowers die. Stickers stick." }],
  },
  {
    slug: "weddings", href: page("weddings"), name: "Weddings", hook: "Every outfit, every detail",
    title: "Your wedding, in stickers", blurb: "The outfits, the first dance, the jewelry, all of it. Use them on invites, favors and thank-you cards.",
    sheet: "indian", sheetAlt: "An Indian wedding sheet of 12 stickers of a bride and groom, titled Priya & Dev", look: "default", cast: ["ind-dance", "ind-wave"], say: ["Our song!", "We did it!"], bg: "bg-white",
    ideas: [{ title: "Save the dates", text: "Seal every envelope with the two of you." }, { title: "Favors", text: "A sheet at every table gets peeled before dessert." }, { title: "A booth at the reception", text: "We can bring the sticker booth and make every guest their own sheet." }],
  },
  {
    slug: "holidays", href: page("holidays"), name: "Holidays", hook: "The whole family, extra cute",
    title: "Holiday cards, but make it you", blurb: "The whole crew in matching sweaters, chibi style. Ready for cards and gift tags.",
    sheet: "family", sheetAlt: "A chibi holiday sheet of 12 stickers of a family of four, titled The Brooks", look: "chibi", cast: ["fam-box", "fam-lights"], say: ["Surprise!", "We're tangled"], bg: "bg-sky-brand",
    ideas: [{ title: "Gift tags", text: "Everyone knows who it's from." }, { title: "Stocking stuffers", text: "Flat, light and all about them." }, { title: "Any holiday", text: "Halloween, Hanukkah, Diwali, Eid, New Year. Name it and we make it." }],
  },
  {
    slug: "teams", href: page("teams"), name: "Teams", hook: "Your team, on the moon",
    title: "Swag your team will actually use", blurb: "Turn the whole team into a space crew, a rock band or anything else. Way better than one more logo pen.",
    sheet: "crew", sheetAlt: "A space crew sheet of 12 stickers of four coworkers, titled Launch Team", look: "space-crew", cast: ["crew-rover", "crew-five"], say: ["Nice wheels!", "Nailed it"], bg: "bg-sunshine",
    ideas: [{ title: "New hires", text: "A sheet of themselves on day one." }, { title: "Goodbyes", text: "Better than a card with 14 signatures." }, { title: "Offsites", text: "We can bring the booth, too." }],
  },
  {
    slug: "trips", href: page("trips"), name: "Trips", hook: "Even the ones you only talk about",
    title: "The souvenir with you in it", blurb: "Safaris, beaches, ski weekends. Even the things you only said you'd do.",
    sheet: "gals", sheetAlt: "A safari sheet of 12 stickers of three friends in their sixties, titled Wild Ones", look: "safari", cast: ["gals-jeep", "gals-jump"], say: ["Who's driving?", "Best trip ever"], bg: "bg-bubble",
    ideas: [{ title: "Girls' trips", text: "One group photo and everyone is on the sheet." }, { title: "Family vacations", text: "The memories, minus the airport." }, { title: "Bucket lists", text: "Haven't been yet? Make it anyway." }],
  },
];
