'use client';

import { useState, type CSSProperties, type ReactNode } from 'react';
import { logoSrc } from '@/lib/logo';

/**
 * A stock logo that gives way to `fallback` (usually the ticker's letters) when the stock has no icon or the
 * image can't be loaded. Some issuers list a logo address that doesn't serve one, and a broken-image glyph
 * in a ticker or list looks like a bug.
 */
export function LogoImg({ icon, fallback, className, style }: { icon: string | null | undefined; fallback: ReactNode; className?: string; style?: CSSProperties }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!icon || failed === icon) return <>{fallback}</>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={className} style={style} src={logoSrc(icon)} alt="" onError={() => setFailed(icon)} />;
}
