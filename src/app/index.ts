// Polyfill crypto.getRandomValues for React Native (no native module needed)
if (typeof globalThis.crypto === 'undefined') {
  globalThis.crypto = {
    getRandomValues: (arr: Uint8Array): Uint8Array => {
      for (let i = 0; i < arr.length; i++) {
        arr[i] = Math.floor(Math.random() * 256);
      }
      return arr;
    },
    subtle: undefined as never,
    randomUUID: (): string => '00000000-0000-4000-8000-000000000000',
  } as Crypto;
}
import { registerRootComponent } from 'expo';
import App from './App';

registerRootComponent(App);
