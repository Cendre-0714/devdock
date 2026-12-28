import { LOCAL_MODEL, type Settings } from './types';
import { localState, streamLocalChat } from './local';
import { ensureWebModel, webModelState } from './webllm';
import { SYSTEM_PROMPT } from './prompt';

export interface WireMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

function chatUrl(baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '');
  if (/\/chat\/completions$/.test(base)) return base;
  return `${base}/chat/completions`;
}

function httpError(status: number, body: string): string {
  if (status === 401 || status === 403) return 'API Key 没通过校验（401），去设置里检查一下 Key 有没有填对。';
  if (status === 404) return '接口地址或模型名不对（404），检查一下 API 地址和模型 ID。';
  if (status === 429) return '请求太频繁或者额度用完了（429），等一会儿再试。';
  if (status >= 500) return `对方接口暂时出错了（${status}），稍后再试。`;
  const detail = body.replace(/\s+/g, ' ').trim().slice(0, 160);
  return `请求失败（${status}）${detail ? `：${detail}` : ''}`;
}

function networkError(): string {
  return '连不上这个接口：检查 API 地址有没有写错、网络是否通畅，以及这个服务是否允许网页直接调用。';
}

export async function streamChat(opts: {
  settings: Settings;
  history: WireMessage[];
  signal: AbortSignal;
  onDelta: (text: string) => void;
  onReasoning: (text: string) => void;
}): Promise<void> {
  const { settings, history, signal, onDelta, onReasoning } = opts;
  if (settings.provider === LOCAL_MODEL.providerId) {
    return streamLocalChat(opts);
  }

  let res: Response;
  try {
    res = await fetch(chatUrl(settings.baseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: settings.model.trim(),
        messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...history],
        temperature: settings.temperature,
        stream: true,
      }),
      signal,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new Error(networkError());
  }

  if (!res.ok) {
    let body = '';
    try {
      body = await res.text();
    } catch {
      /* ignore */
    }
    throw new Error(httpError(res.status, body));
  }
  if (!res.body) throw new Error('这个接口没有返回内容，检查一下 API 地址。');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const handleLine = (rawLine: string): boolean => {
    const line = rawLine.trim();
    if (!line || !line.startsWith('data:')) return false;
    const data = line.slice(5).trim();
    if (!data) return false;
    if (data === '[DONE]') return true;
    try {
      const json = JSON.parse(data);
      const delta = json?.choices?.[0]?.delta;
      if (delta?.reasoning_content) onReasoning(String(delta.reasoning_content));
      if (delta?.content) onDelta(String(delta.content));
    } catch {
      /* 不完整的一行，忽略 */
    }
    return false;
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx = buffer.indexOf('\n');
    while (idx >= 0) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 1);
      if (handleLine(line)) return;
      idx = buffer.indexOf('\n');
    }
  }
  if (buffer.trim()) handleLine(buffer);
}

export async function testConnection(settings: Settings): Promise<{ ok: boolean; message: string }> {
  if (settings.provider === LOCAL_MODEL.providerId) {
    const st = localState();
    if (!st.available) {
      try { await ensureWebModel(); return { ok: true, message: webModelState().text }; }
      catch { return { ok: false, message: webModelState().text }; }
    }
    if (!st.downloaded) return { ok: false, message: '本地模型还没下载，先点下方下载（5.63 GB）' };
    return { ok: true, message: '本地模型已就绪，可以离线聊了' };
  }
  if (!settings.baseUrl.trim()) return { ok: false, message: '先填 API 地址' };
  if (!settings.model.trim()) return { ok: false, message: '先填模型 ID' };
  if (!settings.apiKey.trim()) return { ok: false, message: '先填 API Key' };

  try {
    const res = await fetch(chatUrl(settings.baseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: settings.model.trim(),
        messages: [{ role: 'user', content: 'ping' }],
        // 推理模型 max_tokens 太小会在思考阶段就被截断报错，留足余量
        max_tokens: 256,
        stream: false,
      }),
    });
    if (!res.ok) {
      let body = '';
      try {
        body = await res.text();
      } catch {
        /* ignore */
      }
      return { ok: false, message: httpError(res.status, body) };
    }
    return { ok: true, message: '连接正常，可以开始聊了' };
  } catch {
    return { ok: false, message: networkError() };
  }
}
