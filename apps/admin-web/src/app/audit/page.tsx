import Link from 'next/link';
import { AuditDetails } from '@/components/AuditDetails';
import {
  Card,
  EmptyRow,
  PageHeader,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui';
import type { AuditEntry } from '@/lib/admin-types';
import { auditTitle } from '@/lib/audit-text';
import { adminApiJson } from '@/lib/server-api';
import { formatDayTime } from '@/lib/trip-status';

export const metadata = { title: 'İşlem geçmişi' };

/** What was changed; a trip leads to its panel. */
function Subject({ entry }: { entry: AuditEntry }) {
  if (!entry.departureTime) return <>{entry.subject}</>;
  return (
    <Link href={`/operations/trips?trip=${entry.entityId}`} className="ops-link">
      {entry.subject} · {formatDayTime(entry.departureTime)}
    </Link>
  );
}

export default async function AuditPage() {
  const entries = await adminApiJson<AuditEntry[]>('/admin/audit');

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Sistem"
        title="İşlem geçmişi"
        description="Yöneticilerin yaptığı son 100 değişiklik. Kayıtlar buradan silinemez."
      />
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Zaman</TableHead>
              <TableHead>İşlem</TableHead>
              <TableHead className="hidden lg:table-cell">Konu</TableHead>
              <TableHead className="hidden lg:table-cell">Yönetici</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((entry) => (
              <TableRow key={entry.id}>
                <TableCell className="align-top text-adm-muted">
                  <p className="whitespace-nowrap">{formatDayTime(entry.createdAt)}</p>
                  <p className="mt-0.5 text-xs lg:hidden">{entry.actor}</p>
                </TableCell>
                <TableCell className="align-top">
                  <p className="font-medium">{auditTitle(entry)}</p>
                  <p className="mt-0.5 lg:hidden">
                    <Subject entry={entry} />
                  </p>
                  <AuditDetails entry={entry} />
                </TableCell>
                <TableCell className="hidden align-top lg:table-cell">
                  <Subject entry={entry} />
                </TableCell>
                <TableCell className="hidden whitespace-nowrap align-top lg:table-cell">
                  {entry.actor}
                </TableCell>
              </TableRow>
            ))}
            {!entries.length ? (
              <EmptyRow colSpan={4}>Henüz kayıtlı bir değişiklik yok.</EmptyRow>
            ) : null}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
