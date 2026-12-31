// node --test infra/terraform/prod/cdn-cutoff/index.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cutOff } from './index.mjs';

/** A fake CloudFront with one distribution; keeps every update it was sent. */
function fakeCloudFront(enabled) {
  const config = { CallerReference: 'ref', Comment: 'mollu-prod assets', Enabled: enabled, Origins: { Quantity: 1 } };
  const updates = [];
  return {
    updates,
    get: async (id) => {
      assert.equal(id, 'E123');
      return { DistributionConfig: structuredClone(config), ETag: 'etag-1' };
    },
    update: async (input) => {
      updates.push(input);
      return {};
    },
  };
}

const alarm = (state) => ({
  source: 'aws.cloudwatch',
  alarmData: { alarmName: 'mollu-prod-assets-cutoff-bytes-hour', state: { value: state } },
});

test('an alarm switches the distribution off and sends the rest of the config back as it was', async () => {
  const cf = fakeCloudFront(true);
  const result = await cutOff(alarm('ALARM'), cf, 'E123');
  assert.equal(result.result, 'switched off');
  assert.deepEqual(cf.updates, [
    {
      Id: 'E123',
      IfMatch: 'etag-1',
      DistributionConfig: { CallerReference: 'ref', Comment: 'mollu-prod assets', Enabled: false, Origins: { Quantity: 1 } },
    },
  ]);
});

test('an alarm while it is already off writes nothing', async () => {
  const cf = fakeCloudFront(false);
  const result = await cutOff(alarm('ALARM'), cf, 'E123');
  assert.equal(result.result, 'already off');
  assert.deepEqual(cf.updates, []);
});

test('the test event writes the config back unchanged', async () => {
  const cf = fakeCloudFront(true);
  await cutOff({ test: true }, cf, 'E123');
  assert.equal(cf.updates.length, 1);
  assert.equal(cf.updates[0].IfMatch, 'etag-1');
  assert.equal(cf.updates[0].DistributionConfig.Enabled, true);
});

test('any other event fails and changes nothing', async () => {
  for (const event of [{}, null, { test: 'true' }, alarm('OK'), { alarmData: { state: { value: 'ALARM' } } }]) {
    const cf = fakeCloudFront(true);
    await assert.rejects(cutOff(event, cf, 'E123'));
    assert.deepEqual(cf.updates, []);
  }
});
