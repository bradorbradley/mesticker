import LegalPage from "@/components/legal/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata = { title: "Delete Your Data · MeSticker", description: "How to have your photos, stickers and details deleted." };

const mail = <a href={`mailto:${LEGAL.email}?subject=Delete%20my%20data`} className="font-semibold text-primary">{LEGAL.email}</a>;

/** Meta asks for this address in the app's settings ("User data deletion"). */
export default function DataDeletionPage() {
  return (
    <LegalPage
      title="Delete Your Data"
      intro={<p>You can have your photos, stickers and details deleted at any time. You don&apos;t need to give a reason.</p>}
      sections={[
        {
          id: "how",
          title: "How to ask",
          body: (
            <ul>
              <li><b>On Instagram:</b> send us the message &quot;delete my data&quot; in the same chat.</li>
              <li><b>By email:</b> write to {mail} with the subject &quot;Delete my data&quot;. Tell us the email address or Instagram username you used.</li>
            </ul>
          ),
        },
        {
          id: "what",
          title: "What we delete",
          body: (
            <>
              <p>Your photos, your stickers and sheets, your name and contact details, and the link between your Instagram account and your stickers. We do it within 30 days and tell you when it&apos;s done.</p>
              <p>If you bought something, we keep the payment and order record as long as tax and accounting rules require. Messages in your own Instagram inbox are yours to delete in Instagram.</p>
            </>
          ),
        },
      ]}
    />
  );
}
