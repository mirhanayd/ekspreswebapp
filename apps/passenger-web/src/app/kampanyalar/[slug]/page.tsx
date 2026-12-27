import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowRight, Check, Info } from 'lucide-react';
import { CampaignCard } from '@/components/CampaignCard';
import { BackButton } from '@/components/nav/BackButton';
import { CAMPAIGN_NOTICE, campaignValidUntil, findCampaign } from '@/lib/campaigns';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return { title: findCampaign(slug)?.title ?? 'Kampanya' };
}

export default async function CampaignDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const campaign = findCampaign(slug);
  if (!campaign) notFound();

  return (
    <div className="flex min-h-[100dvh] flex-col gap-3.5 px-4 pb-8 pt-3.5">
      <header className="flex items-center gap-3">
        <BackButton fallback="/kampanyalar" label="Kampanyalara dön" />
        <span className="text-lg font-extrabold">Kampanya</span>
      </header>

      <CampaignCard campaign={campaign} />

      <p className="m-0 flex gap-3 rounded-[22px] bg-[#E9E9E5] px-4 py-3.5 text-sm leading-snug text-[#3F434B]">
        <Info size={18} aria-hidden className="mt-px flex-none" />
        {CAMPAIGN_NOTICE}
      </p>

      <section className="surface p-5" aria-labelledby="nasil">
        <h2 id="nasil" className="m-0 text-lg font-extrabold">
          Nasıl yararlanılır?
        </h2>
        <ol className="m-0 mt-4 flex list-none flex-col gap-3 p-0">
          {campaign.howItWorks.map((step, index) => (
            <li key={step} className="flex gap-3">
              <span className="num-md grid h-6 w-6 flex-none place-items-center rounded-full bg-sk-brand text-[11px] text-white">
                {index + 1}
              </span>
              <span className="text-[15px] leading-6 text-[#3F434B]">{step}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="surface p-5" aria-labelledby="kosullar">
        <h2 id="kosullar" className="m-0 text-lg font-extrabold">
          Şartlar ve koşullar
        </h2>
        <ul className="m-0 mt-4 flex list-none flex-col gap-3 p-0">
          {campaign.terms.map((term) => (
            <li key={term} className="flex gap-3">
              <Check size={16} aria-hidden className="mt-1 flex-none text-sk-brand" />
              <span className="text-[13px] leading-6 text-sk-ink2">{term}</span>
            </li>
          ))}
        </ul>
        <p className="m-0 mt-5 border-t border-sk-hair pt-4 text-[13px] leading-5 text-sk-ink3">
          Kampanya {campaignValidUntil} tarihine kadar geçerlidir. İndirimler yalnızca bilet
          bedeline uygulanır ve nakde çevrilemez.
        </p>
      </section>

      <Link href="/" className="btn btn-brand no-underline">
        Sefer ara
        <ArrowRight size={18} strokeWidth={2.4} aria-hidden />
      </Link>
    </div>
  );
}
