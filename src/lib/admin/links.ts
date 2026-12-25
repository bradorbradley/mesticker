/** Where the owner's other dashboards are. Addresses only: no keys, no private links. */
const VERCEL = "https://vercel.com/bradley-freemans-projects-5cca519f/mesticker-main";
export const REPO = "bradorbradley/mesticker";
export const POSTHOG_PROJECT = "242333";

export const LINKS = {
  openai: "https://platform.openai.com/settings/organization/billing/overview",
  google: "https://aistudio.google.com/billing",
  eleven: "https://elevenlabs.io/app/subscription",
  fal: "https://fal.ai/dashboard/billing",
  removebg: "https://www.remove.bg/dashboard#api-usage",
  stripe: "https://dashboard.stripe.com/payments",
  stripeBalance: "https://dashboard.stripe.com/balance/overview",
  posthog: `https://us.posthog.com/project/${POSTHOG_PROJECT}/web`,
  posthogKey: "https://us.posthog.com/settings/user-api-keys",
  vercel: VERCEL,
  vercelLogs: `${VERCEL}/logs`,
  vercelDeploys: `${VERCEL}/deployments`,
  vercelKeys: `${VERCEL}/settings/environment-variables`,
  claude: "https://claude.ai/code",
  github: `https://github.com/${REPO}/pulls`,
  resend: "https://resend.com/emails",
  instagram: "https://www.instagram.com/direct/inbox/",
} as const;
