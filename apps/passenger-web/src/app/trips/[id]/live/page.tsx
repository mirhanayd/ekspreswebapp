import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CloudOff, Radio } from 'lucide-react';
import { ServerError, trackingService, type TrackingBootstrap } from '@ekspres/database';
import { LiveTracking } from '@/components/live/LiveTracking';
import { BackButton } from '@/components/nav/BackButton';
import { Notice } from '@/components/Notice';
import { RetryButton } from '@/components/RetryButton';
import { requireSession } from '@/lib/session';

export const metadata = { title: 'Canlı takip' };
export const dynamic = 'force-dynamic';

const REASONS: Record<string, { title: string; text: string }> = {
  TRIP_NOT_STARTED: {
    title: 'Canlı takip henüz açılmadı',
    text: 'Biniş başlayınca otobüsü buradan izleyebilirsin.',
  },
  TRIP_FINISHED: {
    title: 'Yolculuk tamamlandı',
    text: 'Sefer sona erdiği için canlı takip kapandı.',
  },
  TICKET_INACTIVE: {
    title: 'Bu bilet geçerli değil',
    text: 'İptal edilen biletlerde canlı takip açılmaz.',
  },
};

export default async function LiveTrackingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ticketId?: string }>;
}) {
  const [{ id }, { ticketId }] = await Promise.all([params, searchParams]);
  if (!ticketId) redirect('/tickets');
  const user = await requireSession(`/trips/${id}/live?ticketId=${encodeURIComponent(ticketId)}`);

  let bootstrap: TrackingBootstrap;
  try {
    bootstrap = await trackingService.getBootstrap(ticketId, user.id);
  } catch (error) {
    const refused = error instanceof ServerError;
    const { title, text } = refused
      ? (REASONS[error.code] ?? {
          title: 'Canlı takip kullanılamıyor',
          text: 'Bu bilet için canlı takip açılamadı.',
        })
      : {
          title: 'Canlı takip yüklenemedi',
          text: 'Bağlantıda bir sorun oldu, biraz sonra tekrar dene.',
        };
    return (
      <div className="flex min-h-[100dvh] flex-col gap-4 px-4 pt-3.5">
        <BackButton fallback={`/tickets/${ticketId}`} label="Bilete dön" />
        <Notice
          level="h1"
          alert={!refused}
          icon={refused ? Radio : CloudOff}
          title={title}
          text={text}
        >
          {refused ? (
            <Link
              href={`/tickets/${ticketId}`}
              data-nav="back"
              className="btn btn-brand h-12 text-base no-underline"
            >
              Bilete dön
            </Link>
          ) : (
            <RetryButton />
          )}
        </Notice>
      </div>
    );
  }

  return <LiveTracking bootstrap={bootstrap} />;
}
