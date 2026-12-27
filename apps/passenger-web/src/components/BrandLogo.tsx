import Image from 'next/image';

/**
 * Company wordmark. The asset is trimmed and knocked out to alpha, so it sits
 * directly on any surface; `tone="light"` adds a soft halo for dark chrome.
 */
export function BrandMark({
  className = 'w-32',
  tone = 'dark',
  priority = false,
}: {
  className?: string;
  tone?: 'dark' | 'light';
  priority?: boolean;
}) {
  return (
    <Image
      src="/brand/logo.png"
      alt="Siirt Kurtalan Ekspres"
      width={900}
      height={244}
      priority={priority}
      className={`h-auto ${className} ${tone === 'light' ? 'brightness-0 invert' : ''}`}
    />
  );
}
