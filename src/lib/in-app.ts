/** Browsers inside other apps (Instagram, Facebook, TikTok…). Google refuses to sign anyone in there. */
export const isInApp = (ua: string) => /Instagram|FBAN|FBAV|FB_IAB|Messenger|musical_ly|Bytedance|TikTok|Snapchat|LinkedInApp|Pinterest\/|; wv\)/i.test(ua);
