// Root stack param list — split from navigation.tsx so screens can import the
// TYPE without dragging the navigator (and its victory-native ESM dependency)
// into Jest CJS suites. navigation.tsx re-exports from here.
export type RootStackParamList = {
  Pairing: undefined;
  Main: undefined;
  Chat: { sessionId: string; gatewayId: string };
  SessionDetail: { sessionId: string; gatewayId: string };
  // Settings sub-pages — pushed over the tab bar (Settings tab = hub menu).
  SettingsAppearance: undefined;
  SettingsGateway: undefined;
};

export type MainTabParamList = {
  Sessions: undefined;
  Analytics: undefined;
  Settings: undefined;
};
