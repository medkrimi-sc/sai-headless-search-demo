import type { Metadata } from 'next';
import { getBaseUrl } from '@/lib/site';
import './globals.css';

const baseUrl = getBaseUrl();

export const metadata: Metadata = {
  title: 'Watts Shop',
  description: 'Snow melting & floor heating products',
  openGraph: {
    title: 'Watts Shop',
    description: 'Snow melting & floor heating products',
    url: `${baseUrl}/`,
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
