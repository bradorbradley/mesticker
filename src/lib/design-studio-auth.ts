import { meKey, orderFromKey } from "@/lib/me-link";

/** The design studio's private link key (owner only). */
export const DESIGN_ID = "design-studio-owner";
export const designKey = () => meKey(DESIGN_ID);
export const designAuthorized = (k: unknown) => orderFromKey(k) === DESIGN_ID;
