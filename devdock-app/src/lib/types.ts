export type Role = 'user' | 'assistant';

export type CompareStatus = 'streaming' | 'done' | 'error' | 'stopped';

/** 对比模式里单个模型的回答 */
export interface CompareAnswer {
  id: string;
  profileId: string;
  /** 档案名，如 DeepSeek */
  label: string;
  /** 模型 ID */
  model: string;
  content: string;
  reasoning?: string;
  status: CompareStatus;
  errorText?: string;
  startedAt: number;
  elapsedMs?: number;
}

export interface ChatMessage {
  id: string;
  role: Role;
  content: string;
  reasoning?: string;
  error?: boolean;
  ts: number;
  /** 对比模式的并排回答；未选中的对比轮次不进主历史，选中后 content=选中回答 */
  compare?: { answers: CompareAnswer[]; chosenId?: string };
}

/** 一个可独立配置的供应商档案（对比模式多选的对象） */
export interface ProviderProfile {
  id: string;
  name: string;
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface Chat {
  id: string;
  title: string;
  messages: ChatMessage[];
  updatedAt: number;
}

export interface Settings {
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  /** 发送时携带的最近对话轮数（1 轮 = 1 问 1 答） */
  historyRounds: number;
  /** 本地模型上下文长度 */
  localCtx: number;
  /** 本地模型 top_p */
  localTopP: number;
  /** 对比模式的供应商档案（每个可独立填地址/Key/模型） */
  profiles: ProviderProfile[];
  /** 对比模式勾选的档案 id */
  compareProfileIds: string[];
}

/** 本地模型预置（开箱配置，用户不用手填）。
 * 核实 2026-12-28：HF 仓 mradermacher/Ornith-1.5-9B-uncensored-GGUF，
 * Q4_K_M 文件 Ornith-1.5-9B-uncensored.Q4_K_M.gguf，5.63GB，qwen35 架构，
 * 训练上下文 262144；ChatML 模板（Qwen 系）。 */
export const LOCAL_MODEL = {
  providerId: 'local-ornith',
  name: '本地模型 Ornith-1.5-9B 无审查',
  modelId: 'Ornith-1.5-9B-uncensored.Q4_K_M',
  fileName: 'Ornith-1.5-9B-uncensored.Q4_K_M.gguf',
  sizeBytes: 5630000000,
  sizeLabel: '5.63 GB',
  downloadUrl:
    'https://huggingface.co/mradermacher/Ornith-1.5-9B-uncensored-GGUF/resolve/main/Ornith-1.5-9B-uncensored.Q4_K_M.gguf',
  mirrorUrl:
    'https://hf-mirror.com/mradermacher/Ornith-1.5-9B-uncensored-GGUF/resolve/main/Ornith-1.5-9B-uncensored.Q4_K_M.gguf',
  trainedCtx: 262144,
  minRamGb: 12,
} as const;

export const PRESETS: { id: string; name: string; baseUrl: string; model: string; hint: string }[] = [
  {
    id: LOCAL_MODEL.providerId,
    name: LOCAL_MODEL.name,
    baseUrl: '',
    model: LOCAL_MODEL.modelId,
    hint: '模型下载到手机本地运行（5.63 GB），不用 Key、不联网；安卓下载 Ornith 离线跑；网页自动加载 Hermes-3-8B（WebGPU）',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    hint: '接口地址和模型 ID 可在服务商控制台里查到',
  },
  {
    id: 'qwen',
    name: '通义千问（兼容模式）',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    hint: '通义千问的兼容接口同样采用 OpenAI 格式',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    hint: '需要能访问该接口的网络环境',
  },
  {
    id: 'custom',
    name: '自定义接口',
    baseUrl: '',
    model: '',
    hint: '任何兼容 OpenAI /chat/completions 的接口都能填',
  },
];

/** 由预置供应商生成默认档案列表 */
export function defaultProfiles(): ProviderProfile[] {
  return PRESETS.map((p) => ({
    id: p.id,
    name: p.name,
    provider: p.id,
    baseUrl: p.baseUrl,
    apiKey: '',
    model: p.model,
  }));
}

/** 档案是否已配置到能发请求（本地模型不用 Key） */
export function profileConfigured(p: ProviderProfile): boolean {
  if (p.provider === LOCAL_MODEL.providerId) return true;
  return Boolean(p.baseUrl.trim() && p.apiKey.trim() && p.model.trim());
}

export const DEFAULT_SETTINGS: Settings = {
  provider: 'deepseek',
  baseUrl: PRESETS[1].baseUrl,
  apiKey: '',
  model: PRESETS[1].model,
  temperature: 0.6,
  historyRounds: 20,
  localCtx: 4096,
  localTopP: 0.95,
  profiles: defaultProfiles(),
  compareProfileIds: ['deepseek', LOCAL_MODEL.providerId],
};
