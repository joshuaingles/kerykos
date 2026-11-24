import { useGatewayStore, type Gateway } from '../gateway';

function makeGateway(overrides: Partial<Gateway> = {}): Gateway {
  return {
    id: 'gw1',
    label: 'Hermes v0.21.5',
    base_url: 'http://192.168.1.67:8642',
    profile: null,
    key_ref: 'gw_key_gw1',
    added_at: 1,
    last_connected_at: null,
    ...overrides,
  };
}

describe('gateway store (Phase 2b — PR-1 profile records + default selection)', () => {
  beforeEach(() => {
    useGatewayStore.setState({ gateways: [], activeGatewayId: null });
  });

  it('addGateway always switches active to the newly added record (pairing is explicit intent)', () => {
    const store = useGatewayStore.getState();
    store.addGateway(makeGateway({ id: 'a' }));
    expect(useGatewayStore.getState().activeGatewayId).toBe('a');

    useGatewayStore.getState().addGateway(makeGateway({ id: 'b' }));
    expect(useGatewayStore.getState().activeGatewayId).toBe('b');
  });

  it('last paired record wins when multiple adds land in one session', () => {
    useGatewayStore.getState().addGateway(makeGateway({ id: 'named', profile: 'finance' }));
    useGatewayStore.getState().addGateway(makeGateway({ id: 'default' }));

    expect(useGatewayStore.getState().activeGatewayId).toBe('default');
  });

  it('removeGateway of the active record falls back to a profile === null record first', () => {
    useGatewayStore.setState({ activeGatewayId: null });
    useGatewayStore.getState().addGateway(makeGateway({ id: 'finance', profile: 'finance' }));
    useGatewayStore.getState().addGateway(makeGateway({ id: 'health', profile: 'health' }));
    useGatewayStore.getState().addGateway(makeGateway({ id: 'default' }));
    useGatewayStore.getState().setActive('finance');

    useGatewayStore.getState().removeGateway('finance');
    expect(useGatewayStore.getState().activeGatewayId).toBe('default');
  });

  it('removeGateway fallback with no default-profile record → first remaining', () => {
    useGatewayStore.getState().addGateway(makeGateway({ id: 'a', profile: 'finance' }));
    useGatewayStore.getState().addGateway(makeGateway({ id: 'b', profile: 'health' }));
    useGatewayStore.getState().setActive('b');

    useGatewayStore.getState().removeGateway('b');
    expect(useGatewayStore.getState().activeGatewayId).toBe('a');
  });

  it('setActive switches explicitly', () => {
    useGatewayStore.getState().addGateway(makeGateway({ id: 'a' }));
    useGatewayStore.getState().addGateway(makeGateway({ id: 'b' }));
    useGatewayStore.getState().setActive('b');
    expect(useGatewayStore.getState().activeGatewayId).toBe('b');
  });
});
