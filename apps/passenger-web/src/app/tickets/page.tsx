import { CloudOff } from 'lucide-react';
import { ticketPhase, ticketService } from '@ekspres/database';
import { Notice } from '@/components/Notice';
import { RetryButton } from '@/components/RetryButton';
import { SaveTickets } from '@/components/ticket/SaveTickets';
import { TicketsList } from '@/components/ticket/TicketsList';
import { requireSession } from '@/lib/session';
import { listedTicket, savedTicket, splitWallet } from '@/lib/ticket-view';

export const metadata = { title: 'Biletlerim' };
export const dynamic = 'force-dynamic';

export default async function MyTicketsPage() {
  const user = await requireSession('/tickets');
  const wallet = await ticketService.getMyTickets(user.id).catch(() => null);
  const lists = wallet && splitWallet(wallet);
  type Ticket = NonNullable<typeof wallet>['active'][number];
  const listed = (ticket: Ticket) => listedTicket(ticket, ticketPhase(ticket));

  return (
    <div className="screen-tab flex flex-col gap-4 px-4 pt-[18px]">
      <h1 className="h1 mx-1 mt-2">Biletlerim</h1>
      {wallet && lists ? (
        <>
          <SaveTickets tickets={wallet.active.map(savedTicket)} />
          <TicketsList coming={lists.coming.map(listed)} over={lists.over.map(listed)} />
        </>
      ) : (
        <Notice
          icon={CloudOff}
          alert
          title="Biletlerin yüklenemedi"
          text="Biletlerin hesabında duruyor. Bağlantıda bir sorun oldu, biraz sonra tekrar dene."
        >
          <RetryButton />
        </Notice>
      )}
    </div>
  );
}
