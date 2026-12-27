/**
 * Thin wrapper around `@cc-heart/acp-hub` adapters.
 *
 * Delegates transport, process governance, handshake, event translation and
 * session aliasing to acp-hub while exposing this plugin's historical event
 * shapes (`plan.entries`, `raw.toolCall`, `raw.update`) to hub and native bridges.
 */
import type {
  AgentAdapter as HubAdapter,
  AgentSession as HubSession,
  McpServer,
  SessionEvent as HubEvent,
} from '@cc-heart/acp-hub';
import type {
  AgentAdapter,
  AgentCapabilities,
  AgentId,
  AgentSession,
  CreateSessionOptions,
  SessionEvent,
} from './types.js';

export function mapHubEvent(event: HubEvent): SessionEvent {
  switch (event.type) {
    case 'message_delta':
    case 'thought_delta':
      return { type: event.type, text: event.text };
    case 'tool_call':
    case 'tool_call_update':
      return { type: event.type, toolCall: event.toolCall, raw: { update: event.toolCall } };
    case 'plan':
      return { type: 'plan', plan: { entries: event.entries.map(({ content, status }) => ({ content, status })) } };
    case 'config_update':
      return {
        type: 'config_update',
        configOptions: event.configOptions,
        raw: { update: { sessionUpdate: 'config_option_update', configOptions: event.configOptions } },
      };
    case 'mode_update':
      return {
        type: 'mode_update',
        currentModeId: event.currentModeId,
        raw: { update: { sessionUpdate: 'current_mode_update', currentModeId: event.currentModeId } },
      };
    case 'permission_request':
      return {
        type: 'permission_request',
        requestId: event.requestId,
        options: event.options,
        toolCall: event.toolCall,
        raw: { toolCall: event.toolCall },
      };
    case 'usage':
      return { type: 'usage', usage: event.usage as unknown as Record<string, unknown> };
    case 'session_info':
      return { type: 'session_info', raw: event };
    case 'agent_error':
      return { type: 'agent_error', message: event.message };
    case 'commands_update':
    case 'raw':
      return { type: 'raw', raw: { update: event.type === 'raw' ? event.update : { sessionUpdate: 'available_commands_update', availableCommands: event.commands } } };
  }
}

async function* mapEvents(source: AsyncIterable<HubEvent>): AsyncIterable<SessionEvent> {
  for await (const event of source) yield mapHubEvent(event);
}

function wrapSession(session: HubSession): AgentSession {
  const wrapped: AgentSession = {
    get id() { return session.id; },
    get aliases() { return session.aliases; },
    get raw() { return session.raw; },
    events: mapEvents(session.events),
    async prompt(input, options) {
      const result = await session.prompt(input, options);
      return { stopReason: result.stopReason, ...(result.usage ? { usage: result.usage as unknown as Record<string, unknown> } : {}) };
    },
    interrupt: () => session.interrupt(),
    respondPermission: (requestId, optionId) => session.respondPermission(requestId, optionId),
    cancelPermission: requestId => session.cancelPermission(requestId),
    dispose: () => session.dispose(),
  };
  if (session.setMode) wrapped.setMode = modeId => session.setMode!(modeId);
  if (session.setConfigOption) {
    wrapped.setConfigOption = params => session.setConfigOption!(params as Parameters<NonNullable<HubSession['setConfigOption']>>[0]);
  }
  return wrapped;
}

export function wrapAcpAdapter(adapter: HubAdapter, agentId: AgentId): AgentAdapter {
  return {
    agentId,
    async connect(): Promise<AgentCapabilities> {
      return adapter.connect();
    },
    async createSession(options: CreateSessionOptions): Promise<AgentSession> {
      const session = await adapter.createSession({
        cwd: options.cwd,
        ...(options.mcpServers !== undefined ? { mcpServers: options.mcpServers as McpServer[] } : {}),
        ...(options.resumeSessionId !== undefined ? { resumeSessionId: options.resumeSessionId } : {}),
        ...(options.meta !== undefined ? { meta: options.meta } : {}),
      });
      return wrapSession(session);
    },
    ...(adapter.authenticate ? { authenticate: (methodId: string) => adapter.authenticate!(methodId) } : {}),
    ...(adapter.listSessions ? { listSessions: (options?: { cwd?: string }) => adapter.listSessions!(options) } : {}),
    dispose: () => adapter.dispose(),
  };
}

/** Create a DSH-facing adapter from any `@cc-heart/acp-hub` adapter instance. */
export function createAcpAgentAdapter(adapter: HubAdapter, agentId: AgentId): AgentAdapter {
  return wrapAcpAdapter(adapter, agentId);
}
