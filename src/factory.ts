/**
 * Agent factory — delegates ACP adapters to `@cc-heart/acp-hub` presets.
 */
import { createPresetAdapter, getAgentPreset } from '@cc-heart/acp-hub';
import { wrapAcpAdapter } from './adapter.js';
import type { AcpHubConfig, AgentAdapter, AgentId } from './types.js';

/** Public agent ids exposed in DSH. `deepseek` maps to acp-hub's `dsh` preset. */
export const AGENT_IDS: readonly AgentId[] = [
  'claude-code',
  'codex',
  'antigravity',
  'opencode',
  'codebuddy',
  'qoder',
  'grok',
  'oh-my-pi',
  'pi',
  'deepseek',
  'command-code',
];

/** Create an agent adapter from an acp-hub preset with optional launch overrides. */
export function createAgentAdapter(
  agentId: AgentId,
  config: AcpHubConfig = {},
): AgentAdapter {
  const preset = getAgentPreset(agentId);
  if (!preset) throw new Error(`Unsupported agent: ${agentId}`);
  const overrides = config.agents?.[agentId]
    ?? (agentId === 'deepseek' ? config.agents?.dsh : undefined)
    ?? (agentId === 'dsh' ? config.agents?.deepseek : undefined);

  const inner = createPresetAdapter(agentId, {
    ...(overrides?.command !== undefined ? { command: overrides.command } : {}),
    ...(overrides?.args !== undefined ? { args: overrides.args } : {}),
    ...(overrides?.env !== undefined ? { env: overrides.env } : {}),
    client: {
      initializeTimeoutMs: config.initializeTimeoutMs,
      killGraceMs: config.killGraceMs,
      clientInfo: { name: 'dsh-acp-hub', version: '0.1.0' },
    },
  });
  return wrapAcpAdapter(inner, agentId);
}

/** Get the default launch spec for an agent (for display/debugging). */
export function getDefaultLaunchSpec(agentId: AgentId): { command: string; args: string[] } {
  const preset = getAgentPreset(agentId);
  if (!preset) throw new Error(`Unsupported agent: ${agentId}`);
  return { command: preset.command, args: [...preset.args] };
}

/** Check if an agent id is supported. */
export function isSupportedAgent(id: string): id is AgentId {
  return (AGENT_IDS as readonly string[]).includes(id);
}
