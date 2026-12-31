import fs from 'node:fs';
import path from 'node:path';

// Metro handles application source. Only restart it for configuration it reads at startup.
const metroConfig = /^(?:\.env(?:\.(?:local|development|development\.local))?|app\.json|(?:app|metro|babel)\.config\.[cm]?[jt]s|tsconfig\.json|package\.json)$/;

export function watchProject({ backendDir, mobileDir, onBackend, onMobile }) {
  const watchers = [];
  const timers = new Map();
  let modelWatcher;
  let modelPath;
  let configChanged = false;

  function schedule(callback, file, delay) {
    clearTimeout(timers.get(callback));
    timers.set(callback, setTimeout(() => {
      const refresh = callback === onBackend && configChanged;
      if (callback === onBackend) configChanged = false;
      callback(file, refresh);
    }, delay));
  }

  function watch(dir, recursive, handle) {
    const watcher = fs.watch(dir, { recursive }, (_, name) => {
      if (!name || /(?:^|[\\/])(?:__pycache__|\.git|node_modules)(?:[\\/]|$)|(?:~|\.(?:pyc|tmp|swp|part|download))$/i.test(name)) return;
      handle(name);
    });
    watcher.on('error', error => console.error('[watch]', error.message));
    return watcher;
  }

  const models = path.join(backendDir, 'models');
  function modelChanged(file) {
    schedule(onBackend, path.basename(file), 1800);
  }

  if (onBackend) {
    for (const folder of ['app', 'scripts']) {
      watchers.push(watch(path.join(backendDir, folder), true, name => {
        if (!/\.(?:py|json|ya?ml|toml|txt|csv)$/i.test(name)) return;
        if (folder === 'app' && name === path.join('core', 'config.py')) configChanged = true;
        schedule(onBackend, name, 450);
      }));
    }
    // Watch the directory so editors that replace .env atomically keep working.
    watchers.push(watch(backendDir, false, name => {
      if (name === '.env') {
        configChanged = true;
        schedule(onBackend, name, 650);
      } else if (name === 'models') {
        watchModels();
        modelChanged(name);
      }
    }));
  }
  if (onMobile) {
    watchers.push(watch(mobileDir, false, name => {
      if (metroConfig.test(name)) schedule(onMobile, name, 650);
    }));
  }

  let defaultModels;
  function watchModels() {
    defaultModels?.close();
    defaultModels = fs.existsSync(models) ? watch(models, true, modelChanged) : null;
  }
  if (onBackend) watchModels();

  return {
    setTtsDirectory(dir) {
      const resolved = path.resolve(backendDir, dir);
      if (resolved === modelPath && modelWatcher) return;
      modelWatcher?.close();
      modelWatcher = null;
      modelPath = resolved;
      if (resolved === models || resolved.startsWith(models + path.sep)) return;
      if (fs.existsSync(resolved)) modelWatcher = watch(resolved, true, modelChanged);
    },
    close() {
      for (const timer of timers.values()) clearTimeout(timer);
      for (const watcher of watchers) watcher.close();
      defaultModels?.close();
      modelWatcher?.close();
    }
  };
}

// Edits made during a model download are applied after it finishes, never in parallel.
export function serializeReload(reload) {
  let running = false;
  let pending;
  return async (file, configChanged = false) => {
    pending = { file, configChanged: configChanged || !!pending?.configChanged };
    if (running) return;
    running = true;
    try {
      while (pending) {
        const next = pending;
        pending = null;
        try {
          await reload(next.file, next.configChanged);
        } catch (error) {
          console.error('[watch]', error.message);
        }
      }
    } finally {
      running = false;
    }
  };
}
