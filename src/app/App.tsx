import { useEffect } from 'react';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { LicenseService } from '@/services/license';
import { initGatewayPersistence } from '@/store/gateway';
import { ServicesProvider } from './composition';
import { RootNavigator } from './navigation';

// PR-1 fix: gateway registry must survive app restarts — hydrate the
// persisted list BEFORE first render selects Pairing vs Main. Module scope
// (not useEffect): effects run AFTER the navigator's first render, so the
// entry screen would always see an empty registry and mount on Pairing —
// and initialRouteName is only read at mount, so late hydration can't fix it.
// initGatewayPersistence is idempotent (hydrate guards on an existing list).
initGatewayPersistence();

export default function App() {
  // Phase 6: RevenueCat init once at app start (audit W1). Failure is
  // non-fatal — useFeature degrades to "not licensed" and ProUpgradePrompt
  // shows its "packages unavailable" state.
  useEffect(() => {
    void LicenseService.init().catch(() => {
      // RevenueCat unavailable (e.g. dev build without billing config)
    });
  }, []);

  return (
    <ThemeProvider>
      <ServicesProvider>
        <RootNavigator />
      </ServicesProvider>
    </ThemeProvider>
  );
}
