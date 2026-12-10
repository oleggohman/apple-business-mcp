import { describe, expect, it } from 'vitest';
import { ALL_TOOLS } from '../../src/tools/index.js';
import { mdmCommandWriteTools } from '../../src/tools/write/mdmCommands.js';
import { fakeApi } from '../helpers/fakeFetch.js';
import { connect, runtimeOptions } from '../helpers/mcp.js';
import type { RuntimeOptions } from '../../src/config.js';

async function run(
  args: Record<string, unknown>,
  opts: Partial<RuntimeOptions> = { allowWrites: true },
) {
  const api = fakeApi(() => ({ data: { id: 'cmd1' } }));
  const mcp = await connect(mdmCommandWriteTools, runtimeOptions(opts), () => api.client);
  const result = await mcp.call('execute_mdm_command', args);
  await mcp.close();
  return { result, calls: api.calls };
}

const attrs = (body: unknown) =>
  (body as { data: { attributes: Record<string, unknown> } }).data.attributes;

const both = { allowWrites: true, allowDestructive: true };

describe('execute_mdm_command', () => {
  it('posts the Apple example body for DEVICE_LOCK with the default channel', async () => {
    const r = await run(
      {
        command_type: 'DEVICE_LOCK',
        serial_numbers: ['C02A'],
        message: 'Lost',
        phone_number: '555',
        confirm: true,
      },
      both,
    );
    expect(r.result.isError).toBe(false);
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0]?.method).toBe('POST');
    expect(new URL(r.calls[0]!.url).pathname).toBe('/v1/mdmCommandExecutions');
    expect(r.calls[0]?.body).toEqual({
      data: {
        type: 'mdmCommandExecutions',
        attributes: {
          commandType: 'DEVICE_LOCK',
          channel: 'DEVICE',
          targets: [{ serialNumber: 'C02A' }],
          commandParam: { message: 'Lost', phoneNumber: '555' },
        },
      },
    });
  });

  it('accepts at most 100 targets and at least 1', async () => {
    const mk = (n: number) => Array.from({ length: n }, (_, i) => 'S' + i);
    const ok = await run({ command_type: 'DISABLE_LOST_MODE', serial_numbers: mk(100) });
    expect(ok.result.isError).toBe(false);
    expect(attrs(ok.calls[0]?.body).targets).toHaveLength(100);
    const many = await run({ command_type: 'DISABLE_LOST_MODE', serial_numbers: mk(101) });
    expect(many.result.json.error).toBe('validation_error');
    expect(many.calls).toHaveLength(0);
    const none = await run({ command_type: 'DISABLE_LOST_MODE', serial_numbers: [] });
    expect(none.result.json.error).toBe('validation_error');
  });

  it('rejects unknown command types and honours an explicit channel', async () => {
    const bad = await run({ command_type: 'NOPE', serial_numbers: ['C'] });
    expect(bad.result.json.error).toBe('validation_error');
    const ch = await run({
      command_type: 'PLAY_LOST_MODE_SOUND',
      serial_numbers: ['C'],
      channel: 'USER',
    });
    expect(attrs(ch.calls[0]?.body).channel).toBe('USER');
  });

  describe('per-type parameter validation', () => {
    const cases: [string, Record<string, unknown>, RegExp][] = [
      ['ENABLE_LOST_MODE', {}, /message or phone_number/],
      ['SET_RECOVERY_LOCK', {}, /new_password/],
      ['SET_FIRMWARE_PASSWORD', {}, /new_password/],
      ['ERASE_DEVICE', { message: 'x' }, /message.*not applicable|not applicable.*message/],
      ['CLEAR_PASSCODE', { new_password: 'x' }, /not applicable/],
      ['DEVICE_LOCK', { preserve_data_plan: true }, /not applicable/],
    ];
    it.each(cases)('%s with %j is a validation_error', async (type, extra, re) => {
      const r = await run(
        { command_type: type, serial_numbers: ['C'], confirm: true, ...extra },
        both,
      );
      expect(r.result.json.error).toBe('validation_error');
      expect(r.result.json.message).toMatch(re);
      expect(r.calls).toHaveLength(0);
    });

    it('maps params of each type to Apple camelCase keys', async () => {
      const send = async (type: string, extra: Record<string, unknown>) =>
        attrs(
          (await run({ command_type: type, serial_numbers: ['C'], confirm: true, ...extra }, both))
            .calls[0]?.body,
        ).commandParam;
      expect(await send('ENABLE_LOST_MODE', { message: 'm', footnote: 'f' })).toEqual({
        message: 'm',
        footnote: 'f',
      });
      expect(await send('ENABLE_LOST_MODE', { phone_number: '1' })).toEqual({ phoneNumber: '1' });
      expect(await send('SET_RECOVERY_LOCK', { new_password: 'n', current_password: 'c' })).toEqual(
        {
          newPassword: 'n',
          currentPassword: 'c',
        },
      );
      expect(await send('SET_FIRMWARE_PASSWORD', { new_password: 'n', password: 'p' })).toEqual({
        newPassword: 'n',
        password: 'p',
      });
      expect(
        await send('ERASE_DEVICE', { preserve_data_plan: true, disallow_proximity_setup: false }),
      ).toEqual({ preserveDataPlan: true, disallowProximitySetup: false });
      expect(await send('ROTATE_FILE_VAULT_KEY', { key_type: 'PERSONAL' })).toEqual({
        keyType: 'PERSONAL',
      });
    });

    it('omits commandParam when there are no params', async () => {
      const r = await run(
        { command_type: 'CLEAR_PASSCODE', serial_numbers: ['C'], confirm: true },
        both,
      );
      expect(attrs(r.calls[0]?.body)).not.toHaveProperty('commandParam');
    });
  });

  describe.each([
    ['ERASE_DEVICE', {}],
    ['CLEAR_PASSCODE', {}],
    ['SET_FIRMWARE_PASSWORD', { new_password: 'pw' }],
    ['SET_RECOVERY_LOCK', { new_password: 'pw' }],
    ['DEVICE_LOCK', { message: 'm' }],
    ['ENABLE_LOST_MODE', { message: 'm' }],
    ['ROTATE_FILE_VAULT_KEY', {}],
  ])('destructive %s', (type, extra) => {
    const args = { command_type: type, serial_numbers: ['C02A'], ...extra };
    it('is destructive_disabled when the flag is off, even with confirm', async () => {
      const r = await run({ ...args, confirm: true });
      expect(r.result.json.error).toBe('destructive_disabled');
      expect(r.calls).toHaveLength(0);
    });
    it('needs confirm when destructive is on', async () => {
      const r = await run(args, both);
      expect(r.result.json.error).toBe('confirmation_required');
      expect(r.result.json.message).toMatch(new RegExp(type));
      expect(r.result.json.message).toMatch(/C02A/);
      expect(r.calls).toHaveLength(0);
    });
    it('executes with confirm', async () => {
      const r = await run({ ...args, confirm: true }, both);
      expect(r.result.isError).toBe(false);
      expect(r.calls).toHaveLength(1);
    });
    it('dry_run previews without an HTTP call', async () => {
      const r = await run({ ...args, dry_run: true });
      expect(r.result.json).toMatchObject({
        dry_run: true,
        method: 'POST',
        path: '/v1/mdmCommandExecutions',
      });
      expect(r.calls).toHaveLength(0);
    });
  });

  describe.each(['DISABLE_LOST_MODE', 'PLAY_LOST_MODE_SOUND'])('non-destructive %s', (type) => {
    it('executes with writes on and neither destructive flag nor confirm', async () => {
      const r = await run({ command_type: type, serial_numbers: ['C'] });
      expect(r.result.isError).toBe(false);
      expect(r.calls).toHaveLength(1);
    });
  });

  it('redacts passwords in dry_run output', async () => {
    const r = await run({
      command_type: 'SET_FIRMWARE_PASSWORD',
      serial_numbers: ['C'],
      new_password: 'hunter2',
      current_password: 'old-secret',
      password: 'pw-3',
      dry_run: true,
    });
    const text = JSON.stringify(r.result.json);
    expect(text).not.toMatch(/hunter2|old-secret|pw-3/);
    expect(r.result.json.body.data.attributes.commandParam.newPassword).toBe('<redacted>');
  });

  it('is registered with writes on and absent with writes off', async () => {
    const api = fakeApi();
    const on = await connect(ALL_TOOLS, runtimeOptions({ allowWrites: true }), () => api.client);
    expect(await on.names()).toContain('execute_mdm_command');
    await on.close();
    const off = await connect(ALL_TOOLS, runtimeOptions(), () => api.client);
    expect(await off.names()).not.toContain('execute_mdm_command');
    await off.close();
  });

  it('is not available under school scope', async () => {
    const school = { scope: 'school.api', host: 'https://api-school.apple.com', allowWrites: true };
    const api = fakeApi();
    const mcp = await connect(ALL_TOOLS, runtimeOptions(school), () => api.client);
    expect(await mcp.names()).not.toContain('execute_mdm_command');
    await mcp.close();
  });
});

describe('execute_mdm_command unknown arguments', () => {
  it.each([
    ['ERASE_DEVICE', { preserve_dataplan: true }, 'preserve_dataplan'],
    ['ERASE_DEVICE', { preserveDataPlan: true }, 'preserveDataPlan'],
    ['ROTATE_FILE_VAULT_KEY', { keyType: 'PERSONAL' }, 'keyType'],
  ])('%s with misspelt %j is a validation_error, nothing sent', async (type, extra, key) => {
    const r = await run(
      { command_type: type, serial_numbers: ['C'], confirm: true, ...extra },
      both,
    );
    expect(r.result.json.error).toBe('validation_error');
    expect(r.result.json.message).toContain(key);
    expect(r.calls).toHaveLength(0);
  });
});
