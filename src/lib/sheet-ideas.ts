/**
 * What one sticker shows, as text on the sheet: the moment, and (when it isn't the sheet's shared outfit)
 * the clothes for just this sticker behind it.
 */
const WEARING = " WEARING: ";
export const splitIdea = (idea: string): { moment: string; wearing: string | null } => {
  const at = idea.indexOf(WEARING);
  return at < 0 ? { moment: idea, wearing: null } : { moment: idea.slice(0, at), wearing: idea.slice(at + WEARING.length).trim() || null };
};
export const joinIdea = (moment: string, wearing: string | null | undefined) => (wearing ? `${splitIdea(moment).moment}${WEARING}${wearing}` : moment);
