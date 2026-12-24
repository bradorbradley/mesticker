import Link from "next/link";
import { notFound } from "next/navigation";
import UsePage from "@/components/home/use-page";
import { USE_CASES } from "@/components/home/use-cases";

export const dynamicParams = false;
const own = USE_CASES.filter((u) => u.href.startsWith("/for/"));
export const generateStaticParams = () => own.map((u) => ({ use: u.slug }));

export async function generateMetadata({ params }: { params: Promise<{ use: string }> }) {
  const { use } = await params;
  const u = own.find((x) => x.slug === use) ?? own[0];
  return { title: `${u.name}: custom cartoon stickers · MeSticker`, description: u.blurb, openGraph: { title: u.title, description: u.blurb, images: ["/og-image.png"] } };
}

/** A page for each thing people make sheets for. */
export default async function Page({ params }: { params: Promise<{ use: string }> }) {
  const { use } = await params;
  if (!own.some((u) => u.slug === use)) notFound();
  return (
    <>
      <UsePage slug={use} />
      <nav aria-label="More ideas" className="mx-auto max-w-lg px-5 pt-14">
        <h2 className="font-display text-[26px] font-extrabold leading-none">More ideas</h2>
        <div className="mt-4 flex flex-wrap gap-2">
          {USE_CASES.filter((u) => u.slug !== use).map((u) => (
            <Link key={u.slug} href={u.href} className="ms-pill">{u.name}</Link>
          ))}
          <Link href="/events" className="ms-pill">Book your event</Link>
        </div>
      </nav>
    </>
  );
}
