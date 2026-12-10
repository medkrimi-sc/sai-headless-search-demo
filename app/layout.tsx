import type { Metadata } from 'next';
import { getBaseUrl } from '@/lib/site';
import { BrandThemeSync } from './components/BrandThemeProvider';
import './globals.css';

const baseUrl = getBaseUrl();

export const metadata: Metadata = {
  title: 'SitecoreAI Search Sandbox',
  description: 'Headless search sandbox powered by SitecoreAI Content SDK Search API',
  openGraph: {
    title: 'SitecoreAI Search Sandbox',
    description: 'Headless search sandbox powered by SitecoreAI Content SDK Search API',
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
      <body>
        <BrandThemeSync />
        {children}
      </body>
    </html>
  );
}
