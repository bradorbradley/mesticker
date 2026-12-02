import { neon } from "@neondatabase/serverless";

/**
 * The database is paused (the free Neon project ran out of quota). While paused, everything that
 * would use it falls back to memory: the booth still makes cartoons and sticker sheets, but guest
 * sign-ups, orders and images aren't kept and the print queue doesn't reach the laptop.
 * To turn it back on: set DATABASE_ON=1 in Vercel (or flip this to false).
 */
const DB_PAUSED = true;
export const dbOn = () => !!process.env.DATABASE_URL && (!DB_PAUSED || process.env.DATABASE_ON === "1");

export function getDb() {
  const url = dbOn() ? process.env.DATABASE_URL : undefined;
  if (!url) throw new Error("DATABASE_URL environment variable is not set");
  return neon(url);
}
