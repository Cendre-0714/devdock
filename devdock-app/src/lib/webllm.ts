import type { Settings } from './types';
import { SYSTEM_PROMPT } from './prompt';
import type { WireMessage } from './api';

/**
 * 网页版自动加载模型（WebLLM/WebGPU）。
 * Ornith-1.5-9B 只有 GGUF 版，没有 MLC 编译版，GGUF 不能直接进 WebLLM；
 * 网页端改用现成最强的低拒绝 MLC 模型 Hermes-3-Llama-3.1-8B（q4f16_1，约 4.8GB 显存），
 * 设备内存偏低时自动降到 Qwen3-4B。安卓版仍是 Ornith GGUF + llama.cpp，两边模型不同。
 */
export const WEB_MODEL = {
  id: 'Hermes-3-Llama-3.1-8B-q4f16_1-MLC',
  label: 'Hermes-3-8B（网页版，WebGPU）',
  vramGb: 4.8,
  fallbackId: 'Qwen3-4B-q4f16_1-MLC',
  fallbackLabel: 'Qwen3-4B（网页版降级）',
} as const;

export type WebModelPhase = 'idle' | 'checking' | 'loading' | 'ready' | 'unsupported' | 'error';

export interface WebModelState {
  phase: WebModelPhase;
  progress: number; // 0-100
  text: string;
  modelId: string;
}

let state: WebModelState = { phase: 'idle', progress: 0, text: '', modelId: WEB_MODEL.id };
const listeners = new Set<(s: WebModelState) => void>();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let engine: any = null;
let loading: Promise<void> | null = null;

function setState(patch: Partial<WebModelState>) {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn(state));
}

export function webModelState(): WebModelState {
  return state;
}

export function onWebModelState(fn: (s: WebModelState) => void): () => void {
  listeners.add(fn);
  fn(state);
  return () => listeners.delete(fn);
}

function pickModelId(): string {
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const mobile = /Android|iPhone|iPad/i.test(navigator.userAgent);
  // 手机浏览器/低内存：8B 基本跑不动，降 4B 并在 UI 明说
  if (mobile || (typeof mem === 'number' && mem > 0 && mem < 8)) return WEB_MODEL.fallbackId;
  return WEB_MODEL.id;
}

/** 打开页面/选中本地模型时自动调用：检测 WebGPU → 下载缓存模型 → ready。 */
export function ensureWebModel(): Promise<void> {
  if (engine) return Promise.resolve();
  if (loading) return loading;
  loading = (async () => {
    setState({ phase: 'checking', text: '检测 WebGPU…' });
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    if (!gpu) {
      setState({
        phase: 'unsupported',
        text: '这个浏览器不支持 WebGPU，网页版模型跑不起来。请用桌面 Chrome/Edge 打开，或装安卓 App 用 Ornith 本地模型，或改选填 Key 的接口。',
      });
      throw new Error(state.text);
    }
    const adapter = await gpu.requestAdapter().catch(() => null);
    if (!adapter) {
      setState({
        phase: 'unsupported',
        text: 'WebGPU 拿不到显卡适配器（手机浏览器常见），网页版模型无法运行。请用桌面 Chrome/Edge，或装安卓 App，或改选填 Key 的接口。',
      });
      throw new Error(state.text);
    }
    const modelId = pickModelId();
    setState({ phase: 'loading', progress: 0, modelId, text: `正在自动下载并加载 ${modelId}（首次约 4-5 GB，之后走浏览器缓存）…` });
    try {
      const webllm = await import('@mlc-ai/web-llm');
      engine = await webllm.CreateMLCEngine(modelId, {
        initProgressCallback: (r: { progress: number; text: string }) =>
          setState({ phase: 'loading', progress: Math.round(r.progress * 100), text: r.text }),
      });
      setState({ phase: 'ready', progress: 100, text: `${modelId} 已加载，可离线聊（网页版模型与安卓 Ornith 不同，原因见设置说明）` });
    } catch (err) {
      engine = null;
      const msg = err instanceof Error ? err.message : String(err);
      setState({
        phase: 'error',
        text: `网页版模型加载失败（多半是显存/内存不足）：${msg.slice(0, 160)}。可换桌面浏览器、装安卓 App，或改选填 Key 的接口。`,
      });
      throw new Error(state.text);
    }
  })();
  loading.catch(() => {
    loading = null;
  });
  return loading;
}

export async function streamWebModelChat(opts: {
  settings: Settings;
  history: WireMessage[];
  signal: AbortSignal;
  onDelta: (text: string) => void;
  onReasoning: (text: string) => void;
}): Promise<void> {
  const { settings, history, signal, onDelta } = opts;
  await ensureWebModel();
  if (!engine) throw new Error(state.text || '网页版模型未就绪');
  const onAbort = () => {
    try {
      engine.interruptGenerate();
    } catch {
      /* ignore */
    }
  };
  signal.addEventListener('abort', onAbort);
  try {
    const chunks = await engine.chat.completions.create({
      messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...history],
      temperature: settings.temperature,
      top_p: settings.localTopP,
      stream: true,
    });
    for await (const chunk of chunks) {
      if (signal.aborted) {
        const e = new Error('aborted');
        e.name = 'AbortError';
        throw e;
      }
      const delta = chunk?.choices?.[0]?.delta?.content;
      if (delta) onDelta(String(delta));
    }
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}
