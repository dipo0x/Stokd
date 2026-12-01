import type { Metadata } from 'next';

import { AdminShell } from '@/components/admin/AdminShell';
import './admin.css';

// Internal: never in search results, never cached by a crawler.
export const metadata: Metadata = { title: 'Stokd Admin', robots: { index: false, follow: false, nocache: true } };

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
