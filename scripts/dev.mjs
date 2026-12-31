import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { serializeReload, watchProject } from './dev-watch.mjs';
import { prepareOllama, readDevSettings } from './ollama.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const backendDir = path.join(rootDir, 'backend');
const mobileDir = path.join(rootDir, 'mobile');

const args = new Set(process.argv.slice(2));
const isWin = process.platform === 'win32';
const runBackend = !args.has('--web-only');
const runMobile = !args.has('--backend-only');
const openWebOnly = args.has('--web-only');

const COLORS = {
  reset: '\x1b[0m',
  dim: '\x1b[2m',
  cyan: '\x1b[36m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
};

function detectLanIp() {
  const interfaces = os.networkInterfaces();
  const virtualPattern = /vmware|vmnet|virtualbox|vbox|vethernet|wsl|hyper-v|zerotier|tailscale|wireguard|docker|hamachi|loopback|bluetooth/i;
  const preferredPattern = /wi-fi|wifi|wlan|en0|ethernet/i;

  const candidates = [];
  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!addrs || virtualPattern.test(name)) continue;
    for (const info of addrs) {
      if (info.family !== 'IPv4' || info.internal) continue;
      if (info.address.startsWith('169.254.')) continue;
      const priority = preferredPattern.test(name) ? 0 : 1;
      candidates.push({ name, address: info.address, priority });
    }
  }
  candidates.sort((a, b) => a.priority - b.priority);
  return candidates[0]?.address ?? null;
}

function resolveBackendPython() {
  const candidates = isWin
    ? [
        path.join(backendDir, '.venv', 'Scripts', 'python.exe'),
        path.join(backendDir, 'venv', 'Scripts', 'python.exe'),
        'python',
      ]
    : [
        path.join(backendDir, '.venv', 'bin', 'python'),
        path.join(backendDir, 'venv', 'bin', 'python'),
        'python3',
        'python',
      ];

  for (const candidate of candidates) {
    if (!candidate.includes(path.sep) || fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return isWin ? 'python' : 'python3';
}

function prefixStream(stream, tag, color, target) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      target.write(`${color}[${tag}]${COLORS.reset} ${line}\n`);
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) {
      target.write(`${color}[${tag}]${COLORS.reset} ${buffer}\n`);
    }
  });
}

const children = [];
let watcher;
let shuttingDown = false;

function killTree(child) {
  if (!child || child.exitCode !== null || child.signalCode || !child.pid) return;
  if (child === backendChild) {
    child.stdin.end();
  } else if (isWin) {
    const task = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    task.on('error', () => child.kill());
    task.on('exit', code => { if (code) child.kill(); });
  } else {
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore if already exited
    }
  }
}

async function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  watcher?.close();
  console.log(`\n${COLORS.yellow}Đang dừng toàn bộ tiến trình Smart Heritage Guide...${COLORS.reset}`);
  for (const child of children) {
    killTree(child);
  }
  await Promise.race([
    Promise.all(children.filter(c => c.pid && c.exitCode === null && !c.signalCode)
      .map(c => new Promise(resolve => c.once('exit', resolve)))),
    new Promise(resolve => setTimeout(resolve, 7000)),
  ]);
  process.exit(exitCode);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));


const lanIp = detectLanIp();

console.log(`${COLORS.dim}======================================================${COLORS.reset}`);
console.log(`  Smart Heritage Guide — Dev Launcher`);
console.log('  Đang khởi động. Đường dẫn sẽ hiện khi từng dịch vụ sẵn sàng.');
console.log(`  Nhấn Ctrl + C để tắt cùng lúc cả Backend & Mobile.`);
console.log(`${COLORS.dim}======================================================${COLORS.reset}\n`);

const pythonBin = resolveBackendPython();
const withAI = args.has('--ai');
let backendChild, mobileChild, settings, preparedModel;

async function announceReady(child, url, message) {
  while (!shuttingDown && !child.restarting && child.pid && child.exitCode === null && !child.signalCode) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
      await res.body?.cancel();
      if (res.ok && !shuttingDown && !child.restarting && child.exitCode === null) {
        console.log(message);
        return;
      }
    } catch {
      // The port is not listening yet.
    }
    await delay(600);
  }
}

async function stopService(child) {
  if (!child) return;
  if (child.exitCode === null && !child.signalCode && child.pid) {
    const exited = new Promise(resolve => child.once('exit', resolve));
    killTree(child);
    await exited;
  }
  const index = children.indexOf(child);
  if (index >= 0) children.splice(index, 1);
}

const reloadBackend = serializeReload(async (file, configChanged) => {
  if (shuttingDown) return;
  if (file) console.log('[backend] Đang cập nhật sau khi thay đổi ' + file);
  if (!settings || configChanged) {
    try {
      const next = readDevSettings(pythonBin, backendDir);
      watcher.setTtsDirectory(next.tts);
      if (withAI && (next.url !== settings?.url || next.requested !== settings?.requested)) {
        preparedModel = await prepareOllama(next, children);
      }
      settings = next;
    } catch (error) {
      settings = undefined;
      console.error('[backend] Chưa nạp được cấu hình. Kiểm tra backend/.env rồi lưu lại.', error.message);
      return;
    }
  }
  if (shuttingDown) return;
  if (backendChild) backendChild.restarting = true;
  await stopService(backendChild);
  if (shuttingDown) return;
  // One watcher owns the backend, including model files and .env.
  backendChild = spawn(
    pythonBin,
    ['-m', 'scripts.dev_server'],
    {
      cwd: backendDir,
      env: withAI ? { ...process.env, OLLAMA_ENABLED: 'true', OLLAMA_CHAT_MODEL: preparedModel } : process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    }
  );
  prefixStream(backendChild.stdout, 'backend', COLORS.cyan, process.stdout);
  prefixStream(backendChild.stderr, 'backend', COLORS.cyan, process.stderr);
  backendChild.on('error', error => console.error('[backend]', error.message));
  backendChild.on('exit', code => {
    if (!shuttingDown && code && !backendChild.restarting) {
      console.error('[backend] Đã dừng. Sửa và lưu mã để chạy lại.');
    }
  });
  children.push(backendChild);
  void announceReady(backendChild, 'http://127.0.0.1:8000/demo-control',
    '[backend] Demo http://localhost:8000/demo-control  ·  API http://localhost:8000/docs');
});

const reloadMobile = serializeReload(async file => {
  if (shuttingDown) return;
  if (file) console.log('[Expo] Đang cập nhật sau khi thay đổi ' + file);
  if (mobileChild) mobileChild.restarting = true;
  await stopService(mobileChild);
  if (shuttingDown) return;
  const expoCli = path.join(mobileDir, 'node_modules', 'expo', 'bin', 'cli');
  mobileChild = spawn(process.execPath, [
    expoCli, 'start', ...(openWebOnly ? ['--web'] : []), '--port', '8081',
  ], {
    cwd: mobileDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      ...(lanIp ? {
        REACT_NATIVE_PACKAGER_HOSTNAME: lanIp,
        EXPO_PUBLIC_API_BASE_URL: `http://${lanIp}:8000`,
      } : {}),
    },
  });
  mobileChild.on('error', error => console.error('[Expo]', error.message));
  mobileChild.on('exit', code => {
    if (!shuttingDown && !mobileChild.restarting) shutdown(code ?? 0);
  });
  children.push(mobileChild);
  void announceReady(mobileChild, 'http://127.0.0.1:8081/',
    `[Expo] Web http://localhost:8081  ·  Expo Go exp://${lanIp ?? 'localhost'}:8081`);
});

watcher = watchProject({
  backendDir, mobileDir,
  onBackend: runBackend ? reloadBackend : null,
  onMobile: runMobile ? reloadMobile : null,
});
await Promise.all([runBackend && reloadBackend(''), runMobile && reloadMobile('')]);
