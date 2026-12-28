import { DEFAULT_SETTINGS, type Chat, type Settings } from './types';

const SETTINGS_KEY = 'devdock.settings.v1';
const CHATS_KEY = 'devdock.chats.v1';

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const saved = JSON.parse(raw) as Partial<Settings>;
    return {
      ...DEFAULT_SETTINGS,
      ...saved,
      temperature: typeof saved.temperature === 'number' ? saved.temperature : DEFAULT_SETTINGS.temperature,
      historyRounds:
        typeof saved.historyRounds === 'number' && Number.isFinite(saved.historyRounds)
          ? Math.min(200, Math.max(1, Math.round(saved.historyRounds)))
          : DEFAULT_SETTINGS.historyRounds,
      localCtx:
        typeof saved.localCtx === 'number' && Number.isFinite(saved.localCtx)
          ? Math.min(32768, Math.max(1024, Math.round(saved.localCtx)))
          : DEFAULT_SETTINGS.localCtx,
      localTopP:
        typeof saved.localTopP === 'number' && Number.isFinite(saved.localTopP)
          ? Math.min(1, Math.max(0.1, saved.localTopP))
          : DEFAULT_SETTINGS.localTopP,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    /* 存储被禁用时忽略，内存里照常可用 */
  }
}

export function loadChats(): Chat[] {
  try {
    const raw = localStorage.getItem(CHATS_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as Chat[];
    if (!Array.isArray(list)) return [];
    return list
      .filter((c) => c && typeof c.id === 'string' && Array.isArray(c.messages))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch {
    return [];
  }
}

export function saveChats(chats: Chat[]): void {
  try {
    localStorage.setItem(CHATS_KEY, JSON.stringify(chats));
  } catch {
    /* 超出配额时忽略，当前会话不丢 */
  }
}

export function uid(): string {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  } catch {
    /* ignore */
  }
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function formatChatTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  if (sameDay) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日`;
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

export function greeting(date = new Date()): string {
  const h = date.getHours();
  if (h < 5) return '夜深了';
  if (h < 9) return '早上好';
  if (h < 12) return '上午好';
  if (h < 14) return '中午好';
  if (h < 18) return '下午好';
  return '晚上好';
}
