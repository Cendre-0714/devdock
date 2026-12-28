import { LOCAL_MODEL, type Settings } from './types';
import { SYSTEM_PROMPT } from './prompt';
import type { WireMessage } from './api';
import { streamWebModelChat } from './webllm';

/**
 * 本地模型桥（安卓壳注入 window.DevDockLocal）。
 * 纯网页环境没有桥：走 WebLLM/WebGPU 自动加载 Hermes-3-8B MLC（见 webllm.ts），
 * 与安卓 Ornith GGUF 不是同一个模型，UI 明说。
 */
export interface LocalState {
  available: boolean;
  downloaded: boolean;
  downloading: boolean;
  /** 0-100 */
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
  totalRamGb: number;
  loaded: boolean;
  error?: string;
}

interface Bridge {
  getState(): string;
  downloadModel(url: string, mirrorUrl: string, fileName: string, expectedBytes: number): void;
  cancelDownload(): void;
  deleteModel(): void;
  chatStream(requestJson: string): void;
  stop(): void;
}

declare global {
  interface Window {
    DevDockLocal?: Bridge;
    __devdockLocalEvent?: (json: string) => void;
  }
}

export function localBridge(): Bridge | null {
  return typeof window !== 'undefined' && window.DevDockLocal ? window.DevDockLocal : null;
}

export function localState(): LocalState {
  const b = localBridge();
  if (!b) {
    return {
      available: false,
      downloaded: false,
      downloading: false,
      progress: 0,
      downloadedBytes: 0,
      totalBytes: LOCAL_MODEL.sizeBytes,
      totalRamGb: 0,
      loaded: false,
    };
  }
  try {
    const s = JSON.parse(b.getState()) as Partial<LocalState>;
    return {
      available: true,
      downloaded: Boolean(s.downloaded),
      downloading: Boolean(s.downloading),
      progress: typeof s.progress === 'number' ? s.progress : 0,
      downloadedBytes: s.downloadedBytes ?? 0,
      totalBytes: s.totalBytes ?? LOCAL_MODEL.sizeBytes,
      totalRamGb: s.totalRamGb ?? 0,
      loaded: Boolean(s.loaded),
      error: s.error,
    };
  } catch {
    return {
      available: true,
      downloaded: false,
      downloading: false,
      progress: 0,
      downloadedBytes: 0,
      totalBytes: LOCAL_MODEL.sizeBytes,
      totalRamGb: 0,
      loaded: false,
      error: '读取本地模型状态失败',
    };
  }
}

export function startLocalDownload(): void {
  localBridge()?.downloadModel(
    LOCAL_MODEL.downloadUrl,
    LOCAL_MODEL.mirrorUrl,
    LOCAL_MODEL.fileName,
    LOCAL_MODEL.sizeBytes,
  );
}

export function cancelLocalDownload(): void {
  localBridge()?.cancelDownload();
}

export function deleteLocalModel(): void {
  localBridge()?.deleteModel();
}

/** ChatML 组装（Qwen 系模板）；思考段 <think>…</think> 分流到 reasoning。 */
export function buildChatML(history: WireMessage[]): string {
  let out = `<|im_start|>system\n${SYSTEM_PROMPT}<|im_end|>\n`;
  for (const m of history) out += `<|im_start|>${m.role}\n${m.content}<|im_end|>\n`;
  out += '<|im_start|>assistant\n';
  return out;
}

export async function streamLocalChat(opts: {
  settings: Settings;
  history: WireMessage[];
  signal: AbortSignal;
  onDelta: (text: string) => void;
  onReasoning: (text: string) => void;
}): Promise<void> {
  const { settings, history, signal, onDelta, onReasoning } = opts;
  const bridge = localBridge();
  if (!bridge) {
    // 纯网页：自动加载 WebLLM 模型（Hermes-3-8B MLC；Ornith 只有 GGUF 无 MLC 版）
    return streamWebModelChat(opts);
  }
  const st = localState();
  if (!st.downloaded) {
    throw new Error('本地模型还没下载完。去设置里点「下载模型」（5.63 GB，建议 Wi-Fi），下完就能离线聊。');
  }

  await new Promise<void>((resolve, reject) => {
    let inThink = false;
    let pending = '';
    const feed = (text: string) => {
      pending += text;
      for (;;) {
        if (!inThink) {
          const i = pending.indexOf('<think>');
          if (i < 0) {
            // 保留尾部，防标签被 token 切开
            const keep = Math.min(pending.length, 7);
            const emit = pending.slice(0, pending.length - keep);
            pending = pending.slice(pending.length - keep);
            if (emit) onDelta(emit);
            return;
          }
          if (i > 0) onDelta(pending.slice(0, i));
          pending = pending.slice(i + 7);
          inThink = true;
        } else {
          const i = pending.indexOf('</think>');
          if (i < 0) {
            const keep = Math.min(pending.length, 8);
            const emit = pending.slice(0, pending.length - keep);
            pending = pending.slice(pending.length - keep);
            if (emit) onReasoning(emit);
            return;
          }
          if (i > 0) onReasoning(pending.slice(0, i));
          pending = pending.slice(i + 8);
          inThink = false;
        }
      }
    };
    const flush = () => {
      if (!pending) return;
      if (inThink) onReasoning(pending);
      else onDelta(pending);
      pending = '';
    };
    const cleanup = () => {
      window.__devdockLocalEvent = undefined;
      signal.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      bridge.stop();
      cleanup();
      const e = new Error('aborted');
      e.name = 'AbortError';
      reject(e);
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort);
    window.__devdockLocalEvent = (json: string) => {
      try {
        const ev = JSON.parse(json) as { type: string; text?: string; message?: string };
        if (ev.type === 'token' && ev.text) feed(ev.text);
        else if (ev.type === 'done') {
          flush();
          cleanup();
          resolve();
        } else if (ev.type === 'error') {
          flush();
          cleanup();
          reject(new Error(ev.message || '本地模型生成出错'));
        }
      } catch {
        /* 忽略坏事件 */
      }
    };
    bridge.chatStream(
      JSON.stringify({
        prompt: buildChatML(history),
        temperature: settings.temperature,
        topP: settings.localTopP,
        ctx: settings.localCtx,
        maxTokens: 2048,
      }),
    );
  });
}
