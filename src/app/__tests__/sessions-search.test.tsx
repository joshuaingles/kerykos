/**
 * Phase 2b — sessions-tab search (PR-6): 200ms debounce, multi-field match
 * (title/preview/model), explicit empty-state copy.
 *
 * FlashList is mocked with a flat renderer — jsdom can't host its recycling
 * core; the screen logic (sections + empty copy) is what's tested.
 */
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import SessionsScreen from '@/app/SessionsScreen';
import {
  renderThemeProvider,
  resetMMKV,
  resetSecureStore,
  makeSession,
} from '@/test/helpers';
import { useGatewayStore, type Gateway } from '@/store/gateway';
import { useSessionsStore, deriveSessionRow, type SessionRow } from '@/store/sessions';
import type { GatewayAPI, JobRecord } from '@/services/gateway-api';

jest.mock('@shopify/flash-list', () => {
  const React = jest.requireActual('react');
  return {
    FlashList: (props: {
      data?: unknown[];
      renderItem: (p: { item: unknown }) => unknown;
      ListEmptyComponent?: unknown;
      keyExtractor?: (item: unknown) => string;
    }) => React.createElement(
      'View',
      null,
      (props.data ?? []).map((item, index) =>
        React.createElement(
          'View',
          { key: props.keyExtractor?.(item) ?? index },
          props.renderItem({ item }),
        ),
      ),
      props.ListEmptyComponent ?? null,
    ),
  };
});

const mockListJobs = jest.fn();
const mockListSessions = jest.fn();

jest.mock('@/app/composition', () => ({
  useGatewayAPISafe: (): GatewayAPI => ({
    listJobs: mockListJobs,
    listSessions: mockListSessions,
  }) as unknown as GatewayAPI,
}));

const GW = 'gw1';

function makeGateway(overrides: Partial<Gateway> = {}): Gateway {
  return {
    id: GW,
    label: 'Hermes v0.21.5',
    base_url: 'http://192.168.1.67:8642',
    profile: null,
    key_ref: `gw_key_${GW}`,
    added_at: 1,
    last_connected_at: null,
    ...overrides,
  };
}

function makeJob(): JobRecord {
  return {
    id: 'job-1',
    name: 'garmin-fetch',
    prompt: 'go',
    skills: [],
    skill: null,
    model: null,
    provider: null,
    base_url: null,
    script: null,
    no_agent: false,
    context_from: null,
    schedule: { kind: 'cron', expr: '30 8 * * 0', display: 'Sometime Sundays @ 08:30' },
    schedule_display: 'Sometime Sundays @ 08:30',
    repeat: { times: null, completed: 0 },
    enabled: true,
    state: 'scheduled',
    paused_at: null,
    paused_reason: null,
    created_at: '2026-10-03T08:00:00+02:00',
    next_run_at: '2026-10-04T08:30:00+02:00',
    last_run_at: null,
    last_status: null,
    last_error: null,
    last_delivery_error: null,
    last_failure: null,
    failure_streak: 0,
    deliver: 'local',
    origin: { platform: 'api', chat_id: '', source_ip: '', peer_ip: '', user_agent: '' },
    enabled_toolsets: null,
    workdir: null,
    latest_execution: null,
  };
}

function seed() {
  const rows: SessionRow[] = [
    deriveSessionRow(makeSession({
      id: 'api-1',
      title: 'Weather watch',
      model: 'claude-sonnet-4',
      source: 'api_server',
      preview: 'sunny in Berlin',
      last_active: 300,
    })),
    deriveSessionRow(makeSession({
      id: 'tg-1',
      title: 'finance chat',
      model: 'claude-opus-4',
      source: 'telegram',
      preview: 'telegraph hello',
      last_active: 200,
    })),
    deriveSessionRow(makeSession({
      id: 'api-2',
      title: 'Cost notes',
      model: 'gpt-4o',
      source: 'cli',
      preview: 'tuning budget',
      last_active: 100,
    })),
  ];
  useSessionsStore.setState({
    sessions: new Map([[GW, new Map(rows.map(r => [r.id, r]))]]),
    lastSyncWatermark: new Map([[GW, 300]]),
    loading: false,
    error: null,
    showArchived: false,
  });
}

/** Flush mount-effect promises (queueMicrotask + mock resolutions). */
async function flush(): Promise<void> {
  await act(async () => { await Promise.resolve(); });
}

async function renderScreen(): Promise<ReturnType<typeof renderThemeProvider>> {
  const Stack = createNativeStackNavigator<{ Sessions: undefined }>();
  return renderThemeProvider(
    <NavigationContainer>
      <Stack.Navigator initialRouteName="Sessions">
        <Stack.Screen name="Sessions">{() => <SessionsScreen />}</Stack.Screen>
      </Stack.Navigator>
    </NavigationContainer>,
  );
}

const SEARCH_INPUT = 'Search sessions (local only)';

describe('SessionsScreen search (Phase 2b — PR-6)', () => {
  beforeEach(() => {
    resetMMKV();
    resetSecureStore();
    jest.clearAllMocks();
    // Return the SEEDED rows: fullSync now reconciles (prunes local rows absent
// from the server listing), so an empty mock would wipe the seeded store.
// Strip the derived fields — the wire returns SessionResponse-shaped rows.
const DERIVED_FIELDS = ['relativeTime', 'costDisplay', 'isActive', 'sourceBadge', 'sourceIcon'];
mockListSessions.mockImplementation(() => {
  const rows = Array.from(useSessionsStore.getState().sessions.get(GW)?.values() ?? []);
  const wire = rows.map((r) => {
    const { relativeTime: _rt, costDisplay: _cd, isActive: _ia, sourceBadge: _sb, sourceIcon: _si, ...wireRow } = r;
    return wireRow;
  });
  return Promise.resolve({ object: 'list', data: wire, has_more: false });
});
    mockListJobs.mockResolvedValue({ jobs: [makeJob()] });
    useGatewayStore.setState({
      gateways: [makeGateway()],
      activeGatewayId: GW,
    });
    seed();
  });

  it('no query: Pinned absent, section headers + rows render', async () => {
    const screen = await renderScreen();
    await flush();
    await waitFor(() => expect(screen.getByText('Weather watch')).toBeTruthy());
    expect(screen.queryByText('Pinned')).toBeNull();
    expect(screen.queryByText('Scheduled Jobs')).toBeTruthy();
  });

  it('debounced: list stays unfiltered right after typing, narrows after 200ms', async () => {
    const screen = await renderScreen();
    await flush();
    await waitFor(() => expect(screen.getByText('Weather watch')).toBeTruthy());

    const input = screen.getByPlaceholderText(SEARCH_INPUT);

    // fireEvents are awaited (RNTL v14); the 200ms debounce still hasn't
    // elapsed when this assertion runs → the unfiltered list is visible.
    await fireEvent.changeText(input, 'gpt');
    await flush();
    expect(screen.getByText('Weather watch')).toBeTruthy();

    await waitFor(() => expect(screen.queryByText('Weather watch')).toBeNull());
    expect(screen.getByText('Cost notes')).toBeTruthy();
  });

  it('multi-field match: model match and cross-source title match keep the badge section', async () => {
    const screen = await renderScreen();
    await flush();
    await waitFor(() => expect(screen.getByText('Weather watch')).toBeTruthy());
    const input = screen.getByPlaceholderText(SEARCH_INPUT);

    // model match ('gpt-4o')
    await fireEvent.changeText(input, 'gpt');
    await waitFor(() => expect(screen.queryByText('Weather watch')).toBeNull());
    expect(screen.getByText('Cost notes')).toBeTruthy();

    // cross-source match: telegram title keeps its platform section
    await fireEvent.changeText(input, 'finance');
    await waitFor(() => expect(screen.getByText('finance chat')).toBeTruthy());
    expect(screen.getAllByText(/Telegram/).length).toBeGreaterThan(0);
  });

  it('empty results show the explicit copy, NOT the generic empty state', async () => {
    const screen = await renderScreen();
    await flush();
    await waitFor(() => expect(screen.getByText('Weather watch')).toBeTruthy());

    await fireEvent.changeText(screen.getByPlaceholderText(SEARCH_INPUT), 'zzz');
    await waitFor(() =>
      expect(screen.getByText('No local matches for "zzz"')).toBeTruthy());
    expect(screen.getByText(/Server-side search isn't available on mobile yet/)).toBeTruthy();
    expect(screen.queryByText('No sessions yet.')).toBeNull();
  });

  it('Scheduled Jobs section renders from listJobs', async () => {
    const screen = await renderScreen();
    await flush();
    await waitFor(() => expect(screen.getByText('garmin-fetch')).toBeTruthy());
    expect(screen.getByText('Scheduled Jobs')).toBeTruthy();
    expect(screen.getByText(/Sometime Sundays @ 08:30/)).toBeTruthy();
    expect(screen.getByText('cron · enabled')).toBeTruthy();
  });

  it('jobs list failure → section-level error copy, sessions list unaffected', async () => {
    mockListJobs.mockRejectedValue(new Error('jobs 500'));
    const screen = await renderScreen();
    await flush();
    await waitFor(() => expect(screen.getByText(/Scheduled Jobs unavailable/)).toBeTruthy());
    expect(screen.getByText('Weather watch')).toBeTruthy();
  });
});
