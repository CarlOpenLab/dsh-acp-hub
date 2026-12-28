import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { getAgentPreset } from '@cc-heart/acp-hub';
import { AcpHub } from '../lib/hub.js';
import { NativeAcpAdapter } from '../lib/native.js';
import { AGENT_IDS, createAgentAdapter, getDefaultLaunchSpec, isSupportedAgent } from '../lib/factory.js';

const launch = { command: process.execPath, args: [fileURLToPath(new URL('./mock-agent.mjs', import.meta.url))] };

test('presets cover 11 agents and delegate launch specs to acp-hub', () => {
  assert.equal(AGENT_IDS.length, 11);
  for (const id of AGENT_IDS) {
    assert.equal(isSupportedAgent(id), true);
    const preset = getAgentPreset(id);
    assert.ok(preset);
    assert.deepEqual(getDefaultLaunchSpec(id), { command: preset.command, args: [...preset.args] });
    assert.equal(createAgentAdapter(id).agentId, id);
  }
  assert.deepEqual(getDefaultLaunchSpec('deepseek'), { command: 'dsh', args: ['--profile', 'acp'] });
  assert.equal(isSupportedAgent('unknown-agent'), false);
});

test('non claude/codex profiles apply default model and track config/mode notifications', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-acp-presets-'));
  const hub = new AcpHub({ storageDir: dir });
  try {
    const profile = await hub.saveProfile({
      id: '', name: 'Qoder Mock', agent: 'qoder', provider: '', baseURL: '', model: 'second-model',
      command: launch.command, args: launch.args, env: {},
    });
    const badProfile = await hub.saveProfile({
      id: '', name: 'Bad endpoint', agent: 'qoder', provider: '', baseURL: 'https://example.com/v1', model: '',
      command: launch.command, args: launch.args, env: {},
    });
    await assert.rejects(hub.test('qoder', badProfile.id), /environment field/);
    await hub.deleteProfile(badProfile.id);
    const created = await hub.create({ agent: 'qoder', cwd: dir, profileId: profile.id });
    assert.equal(hub.info(created.id).configOptions[0].currentValue, 'second-model');
    assert.equal((await hub.promptAndWait(created.id, 'notify')).stopReason, 'end_turn');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(hub.info(created.id).configOptions[0].currentValue, 'second-model');
    assert.equal(hub.info(created.id).modes.currentModeId, 'ask');

    const ctx = { agents: { get: () => undefined }, emit() {}, approval: { request: async () => 'allowed-once' } };
    const native = new NativeAcpAdapter(hub, ctx);
    const routes = native.refresh();
    for (const id of AGENT_IDS) assert.ok(routes.includes(`acp-hub/${id}/local`), `missing route for ${id}`);
    assert.ok(routes.includes(`acp-hub/qoder/${profile.id}`));
  } finally { await hub.dispose(); await rm(dir, { recursive: true }); }
});
