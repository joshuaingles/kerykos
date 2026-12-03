// Polyfill crypto for React Native (no native module needed).
// uuid's v4 fast-path returns crypto.randomUUID() verbatim when present — so
// any stub MUST implement it with real randomness, not a constant (a constant
// made every paired session share one gateway id). Fast path is removed by
// deferring to the seeded path, which our getRandomValues satisfies.
import { registerRootComponent } from 'expo';
import App from './App';
import { LogBox } from 'react-native';

if (typeof globalThis.crypto === 'undefined') {
  const fillRandom = (arr: Uint8Array): Uint8Array => {
    for (let i = 0; i < arr.length; i++) {
      arr[i] = Math.floor(Math.random() * 256);
    }
    return arr;
  };
  const randomUUID = (): string => {
    // Build a real v4-shaped uuid (mirrors uuid's _v4).
    const b = fillRandom(new Uint8Array(16));
    b[6] = (b[6]! & 0x0f) | 0x40; // version 4
    b[8] = (b[8]! & 0x3f) | 0x80; // variant 10
    const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  };
  globalThis.crypto = {
    getRandomValues: fillRandom,
    subtle: undefined as never,
    randomUUID,
  } as unknown as Crypto;
}

// Dev noise only: RevenueCat logs expected 401s (no billing config in dev
// builds; emulators have no Play billing — Phase 6 wires real keys). These
// banners overlap the bottom tab bar and swallow taps aimed at it. Suppressed
// by string so any OTHER error still surfaces.
LogBox.ignoreLogs(['RevenueCat']);

registerRootComponent(App);
