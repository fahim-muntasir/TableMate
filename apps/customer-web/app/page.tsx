import { LandingPage } from '../components/landing-page';
import { PageError } from '../components/page-error';
import { createDefaultApiClient, loadLandingData } from '../lib/api/load';

// Menu availability is in-memory backend state, so the page must not be
// prerendered at build time or cached across requests.
export const dynamic = 'force-dynamic';

export default async function MenuPage() {
  const result = await loadLandingData(createDefaultApiClient());

  if (!result.ok) {
    return <PageError message={result.message} retryable={result.retryable} />;
  }

  return (
    <LandingPage
      restaurant={result.restaurant}
      menu={result.menu}
      now={new Date()}
    />
  );
}
