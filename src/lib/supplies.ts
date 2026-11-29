/**
 * Paper and ink on the PixCut S1, for the admin page's counters and the health check.
 * The printer doesn't report either, so the admin page counts them: set when you load or
 * swap, one less of each for every sheet it prints.
 */
/** Sheets one load of the paper tray holds. */
export const SHEETS_PER_LOAD = 18;
/** Prints one ink cartridge gives, roughly. */
export const PRINTS_PER_INK = 36;
/** At or below this the admin page and the health check call it low. */
export const LOW_SUPPLY = 3;
