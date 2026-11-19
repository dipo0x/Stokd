'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

import { setAskOpen } from '@/components/AskPanel';

/** Ask Stokd lives in the panel on every page now; old links to /ask open it and land on the dashboard. */
export default function AskPage() {
  const router = useRouter();
  useEffect(() => {
    setAskOpen(true);
    router.replace('/dashboard');
  }, [router]);
  return null;
}
