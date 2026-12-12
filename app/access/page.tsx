import type { Metadata } from 'next';
import { Suspense } from 'react';
import AccessForm from './AccessForm';

export const metadata: Metadata = {
  title: 'Sign in — SitecoreAI Search Sandbox',
  robots: { index: false, follow: false },
};

export default function AccessPage() {
  return (
    <main className="access-page">
      <Suspense fallback={null}>
        <AccessForm />
      </Suspense>
    </main>
  );
}
