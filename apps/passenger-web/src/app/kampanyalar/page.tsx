import Link from 'next/link';
import { Gift } from 'lucide-react';
import { CampaignCard } from '@/components/CampaignCard';
import { Notice } from '@/components/Notice';
import { CAMPAIGN_NOTICE, campaignValidUntil, runningCampaigns } from '@/lib/campaigns';

export const metadata = { title: 'Kampanyalar' };
/** Campaigns end by date, so the list is never frozen into the build. */
export const dynamic = 'force-dynamic';

export default function CampaignsPage() {
  const campaigns = runningCampaigns();
  if (!campaigns.length) {
    return (
      <div className="screen-tab flex flex-col gap-4 px-4 pt-[18px]">
        <h1 className="h1 mx-1 mt-2">Kampanyalar</h1>
        <Notice
          icon={Gift}
          title="Şu anda kampanya yok"
          text="Yeni kampanyalar başlayınca burada görünür."
        >
          <Link href="/" className="btn btn-brand h-12 text-base no-underline">
            Sefer ara
          </Link>
        </Notice>
      </div>
    );
  }
  return (
    <div className="screen-tab flex flex-col gap-3.5 px-4 pt-[18px]">
      <div className="mx-1 mb-0.5 mt-2 flex flex-col gap-1">
        <h1 className="h1">Kampanyalar</h1>
        <span className="text-sm text-sk-ink2">
          Mobil uygulamaya özel · {campaignValidUntil} tarihine kadar
        </span>
      </div>
      {campaigns.map((campaign, index) => (
        <div key={campaign.slug} className="rise" style={{ '--i': index } as React.CSSProperties}>
          <CampaignCard campaign={campaign} linked />
        </div>
      ))}
      <p className="mx-1 mb-0 mt-1 text-[13px] leading-snug text-sk-ink2">
        Tüm kampanyalar yalnızca mobil uygulama üzerinden yapılan alışverişleri kapsar ve birbiriyle
        birleştirilemez. {CAMPAIGN_NOTICE}
      </p>
    </div>
  );
}
