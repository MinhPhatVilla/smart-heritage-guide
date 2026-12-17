import test from 'node:test';
import assert from 'node:assert/strict';
import { checkReply, selectModel } from './ollama.mjs';

const local = 'qwen3.5:2b-q4_K_M';

test('download and verify the configured model when missing', async () => {
  const calls = [];
  const actual = await selectModel(local, [], name => calls.push(['pull', name]),
    name => calls.push(['chat', name]));
  assert.equal(actual, local);
  assert.deepEqual(calls, [['pull', local], ['chat', local]]);
});

test('reuse the installed quantization case-insensitively', async () => {
  const actual = await selectModel(local.toLowerCase(), [{ name: local }], assert.fail,
    name => assert.equal(name, local));
  assert.equal(actual, local);
});

test('report download and warm-up errors without silently switching models', async () => {
  const fail = () => { throw new Error('failed'); };
  await assert.rejects(selectModel('custom', [{ name: local }], fail, assert.fail), /failed/);
  await assert.rejects(selectModel(local, [{ name: local }], assert.fail, fail), /failed/);
});

test('reject empty, repetitive and truncated preflight replies', () => {
  for (const content of ['', 'Đ. Đ. Đ.', '222222222', 'Không biết']) {
    assert.throws(() => checkReply({message: {content}}));
  }
  assert.throws(() => checkReply({done_reason: 'length', message: {content: 'TP.HCM'}}));
  for (const content of ['TP.HCM', 'Thành phố Hồ Chí Minh']) {
    assert.equal(checkReply({done_reason: 'stop', message: {content}}), content);
  }
});
