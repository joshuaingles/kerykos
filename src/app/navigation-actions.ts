// Stack reset helpers — COMMONJS-SAFE (no imports from ./navigation here:
// navigation.tsx pulls AnalyticsScreen → victory-native, an ESM-only package
// that Jest CJS cannot parse; screens that only needed type imports before
// must not gain a value-import chain into it).
import { CommonActions } from '@react-navigation/native';
import type { RootStackParamList } from './navigation-types';

/** Navigate to Main with a clean stack: [Main] and nothing else. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function goHome(navigation: { dispatch: (action: any) => void }): void {
  navigation.dispatch(
    CommonActions.reset({
      index: 0,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      routes: [{ name: 'Main' } as any],
    }),
  );
  void (0 as unknown as RootStackParamList);
}

/** Navigate to Pairing with a clean stack: [Pairing]. Used by "+ Add profile". */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function goPairing(navigation: { dispatch: (action: any) => void }): void {
  navigation.dispatch(
    CommonActions.reset({
      index: 0,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      routes: [{ name: 'Pairing' } as any],
    }),
  );
}
