import Link from 'next/link';
import { ArrowRight, CircleX, Ticket } from 'lucide-react';
import { ticketPhase, ticketService, trackingService, transportService } from '@ekspres/database';
import { BrandMark } from '@/components/BrandLogo';
import { CAMPAIGN_TONES } from '@/components/CampaignCard';
import { JourneyCard } from '@/components/home/JourneyCard';
import { LiveJourneyCard } from '@/components/home/LiveJourneyCard';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import { SaveTickets } from '@/components/ticket/SaveTickets';
import { runningCampaigns } from '@/lib/campaigns';
import { getSessionUser } from '@/lib/session';
import { listedTicket, savedTicket, splitWallet, type ListedTicket } from '@/lib/ticket-view';

export const dynamic = 'force-dynamic';

/**
 * The journeys that matter now: the bus on the road or else the next departure, and below it any
 * cancelled trip that has not been due yet, because the passenger may not have heard of it.
 */
async function loadJourneys(userId: string | undefined) {
  if (!userId) return null;
  try {
    const wallet = await ticketService.getMyTickets(userId);
    const live = wallet.active.find((ticket) => ticketPhase(ticket) === 'live');
    const cancelled = splitWallet(wallet).coming.filter(
      (ticket) => ticketPhase(ticket) === 'cancelled',
    );
    return {
      saved: wallet.active.map(savedTicket),
      tickets: [live ?? wallet.active[0], ...cancelled.slice(0, 2)].flatMap((ticket) =>
        ticket ? [listedTicket(ticket, ticketPhase(ticket))] : [],
      ),
      // Without the route the plain card still leads to the ticket.
      bootstrap: live && (await trackingService.getBootstrap(live.id, userId).catch(() => null)),
    };
  } catch {
    return null;
  }
}

/**
 * Home: dark header with the search card overlapping it, the passenger's live
 * journey, and the campaigns from `lib/campaigns.ts`.
 */
export default async function Home() {
  const user = await getSessionUser();
  const [locations, routes, journeys] = await Promise.all([
    transportService.getLocations().catch(() => []),
    transportService.getRouteOptions().catch(() => []),
    loadJourneys(user?.id),
  ]);
  const campaigns = runningCampaigns();

  return (
    <div className="screen-tab">
      <header className="relative h-[290px] overflow-hidden rounded-b-[34px] bg-sk-dark px-5 pt-4">
        <svg
          width="390"
          height="290"
          viewBox="0 0 390 290"
          aria-hidden
          className="absolute left-0 top-0"
        >
          <path
            d="M-20 250C80 230 160 170 250 150C320 134 360 90 410 40"
            fill="none"
            stroke="#26282E"
            strokeWidth="2"
          />
          <path
            d="M-20 276C90 256 170 198 262 178C332 162 372 120 422 70"
            fill="none"
            stroke="#26282E"
            strokeWidth="2"
            strokeDasharray="2 9"
            strokeLinecap="round"
          />
          <circle cx="250" cy="150" r="5" fill="#16171B" stroke="#3C3E45" strokeWidth="2" />
          <circle cx="352" cy="96" r="5" fill="#16171B" stroke="#3C3E45" strokeWidth="2" />
          <circle cx="120" cy="214" r="5" fill="#16171B" stroke="#3C3E45" strokeWidth="2" />
        </svg>
        <div className="relative flex h-11 items-center justify-between">
          <BrandMark tone="light" className="w-[124px]" priority />
          <NotificationBell />
        </div>
        <p className="relative m-0 mt-[22px] text-[15px] text-sk-mute">
          {user ? `Merhaba ${user.firstName}` : 'Merhaba'}
        </p>
        <h1 className="relative m-0 mt-1.5 text-[32px] font-extrabold leading-[1.04] tracking-[-0.02em] text-white [font-stretch:112%]">
          Nereye
          <br />
          gidiyorsun?
        </h1>
      </header>

      <JourneyCard locations={locations.map(({ id, name }) => ({ id, name }))} routes={routes} />

      {journeys ? <SaveTickets tickets={journeys.saved} /> : null}
      {journeys?.tickets.length ? (
        <section className="flex flex-col gap-2.5 px-4 pt-[22px]" aria-label="Yolculuğun">
          <h2 className="m-0 mx-1 text-lg font-extrabold">Yolculuğun</h2>
          {journeys.tickets.map((ticket) =>
            journeys.bootstrap?.ticketId === ticket.id ? (
              <LiveJourneyCard key={ticket.id} ticket={ticket} bootstrap={journeys.bootstrap} />
            ) : (
              <NextJourney key={ticket.id} ticket={ticket} />
            ),
          )}
        </section>
      ) : null}

      {campaigns.length ? (
        <section className="pt-6" aria-label="Kampanyalar">
          <div className="flex items-center justify-between px-5">
            <h2 className="m-0 text-lg font-extrabold">Kampanyalar</h2>
            <Link
              href="/kampanyalar"
              className="flex h-11 items-center px-1 text-sm font-extrabold text-sk-brandInk no-underline"
            >
              Tümü
            </Link>
          </div>
          <div className="scroll-x px-5 pb-1.5 pt-1">
            {campaigns.map((campaign) => (
              <Link
                key={campaign.slug}
                href={`/kampanyalar/${campaign.slug}`}
                className={`relative flex h-[150px] w-[252px] flex-none snap-start flex-col justify-between overflow-hidden rounded-3xl border p-4 no-underline ${CAMPAIGN_TONES[campaign.artwork]}`}
              >
                <span className="flex flex-col gap-1.5">
                  <span className="eyebrow !text-current opacity-90">{campaign.kicker}</span>
                  <span className="max-w-[170px] text-base font-extrabold leading-tight">
                    {campaign.title}
                  </span>
                </span>
                <span className="flex items-baseline gap-1.5">
                  <span className="num text-[34px] leading-none text-[var(--accent)]">
                    {campaign.reward}
                  </span>
                  <span className="text-xs opacity-90">{campaign.rewardNote}</span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function NextJourney({ ticket }: { ticket: ListedTicket }) {
  const cancelled = ticket.phase === 'cancelled';
  const Icon = cancelled ? CircleX : Ticket;
  return (
    <Link
      href={`/tickets/${ticket.id}`}
      className="flex items-center gap-3 rounded-3xl border border-sk-line bg-white p-4 text-inherit no-underline"
    >
      <span className="grid h-11 w-11 flex-none place-items-center rounded-[14px] bg-sk-tint text-sk-brand">
        <Icon size={20} aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={`eyebrow ${cancelled ? '!text-sk-brandInk' : ''}`}>
          {ticket.status ?? 'Yaklaşan yolculuğun'}
        </span>
        <span className="truncate text-base font-extrabold">{ticket.route}</span>
        <span className="text-[13px] text-sk-ink2">
          {ticket.day} {ticket.departure} · Koltuk {ticket.seatNo}
        </span>
      </span>
      <ArrowRight size={18} aria-hidden className="flex-none text-sk-ink3" />
    </Link>
  );
}
