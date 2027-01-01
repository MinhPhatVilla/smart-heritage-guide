import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { serializeReload, watchProject } from './dev-watch.mjs';

test('edits during model preparation queue one reload and retain the configuration change', async () => {
  let finish;
  const preparing = new Promise(resolve => { finish = resolve; });
  const events = [];
  const reload = serializeReload(async (file, configChanged) => {
    events.push([file, configChanged]);
    await preparing;
  });
  const first = reload('first.py');
  await reload('.env', true);
  await reload('last.py');
  assert.equal(events.length, 1);
  finish();
  await first;
  assert.deepEqual(events, [['first.py', false], ['last.py', true]]);
});

test('route changes to the right service and ignore Metro source, HTML and bytecode', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'digo-watch-'));
  const backendDir = path.join(root, 'backend');
  const mobileDir = path.join(root, 'mobile');
  for (const dir of ['backend/app', 'backend/scripts', 'backend/models/tts', 'voices', 'mobile']) {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
  }
  const backend = [], mobile = [];
  const watcher = watchProject({
    backendDir, mobileDir,
    onBackend: (file, config) => backend.push([file, config]),
    onMobile: file => mobile.push(file),
  });
  t.after(() => {
    watcher.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  watcher.setTtsDirectory(path.join(root, 'voices'));
  const save = file => fs.writeFileSync(path.join(root, file), 'test');
  save('mobile/App.tsx');
  save('backend/app/demo_control.html');
  save('backend/app/main.pyc');
  await delay(900);
  assert.deepEqual([backend, mobile], [[], []]);
  save('backend/.env');
  save('mobile/babel.config.js');
  await delay(1100);
  assert.deepEqual(backend, [['.env', true]]);
  assert.deepEqual(mobile, ['babel.config.js']);
  save('backend/app/main.py');
  await delay(900);
  assert.deepEqual(backend[1], ['main.py', false]);
  save('backend/models/tts/model.onnx');
  save('backend/models/tts/model.onnx.json');
  await delay(2300);
  assert.equal(backend.length, 3);
  save('voices/voices.bin');
  await delay(2300);
  assert.deepEqual(backend[3], ['voices.bin', false]);
});
