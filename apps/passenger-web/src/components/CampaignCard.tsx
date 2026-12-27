import Link from 'next/link';
import type { Campaign } from '@/lib/campaigns';

/** Card colours per campaign: brand red, dark and white. `--accent` colours the reward figure. */
export const CAMPAIGN_TONES: Record<Campaign['artwork'], string> = {
  ticket: 'border-sk-brand bg-sk-brand text-white [--accent:#FFFFFF]',
  seats: 'border-sk-dark bg-sk-dark text-white [--accent:#FF8A80]',
  invite: 'border-sk-line bg-white text-sk-ink [--accent:#C8231B]',
};

/** The large campaign card: a link in the list, the heading of the campaign's own page. */
export function CampaignCard({
  campaign,
  linked = false,
}: {
  campaign: Campaign;
  linked?: boolean;
}) {
  const Title = linked ? 'h2' : 'h1';
  const className = `flex flex-col gap-3.5 rounded-[26px] border p-5 no-underline ${CAMPAIGN_TONES[campaign.artwork]}`;
  const content = (
    <>
      <span className="eyebrow !text-current opacity-90">{campaign.kicker}</span>
      <span className="flex items-end justify-between gap-3">
        <Title className="m-0 max-w-[200px] text-[21px] font-extrabold leading-tight">
          {campaign.title}
        </Title>
        <span className="flex flex-none flex-col items-end">
          <span className="num text-[40px] leading-none text-[var(--accent)] [font-stretch:122%]">
            {campaign.reward}
          </span>
          <span className="text-xs opacity-90">{campaign.rewardNote}</span>
        </span>
      </span>
      <p className="m-0 text-sm leading-[1.45] opacity-90">{campaign.summary}</p>
    </>
  );
  return linked ? (
    <Link href={`/kampanyalar/${campaign.slug}`} className={className}>
      {content}
    </Link>
  ) : (
    <div className={className}>{content}</div>
  );
}
