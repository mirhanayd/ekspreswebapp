import type { AuditEntry } from '@/lib/admin-types';
import { auditDetails } from '@/lib/audit-text';

export function AuditDetails({ entry }: { entry: AuditEntry }) {
  const lines = auditDetails(entry);
  if (!lines.length) return null;
  return (
    <ul className="mt-0.5 space-y-0.5 text-xs text-adm-muted">
      {lines.map((line) => (
        <li key={line} className="break-words">
          {line}
        </li>
      ))}
    </ul>
  );
}
