import { useEffect } from 'react';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { LicenseService } from '@/services/license';
import { initGatewayPersistence } from '@/store/gateway';
import { ServicesProvider } from './composition';
import { RootNavigator } from './navigation';

export default function App() {
  // Phase 6: RevenueCat init once at app start (audit W1). Failure is
  // non-fatal — useFeature degrades to "not licensed" and ProUpgradePrompt
  // shows its "packages unavailable" state.
  useEffect(() => {
    void LicenseService.init().catch(() => {
      // RevenueCat unavailable (e.g. dev build without billing config)
    });
  }, []);

  // PR-1 fix: gateway registry must survive app restarts — hydrate the
  // persisted list BEFORE first render selects Pairing vs Main, and persist
  // registry/active on every store change.
  useEffect(() => initGatewayPersistence(), []);

  return (
    <ThemeProvider>
      <ServicesProvider>
        <RootNavigator />
      </ServicesProvider>
    </ThemeProvider>
  );
}
