import { Suspense } from 'react';
import type { Metadata } from 'next';
import SearchSettingsForm from '../components/SearchSettingsForm';
import FeedBuilder from '../components/FeedBuilder';

export const metadata: Metadata = {
  title: 'Search Settings — SitecoreAI Search Sandbox',
  description: 'Configure SitecoreAI Edge context ID and search source IDs locally in your browser',
};

export default function SettingsPage() {
  return (
    <main>
      <Suspense fallback={<p className="results-meta">Loading settings...</p>}>
        <SearchSettingsForm />
      </Suspense>
      <FeedBuilder />
    </main>
  );
}
