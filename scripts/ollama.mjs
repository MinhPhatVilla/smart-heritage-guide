import { spawn, execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

export async function selectModel(requested, models, pull, check) {
  const installed = models.find(({ name }) => name.toLowerCase() === requested.toLowerCase());
  const model = installed?.name ?? requested;
  if (!installed) await pull(model);
  await check(model);
  return model;
}

export function checkReply(result) {
  const text = result.message?.content?.trim();
  const normalized = text?.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (!text || result.done_reason === 'length' || !/(ho chi minh|hcm)/.test(normalized)) {
    throw new Error(result.error || 'Mô hình không trả lời đúng câu hỏi kiểm tra về TP.HCM');
  }
  return text;
}

export function readDevSettings(python, cwd) {
  return JSON.parse(execFileSync(python, [
    '-c',
    'import json; from app.core.config import settings as s; print(json.dumps(dict(url=s.OLLAMA_BASE_URL.rstrip("/"), requested=s.OLLAMA_CHAT_MODEL, tts=str(s.tts_models_dir_path))))',
  ], { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }));
}

// Called only by "npm run dev:ai". Keep the model/API settings in FastAPI.
export async function prepareOllama({url, requested}, children) {
  const endpoint = new URL(url);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname) || endpoint.protocol !== 'http:') {
    throw new Error('dev:ai chỉ tự khởi động Ollama trên máy này. Dùng npm run dev cho máy chủ riêng.');
  }
  const tags = async () => {
    const res = await fetch(url + '/api/tags', { signal: AbortSignal.timeout(2000) });
    if (!res.ok) throw new Error('Ollama HTTP ' + res.status);
    return (await res.json()).models;
  };
  function launch(args) {
    const child = spawn('ollama', args, {
      windowsHide: true, stdio: 'inherit', env: { ...process.env, OLLAMA_HOST: url },
    });
    children.push(child);
    return child;
  }
  let models;
  let server;
  let failure;
  for (let i = 0; i < 120; i++) {
    if (failure) throw new Error('Không chạy được ollama (' + failure.code + '). Kiểm tra Ollama trong PATH.');
    try {
      models = await tags();
      break;
    } catch (error) {
      // A server still discovering CUDA can accept requests but return 500.
      if (!server && error.cause?.code === 'ECONNREFUSED') {
        console.log('[AI] Khởi động Ollama trên ' + url);
        server = launch(['serve']);
        server.once('error', err => { failure = err; });
      }
      if (server && server.exitCode !== null) break;
      await delay(500);
    }
  }
  if (!models) throw new Error('Không kết nối được Ollama tại ' + url);
  async function pullModel(model) {
    console.log('[AI] Tải ' + model);
    await new Promise((resolve, reject) => {
      const pull = launch(['pull', model]);
      pull.once('error', reject);
      pull.once('exit', code => code === 0 ? resolve() : reject(new Error('Không tải được ' + model)));
    });
  }
  async function checkModel(model) {
    const response = await fetch(url + '/api/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(120000),
      body: JSON.stringify({
        model, stream: false,
        ...(model.toLowerCase().startsWith('qwen3.5:') ? { think: false } : {}),
        options: { num_ctx: 4096, num_predict: 80, temperature: 0 },
        messages: [{ role: 'user', content: 'Tư liệu DiGo: Dinh Độc Lập ở TP.HCM. Dinh Độc Lập ở thành phố nào? Chỉ trả lời tên thành phố.' }],
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Ollama HTTP ' + response.status);
    console.log('[AI] ' + model + ' trả lời thử: ' + checkReply(result));
  }
  return selectModel(requested, models, pullModel, checkModel);
}
