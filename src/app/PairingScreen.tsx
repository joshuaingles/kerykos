import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useState } from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { v4 as uuidv4 } from 'uuid';
import { useTheme } from '@/theme/ThemeProvider';
import { useGatewayStore, type Gateway } from '@/store/gateway';
import { AuthService } from '@/services/auth';
import { GatewayAPI, GatewayError, type HealthResponse } from '@/services/gateway-api';
import { probeAndCache } from '@/services/capabilities';
import { checkVersionCompatibility } from '@/services/version';
import type { RootStackParamList } from './navigation-types';
import { goHome } from './navigation-actions';
import { getSetting, setSetting } from '@/services/storage';

// === KR-5: distinct error states ===

type PairErrorState =
  | 'unreachable'     // healthCheck network error
  | 'gateway-down'    // healthCheck HTTP error
  | 'bad-key'         // capabilities 401
  | 'connection-lost' // capabilities network error
  | null;

const ERROR_COPY: Record<Exclude<PairErrorState, null>, string> = {
  'unreachable':
    'Cannot reach the gateway. Check the URL and ensure the API server is running.',
  'gateway-down':
    'Gateway returned an unexpected error. It may be starting up.',
  'bad-key':
    'The API key was rejected. Check your API_SERVER_KEY in ~/.hermes/.env',
  'connection-lost':
    'Lost connection during pairing. Try again.',
};

const ERROR_LABEL: Record<Exclude<PairErrorState, null>, string> = {
  'unreachable': 'Unreachable',
  'gateway-down': 'Gateway down',
  'bad-key': 'Bad key',
  'connection-lost': 'Connection lost',
};

// === KR-2: plain HTTP handling ===

function shouldShowHttpWarning(url: string): boolean {
  return url.startsWith('http://');
}

// === Phase 2b: profile parsing — /p/<name> suffix → profile label ===

/** Extract the profile name from a gateway URL ("…/p/finance" → "finance"). */
export function profileFromUrl(url: string): string | null {
  const match = url.replace(/\/+$/, '').match(/\/p\/([^/]+)$/);
  return match ? match[1]! : null;
}

/** Prefill helper for the profile chips: keeps scheme/host, swaps the path. */
function withProfilePrefix(hostUrl: string, profile: string | null): string {
  const trimmed = hostUrl.trim().replace(/\/+$/, '');
  const base = trimmed.replace(/\/p\/[^/]+$/, '');
  return profile ? `${base}/p/${profile}` : base;
}

export default function PairingScreen() {
  const { tokens } = useTheme();
  const addGateway = useGatewayStore((s) => s.addGateway);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [profileName, setProfileName] = useState('');
  const [busy, setBusy] = useState<null | 'checking' | 'verifying'>(null);
  const [errorState, setErrorState] = useState<PairErrorState>(null);
  const [versionWarning, setVersionWarning] = useState<string | null>(null);
  const [warningModalVisible, setWarningModalVisible] = useState(false);
  const [httpHintVisible, setHttpHintVisible] = useState(false);

  const proceedToPair = async () => {
    const url = baseUrl.trim().replace(/\/+$/, '');
    if (!url || !apiKey) return;
    setBusy('checking');
    setErrorState(null);
    try {
      const gatewayId = uuidv4();
      const api = new GatewayAPI(url, gatewayId);

      // Step 1: unauthed liveness check (KR-1)
      let health: HealthResponse;
      try {
        health = await api.healthCheck();
      } catch (err) {
        setBusy(null);
        if (err instanceof GatewayError) {
          setErrorState('gateway-down');
        } else {
          setErrorState('unreachable');
        }
        return;
      }

      // Store key before authed probe — GatewayAPI reads from AuthService
      await AuthService.storeKey(gatewayId, apiKey);

      // Step 2: authed credential probe (KR-1, KR-3)
      setBusy('verifying');
      try {
        await probeAndCache(api);
      } catch (err) {
        setBusy(null);
        if (err instanceof GatewayError && err.status === 401) {
          // 401 is never retried automatically (KR-5) — and the rejected key
          // persisted just before the probe must not survive (KR-5 fail-safe).
          await AuthService.deleteKey(gatewayId);
          setErrorState('bad-key');
        } else if (err instanceof GatewayError) {
          setErrorState('gateway-down');
        } else {
          setErrorState('connection-lost');
        }
        return;
      }

          // Version check (NFR-4) — non-blocking warning only
          const compat = checkVersionCompatibility(health.version);
          if (compat.action === 'warn' && compat.message) {
            setVersionWarning(compat.message);
          }

      const gateway: Gateway = {
        id: gatewayId,
        label: health.version ? `Hermes v${health.version}` : 'Hermes Gateway',
        base_url: url,
        profile: profileFromUrl(url),
        key_ref: `gw_key_${gatewayId}`,
        added_at: Date.now(),
        last_connected_at: Date.now(),
      };
      addGateway(gateway);
      // Auto-navigate home on EVERY successful pairing (first pairing included):
      // initialRouteName flips after mount don't move the navigator, so without
      // this the user is stranded on Pairing after their first pairing.
      // reset() (not navigate) so back-gesture can't return to Pairing.
      goHome(navigation);
    } finally {
      setBusy(null);
    }
  };

  const onPairPress = () => {
    const url = baseUrl.trim();
    if (!url || !apiKey) return;
    setErrorState(null);
    if (shouldShowHttpWarning(url)) {
      const seen = getSetting<string | null>(`http_warn_${url}`, null);
      if (!seen) {
        setWarningModalVisible(true);
        return;
      }
    }
    void proceedToPair();
  };

  const onDismissHttpWarning = (proceed: boolean) => {
    setWarningModalVisible(false);
    setHttpHintVisible(true);
    const url = baseUrl.trim();
    if (url) {
      setSetting(`http_warn_${url}`, url);
    }
    if (proceed) void proceedToPair();
  };

  const busyLabel =
    busy === 'checking' ? 'Checking connection…' :
    busy === 'verifying' ? 'Verifying key…' :
    null;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: tokens.background }]}>
      <Text style={[styles.title, { color: tokens.text }]}>Pair your gateway</Text>
      <Text style={[styles.subtitle, { color: tokens.muted }]}>
        Enter your Hermes API server URL and API_SERVER_KEY.
      </Text>

      {/* Phase 2b (PR-2): profile chips mutate the URL — parse, don't ask. */}
      <View style={styles.chipRow}>
        <Pressable
          style={[styles.chip, { borderColor: tokens.border }, !profileName && { borderColor: tokens.accent }]}
          onPress={() => setBaseUrl((prev) => withProfilePrefix(prev, null))}
        >
          <Text style={{ color: profileName ? tokens.muted : tokens.accent, fontSize: 13 }}>
            Default profile
          </Text>
        </Pressable>
        <View style={[styles.chip, { borderColor: tokens.border }]}>
          <TextInput
            style={{ color: tokens.text, fontSize: 13, padding: 0, minWidth: 90 }}
            placeholder="Named profile…"
            placeholderTextColor={tokens.muted}
            autoCapitalize="none"
            autoCorrect={false}
            value={profileName}
            onChangeText={(text) => {
              const cleaned = text.replace(/[^a-zA-Z0-9_-]/g, '');
              setProfileName(cleaned);
              setBaseUrl((prev) => withProfilePrefix(prev, cleaned || null));
            }}
          />
        </View>
      </View>
      <Text style={[styles.profileNote, { color: tokens.muted }]}>
        {`Each Hermes profile pairs with its own key. A named profile without its own API_SERVER_KEY is unreachable — that's a server-side rule, not a typo.`}
      </Text>

      <TextInput
        style={[styles.input, { backgroundColor: tokens.card, borderColor: tokens.border, color: tokens.text }]}
        placeholder="http://192.168.1.5:8642"
        placeholderTextColor={tokens.muted}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        value={baseUrl}
        onChangeText={(t) => { setBaseUrl(t); setHttpHintVisible(false); }}
      />
      <TextInput
        style={[styles.input, { backgroundColor: tokens.card, borderColor: tokens.border, color: tokens.text }]}
        placeholder="API_SERVER_KEY"
        placeholderTextColor={tokens.muted}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
        value={apiKey}
        onChangeText={setApiKey}
      />

      {httpHintVisible && shouldShowHttpWarning(baseUrl.trim()) && (
        <Text style={[styles.httpHint, { color: tokens.warning }]}>
          Plain HTTP: credentials and chats will travel unencrypted. Use Tailscale or an HTTPS proxy outside your home network.
        </Text>
      )}

      {busyLabel ? (
        <Text style={{ color: tokens.accent }}>{busyLabel}</Text>
      ) : (
        <Pressable
          style={[styles.pairButton, { backgroundColor: tokens.accent }]}
          onPress={onPairPress}
        >
          <Text style={[styles.pairButtonText, { color: tokens.background }]}>Pair Gateway</Text>
        </Pressable>
      )}

      {errorState && (
        <View style={[styles.errorBox, { borderColor: tokens.error }]}>
          <Text style={{ color: tokens.error, fontWeight: '600' }}>
            {ERROR_LABEL[errorState]}
          </Text>
          <Text style={{ color: tokens.muted }}>{ERROR_COPY[errorState]}</Text>
        </View>
      )}

      {versionWarning && !errorState && (
        <Text style={[styles.httpHint, { color: tokens.warning }]}>{versionWarning}</Text>
      )}

      {warningModalVisible && (
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: tokens.card, borderColor: tokens.border }]}>
            <Text style={{ color: tokens.warning, fontWeight: '600', fontSize: 16 }}>
              Unencrypted connection
            </Text>
            <Text style={{ color: tokens.text }}>
              Your credentials and chats will travel unencrypted. Use Tailscale or an HTTPS proxy outside your home network.
            </Text>
            <Pressable onPress={() => onDismissHttpWarning(true)} hitSlop={8}>
              <Text style={{ color: tokens.accent, marginTop: 12 }}>Pair anyway</Text>
            </Pressable>
            <Pressable onPress={() => onDismissHttpWarning(false)} hitSlop={8}>
              <Text style={{ color: tokens.muted, marginTop: 8 }}>Edit URL</Text>
            </Pressable>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 24,
    gap: 16,
  },
  title: {
    fontSize: 24,
    fontWeight: '600',
  },
  subtitle: {
    fontSize: 14,
  },
  chipRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  chip: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  profileNote: {
    fontSize: 12,
    marginTop: -8,
  },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    fontSize: 15,
  },
  pairButton: {
    padding: 14,
    borderRadius: 8,
    alignItems: 'center',
  },
  pairButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
  httpHint: {
    fontSize: 13,
  },
  errorBox: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    gap: 4,
  },
  modalOverlay: {
    ...StyleSheet.flatten([{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }]),
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 20,
    gap: 8,
    width: '100%',
  },
});
