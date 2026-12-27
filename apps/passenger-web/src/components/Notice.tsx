import type { LucideIcon } from 'lucide-react';

/** The card shown where a list or a page has nothing to show: what happened and what to do next. */
export function Notice({
  icon: Icon,
  title,
  text,
  level: Title = 'h2',
  alert = false,
  children,
}: {
  icon: LucideIcon;
  title: string;
  text?: React.ReactNode;
  level?: 'h1' | 'h2';
  /** Something went wrong, so screen readers announce it. */
  alert?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div
      role={alert ? 'alert' : undefined}
      className="surface flex flex-col items-center gap-2 px-6 py-10 text-center"
    >
      <span className="grid h-14 w-14 place-items-center rounded-full bg-sk-bg text-sk-ink3">
        <Icon size={26} aria-hidden />
      </span>
      <Title className="m-0 text-lg font-extrabold">{title}</Title>
      {text ? (
        <p className="m-0 max-w-[280px] text-sm leading-relaxed text-sk-ink2">{text}</p>
      ) : null}
      {children ? <div className="mt-3 flex flex-col items-center gap-2">{children}</div> : null}
    </div>
  );
}
