import { create } from 'zustand';
import { getSetting, setSetting } from '@/services/storage';

export interface Gateway {
  id: string;
  label: string;                 // display name, user-editable
  base_url: string;              // e.g. "http://192.168.1.67:8642" or "http://192.168.1.67:8642/p/finance"
  profile: string | null;        // null = default profile; "finance" = named prefix
  key_ref: string;  // Keychain alias, not the actual key
  added_at: number;
  last_connected_at: number | null;
}

/** PR-1 fallback: prefer the default profile's record, else first-added. */
function preferredDefault(gateways: Gateway[]): string | null {
  return gateways.find(g => g.profile === null)?.id ?? gateways[0]?.id ?? null;
}

const GATEWAYS_KEY = 'gateways_registry';
const ACTIVE_KEY = 'gateways_active';

/** Load the persisted gateway registry + active pick at boot. */
export function hydrateGateways(): void {
  if (useGatewayStore.getState().gateways.length > 0) return; // already hydrated
  const gateways = getSetting<Gateway[]>(GATEWAYS_KEY, []);
  if (!gateways.length) return;
  const activeId = getSetting<string | null>(ACTIVE_KEY, null);
  const validActive = gateways.find(g => g.id === activeId)?.id ?? null;
  useGatewayStore.setState({
    gateways,
    activeGatewayId: validActive ?? preferredDefault(gateways),
  });
}

/** Boot wiring: hydrate + subscribe. Call once at App mount. */
export function initGatewayPersistence(): () => void {
  hydrateGateways();
  const persist = (state: { gateways: Gateway[]; activeGatewayId: string | null }) => {
    setSetting(GATEWAYS_KEY, state.gateways);
    setSetting(ACTIVE_KEY, state.activeGatewayId);
  };
  const unsub = useGatewayStore.subscribe(persist);
  persist(useGatewayStore.getState());
  return unsub;
}

interface GatewayStore {
  gateways: Gateway[];
  activeGatewayId: string | null;
  addGateway: (gw: Gateway) => void;
  removeGateway: (id: string) => void;
  setActive: (id: string) => void;
}

export const useGatewayStore = create<GatewayStore>((set) => ({
  gateways: [],
  activeGatewayId: null,
  // Pairing is an explicit user act: the NEWLY added gateway becomes active
  // (the user expects to land on the profile they just paired). PR-1's
  // "default wins" fallback applies only where there is no in-session intent
  // to honor: hydration (above) and removal of the active record (below).
  addGateway: (gw) => set({
    gateways: [...useGatewayStore.getState().gateways, gw],
    activeGatewayId: gw.id,
  }),
  removeGateway: (id) => set((s) => {
    const gateways = s.gateways.filter(g => g.id !== id);
    if (s.activeGatewayId === id) {
      return {
        gateways,
        activeGatewayId: preferredDefault(gateways),
      };
    }
    return { gateways };
  }),
  setActive: (id) => set({ activeGatewayId: id }),
}));
