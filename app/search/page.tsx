import { Suspense } from 'react';
import type { Metadata } from 'next';
import SearchExperience from '../components/SearchExperience';
import SiteHeader from '../components/SiteHeader';

export const metadata: Metadata = {
  title: 'Search — SitecoreAI Search Sandbox',
  description: 'Faceted search powered by SitecoreAI Content SDK Search API',
};

export default function SearchPage() {
  return (
    <main>
      <SiteHeader />

      <Suspense fallback={<p className="results-meta">Loading search experience...</p>}>
        <SearchExperience />
      </Suspense>
    </main>
  );
}
