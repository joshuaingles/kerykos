import type { CapabilitiesResponse, GatewayAPI, HealthResponse } from './gateway-api';
import { getSetting, setSetting } from './storage';

export interface GatewayCapabilities {
  runsSupported: boolean;       // run_submission + run_status + run_events_sse
  sessionChatSupported: boolean; // session_chat + session_chat_streaming
  approvalsSupported: boolean;   // run_approval_response
  steerStopSupported: boolean;   // run_steer + run_stop
  skillsApiSupported: boolean;   // skills_api (wire-verified: currently 500s upstream)
  modelOptionsSupported: boolean; // model_options
  version: string;               // from healthCheck
}

export function parseCapabilities(resp: CapabilitiesResponse, version: string): GatewayCapabilities {
  // 2026-11-30 wire fix: the multiplex gateway (v0.21.5+) nests the feature
  // flags under `features` — the old flat shape made every flag undefined,
  // so runsSupported went false and ALL sends fell back to session-chat
  // (the "test message gets no response" bug). Tolerate both shapes.
  const f = (resp.features ?? resp) as CapabilitiesResponse;
  return {
    runsSupported: f.run_submission && f.run_status && f.run_events_sse,
    sessionChatSupported: f.session_chat && f.session_chat_streaming,
    approvalsSupported: f.run_approval_response,
    steerStopSupported: f.run_steer && f.run_stop,
    skillsApiSupported: f.skills_api,
    modelOptionsSupported: f.model_options,
    version,
  };
}

/** Which chat transport to use (KR-3). */
export function selectChatTransport(caps: GatewayCapabilities): 'runs' | 'session-chat' {
  return caps.runsSupported ? 'runs' : 'session-chat';
}

/** Load the cached capabilities for a gateway (set during pairing / re-probe). */
export function loadCapabilities(gatewayId: string): GatewayCapabilities | null {
  return getSetting<GatewayCapabilities | null>(`caps_${gatewayId}`, null);
}

/** Cache the parsed capabilities for a gateway (KR-3). */
export function cacheCapabilities(gatewayId: string, caps: GatewayCapabilities): void {
  setSetting(`caps_${gatewayId}`, caps);
}

/**
 * Full probe: health → capabilities → parse → cache.
 * Used at pairing and re-probed on app foreground (NFR-4).
 * Returns the parsed capabilities plus the health response's version.
 */
export async function probeAndCache(api: GatewayAPI): Promise<{
  caps: GatewayCapabilities;
  health: HealthResponse;
}> {
  const health = await api.healthCheck();
  const raw = await api.capabilities();
  const caps = parseCapabilities(raw, health.version);
  cacheCapabilities(api.gatewayId, caps);
  return { caps, health };
}
