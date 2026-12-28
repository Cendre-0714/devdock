import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Columns2,
  Copy,
  PanelLeft,
  RotateCcw,
  Settings2,
  Square,
  SquarePen,
} from 'lucide-react';
import Markdown from './components/Markdown';
import Composer from './components/Composer';
import SettingsSheet from './components/SettingsSheet';
import Sidebar, { BrandMark } from './components/Sidebar';
import Welcome from './components/Welcome';
import { loadChats, loadSettings, saveChats, saveSettings, uid } from './lib/storage';
import { streamChat } from './lib/api';
import { ensureWebModel } from './lib/webllm';
import {
  LOCAL_MODEL,
  profileConfigured,
  type Chat,
  type ChatMessage,
  type CompareAnswer,
  type ProviderProfile,
  type Settings,
} from './lib/types';

function makeTitle(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 20 ? `${clean.slice(0, 20)}…` : clean || '新对话';
}

/** 粗估 token 数：中文约 1 字 1 个，英文约 4 字符 1 个 */
function estTokens(text: string): number {
  if (!text) return 0;
  const cjk = (text.match(/[　-鿿豈-﫿]/g) || []).length;
  return Math.max(1, Math.ceil(cjk + (text.length - cjk) / 4));
}

function formatElapsed(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export default function App() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [chats, setChats] = useState<Chat[]>(() => loadChats());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [compareMode, setCompareMode] = useState(false);
  const [compareStreaming, setCompareStreaming] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const compareAbortsRef = useRef(new Map<string, AbortController>());
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const toastTimer = useRef<number | null>(null);

  const activeChat = useMemo(() => chats.find((c) => c.id === activeId) ?? null, [chats, activeId]);
  const configured =
    settings.provider === LOCAL_MODEL.providerId ||
    Boolean(settings.baseUrl.trim() && settings.apiKey.trim() && settings.model.trim());

  useEffect(() => saveSettings(settings), [settings]);
  // 网页版选中本地模型：打开页面自动加载 WebLLM 模型（安卓内走 llama.cpp 桥，不触发）
  useEffect(() => {
    if (settings.provider !== LOCAL_MODEL.providerId) return;
    if ((window as Window & { DevDockLocal?: unknown }).DevDockLocal) return;
    void ensureWebModel().catch(() => undefined);
  }, [settings.provider]);
  useEffect(() => saveChats(chats), [chats]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  useEffect(() => {
    stickRef.current = true;
    const el = scrollRef.current;
    if (!el) return;
    const hasMessages = (chats.find((c) => c.id === activeId)?.messages.length ?? 0) > 0;
    el.scrollTop = hasMessages ? el.scrollHeight : 0;
  }, [activeId]);

  useEffect(() => {
    if (!stickRef.current) return;
    const el = scrollRef.current;
    if (!el || !activeChat?.messages.length) return;
    el.scrollTop = el.scrollHeight;
  }, [activeChat?.messages]);

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2400);
  };

  const patchMessage = (chatId: string, msgId: string, fn: (m: ChatMessage) => ChatMessage) => {
    setChats((prev) =>
      prev.map((c) =>
        c.id === chatId
          ? { ...c, messages: c.messages.map((m) => (m.id === msgId ? fn(m) : m)), updatedAt: Date.now() }
          : c,
      ),
    );
  };

  const stopStreaming = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    for (const ctrl of compareAbortsRef.current.values()) ctrl.abort();
  };

  /** 组装发送历史：报错不进、未选中的对比轮次不进；只带最近 N 轮 */
  const buildWire = (historyWithUser: ChatMessage[]) => {
    const rounds = Math.min(200, Math.max(1, settings.historyRounds || 20));
    const usable = historyWithUser.filter(
      (m) => !m.error && m.content.trim().length > 0 && (!m.compare || m.compare.chosenId),
    );
    const tail = usable.slice(-rounds * 2);
    while (tail.length && tail[0].role !== 'user') tail.shift();
    return tail.map((m) => ({ role: m.role, content: m.content }));
  };

  const runCompletion = async (chatId: string, historyWithUser: ChatMessage[], assistantId: string) => {
    setStreaming(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const wire = buildWire(historyWithUser);

    let sawText = false;
    let sawReasoning = false;
    try {
      await streamChat({
        settings,
        history: wire,
        signal: ctrl.signal,
        onDelta: (d) => {
          sawText = true;
          patchMessage(chatId, assistantId, (m) => ({ ...m, content: m.content + d }));
        },
        onReasoning: (d) => {
          sawReasoning = true;
          patchMessage(chatId, assistantId, (m) => ({ ...m, reasoning: (m.reasoning || '') + d }));
        },
      });
      if (!sawText) {
        patchMessage(chatId, assistantId, (m) => {
          if (m.content) return m;
          // 只有思考过程没正文不算没返回：保留思考，给一句说明（不标 error）
          if (sawReasoning || m.reasoning?.trim())
            return { ...m, content: '（模型只返回了思考过程，没有正文。点重试再来一次，或换个问法。）' };
          return { ...m, error: true, content: '模型这次没返回内容，点重试再来一次。' };
        });
      }
    } catch (err) {
      const name = (err as Error).name;
      if (name === 'AbortError') {
        setChats((prev) =>
          prev.map((c) =>
            c.id === chatId
              ? {
                  ...c,
                  messages: c.messages.filter((m) => !(m.id === assistantId && !m.content.trim() && !m.reasoning?.trim())),
                }
              : c,
          ),
        );
      } else {
        const message = (err as Error).message || '请求出错了';
        patchMessage(chatId, assistantId, (m) => ({ ...m, error: true, content: m.content || message }));
      }
    } finally {
      if (abortRef.current === ctrl) abortRef.current = null;
      setStreaming(false);
    }
  };

  const patchAnswer = (
    chatId: string,
    msgId: string,
    answerId: string,
    fn: (a: CompareAnswer) => CompareAnswer,
  ) => {
    patchMessage(chatId, msgId, (m) =>
      m.compare
        ? { ...m, compare: { ...m.compare, answers: m.compare.answers.map((a) => (a.id === answerId ? fn(a) : a)) } }
        : m,
    );
  };

  /** 对比模式：同一问题并行发给多个档案，各自流式，互不拖垮 */
  const runCompare = async (
    chatId: string,
    historyWithUser: ChatMessage[],
    msgId: string,
    profiles: ProviderProfile[],
    answers: CompareAnswer[],
  ) => {
    const wire = buildWire(historyWithUser);
    setCompareStreaming(true);
    const jobs = profiles.map(async (profile, i) => {
      const answer = answers[i];
      const ctrl = new AbortController();
      compareAbortsRef.current.set(answer.id, ctrl);
      let sawText = false;
      let sawReasoning = false;
      try {
        await streamChat({
          settings: {
            ...settings,
            provider: profile.provider,
            baseUrl: profile.baseUrl,
            apiKey: profile.apiKey,
            model: profile.model,
          },
          history: wire,
          signal: ctrl.signal,
          onDelta: (d) => {
            sawText = true;
            patchAnswer(chatId, msgId, answer.id, (a) => ({
              ...a,
              content: a.content + d,
              elapsedMs: Date.now() - a.startedAt,
            }));
          },
          onReasoning: (d) => {
            sawReasoning = true;
            patchAnswer(chatId, msgId, answer.id, (a) => ({
              ...a,
              reasoning: (a.reasoning || '') + d,
              elapsedMs: Date.now() - a.startedAt,
            }));
          },
        });
        patchAnswer(chatId, msgId, answer.id, (a) => ({
          ...a,
          status: 'done',
          elapsedMs: Date.now() - a.startedAt,
          content:
            a.content ||
            (sawReasoning || a.reasoning?.trim()
              ? '（模型只返回了思考过程，没有正文。）'
              : sawText
                ? a.content
                : '模型这次没返回内容。'),
        }));
      } catch (err) {
        const name = (err as Error).name;
        if (name === 'AbortError') {
          patchAnswer(chatId, msgId, answer.id, (a) => ({
            ...a,
            status: 'stopped',
            elapsedMs: Date.now() - a.startedAt,
          }));
        } else {
          patchAnswer(chatId, msgId, answer.id, (a) => ({
            ...a,
            status: 'error',
            errorText: (err as Error).message || '请求出错了',
            elapsedMs: Date.now() - a.startedAt,
          }));
        }
      } finally {
        compareAbortsRef.current.delete(answer.id);
      }
    });
    await Promise.allSettled(jobs);
    setCompareStreaming(false);
  };

  const stopAnswer = (answerId: string) => {
    compareAbortsRef.current.get(answerId)?.abort();
  };

  const chooseAnswer = (chatId: string, msgId: string, answer: CompareAnswer) => {
    patchMessage(chatId, msgId, (m) =>
      m.compare
        ? { ...m, content: answer.content, reasoning: answer.reasoning, compare: { ...m.compare, chosenId: answer.id } }
        : m,
    );
    showToast(`已选 ${answer.label} 的回答并入对话，继续聊吧`);
  };

  const copyAnswer = async (answer: CompareAnswer) => {
    try {
      await navigator.clipboard.writeText(answer.content);
      showToast('已复制这个回答');
    } catch {
      showToast('复制失败，长按文本手动复制');
    }
  };

  const toggleCompareProfile = (profileId: string) => {
    const ids = settings.compareProfileIds.includes(profileId)
      ? settings.compareProfileIds.filter((id) => id !== profileId)
      : [...settings.compareProfileIds, profileId];
    setSettings({ ...settings, compareProfileIds: ids });
  };

  const sendCompare = (text: string) => {
    const profiles = settings.profiles.filter(
      (p) => settings.compareProfileIds.includes(p.id) && profileConfigured(p),
    );
    if (profiles.length < 2) {
      setSettingsOpen(true);
      showToast('对比至少勾选 2 个已配置的档案（没填 Key 的先去设置填）');
      return;
    }
    const userMsg: ChatMessage = { id: uid(), role: 'user', content: text, ts: Date.now() };
    const msgId = uid();
    const answers: CompareAnswer[] = profiles.map((p) => ({
      id: uid(),
      profileId: p.id,
      label: p.name,
      model: p.model,
      content: '',
      status: 'streaming',
      startedAt: Date.now(),
    }));
    const compareMsg: ChatMessage = {
      id: msgId,
      role: 'assistant',
      content: '',
      ts: Date.now(),
      compare: { answers },
    };
    if (!activeChat) {
      const chatId = uid();
      setChats((prev) => [
        { id: chatId, title: makeTitle(text), messages: [userMsg, compareMsg], updatedAt: Date.now() },
        ...prev,
      ]);
      setActiveId(chatId);
      setDraft('');
      stickRef.current = true;
      void runCompare(chatId, [userMsg], msgId, profiles, answers);
      return;
    }
    const history = [...activeChat.messages, userMsg];
    setChats((prev) =>
      prev.map((c) =>
        c.id === activeChat.id ? { ...c, messages: [...history, compareMsg], updatedAt: Date.now() } : c,
      ),
    );
    setDraft('');
    stickRef.current = true;
    void runCompare(activeChat.id, history, msgId, profiles, answers);
  };

  const send = (preset?: string) => {
    const text = (preset ?? draft).trim();
    if (!text || streaming || compareStreaming) return;
    if (compareMode) {
      sendCompare(text);
      return;
    }
    if (!configured) {
      setSettingsOpen(true);
      showToast(settings.provider === LOCAL_MODEL.providerId ? '先在设置里下载本地模型' : '先把模型接口填好');
      return;
    }

    const userMsg: ChatMessage = { id: uid(), role: 'user', content: text, ts: Date.now() };
    const assistantId = uid();
    const assistantMsg: ChatMessage = { id: assistantId, role: 'assistant', content: '', ts: Date.now() };

    if (!activeChat) {
      const chatId = uid();
      const chat: Chat = {
        id: chatId,
        title: makeTitle(text),
        messages: [userMsg, assistantMsg],
        updatedAt: Date.now(),
      };
      setChats((prev) => [chat, ...prev]);
      setActiveId(chatId);
      setDraft('');
      stickRef.current = true;
      void runCompletion(chatId, [userMsg], assistantId);
      return;
    }

    const history = [...activeChat.messages, userMsg];
    setChats((prev) =>
      prev.map((c) =>
        c.id === activeChat.id ? { ...c, messages: [...history, assistantMsg], updatedAt: Date.now() } : c,
      ),
    );
    setDraft('');
    stickRef.current = true;
    void runCompletion(activeChat.id, history, assistantId);
  };

  const retryLast = () => {
    if (!activeChat || streaming) return;
    const messages = activeChat.messages;
    let lastUserIdx = -1;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'user') {
        lastUserIdx = i;
        break;
      }
    }
    if (lastUserIdx < 0) return;
    const history = messages.slice(0, lastUserIdx + 1);
    const assistantId = uid();
    const assistantMsg: ChatMessage = { id: assistantId, role: 'assistant', content: '', ts: Date.now() };
    setChats((prev) =>
      prev.map((c) =>
        c.id === activeChat.id ? { ...c, messages: [...history, assistantMsg], updatedAt: Date.now() } : c,
      ),
    );
    stickRef.current = true;
    void runCompletion(activeChat.id, history, assistantId);
  };

  const startNewChat = () => {
    if (streaming) stopStreaming();
    setActiveId(null);
    setDraft('');
    setDrawerOpen(false);
    window.setTimeout(() => window.dispatchEvent(new Event('devdock:focus-composer')), 60);
  };

  const pickScene = (template: string) => {
    setDraft(template);
    window.setTimeout(() => window.dispatchEvent(new Event('devdock:focus-composer')), 40);
  };

  const selectChat = (id: string) => {
    if (streaming) stopStreaming();
    setActiveId(id);
    setDrawerOpen(false);
  };

  const deleteChat = (id: string) => {
    if (streaming && activeChat?.id === id) stopStreaming();
    setChats((prev) => prev.filter((c) => c.id !== id));
    if (activeId === id) setActiveId(null);
  };

  const clearChats = () => {
    if (streaming) stopStreaming();
    setChats([]);
    setActiveId(null);
  };

  const messages = activeChat?.messages ?? [];
  const lastAssistantId = (() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'assistant') return messages[i].id;
    }
    return null;
  })();

  const sidebarProps = {
    chats,
    activeId,
    configured,
    onNew: startNewChat,
    onSelect: selectChat,
    onDelete: deleteChat,
    onSettings: () => {
      setDrawerOpen(false);
      setSettingsOpen(true);
    },
  };

  return (
    <div className="app">
      <aside className="sidebar desktop">
        <Sidebar {...sidebarProps} />
      </aside>

      <main className="main">
        <header className="topbar">
          <button
            type="button"
            className="icon-btn only-mobile"
            onClick={() => setDrawerOpen(true)}
            aria-label="打开对话列表"
          >
            <PanelLeft size={20} strokeWidth={1.75} />
          </button>
          <div className="topbar-title">{activeChat ? activeChat.title : '码坞 · 计算机行业 AI 助手'}</div>
          <button
            type="button"
            className={`icon-btn${compareMode ? ' active' : ''}`}
            onClick={() => setCompareMode((v) => !v)}
            aria-label="多模型对比模式"
            aria-pressed={compareMode}
            title="多模型对比：同一问题并行问多个模型"
          >
            <Columns2 size={19} strokeWidth={1.75} />
          </button>
          <button type="button" className="icon-btn" onClick={startNewChat} aria-label="新对话">
            <SquarePen size={19} strokeWidth={1.75} />
          </button>
          <button type="button" className="icon-btn" onClick={() => setSettingsOpen(true)} aria-label="设置">
            <Settings2 size={19} strokeWidth={1.75} />
          </button>
        </header>

        <div
          className="scroll"
          ref={scrollRef}
          onScroll={() => {
            const el = scrollRef.current;
            if (!el) return;
            stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
          }}
        >
          {messages.length === 0 ? (
            <Welcome configured={configured} onOpenSettings={() => setSettingsOpen(true)} onPickScene={pickScene} />
          ) : (
            <div className="thread">
              {messages.map((m) => {
                if (m.role === 'user') {
                  return (
                    <div className="msg-user" key={m.id}>
                      <div className="bubble">{m.content}</div>
                    </div>
                  );
                }
                if (m.compare) {
                  const { answers, chosenId } = m.compare;
                  return (
                    <div className="compare-block" key={m.id}>
                      <div className="compare-head">
                        <Columns2 size={15} strokeWidth={1.75} />
                        <span>
                          多模型对比 · {answers.length} 个模型
                          {chosenId ? ' · 已选一个并入对话' : ' · 选一个继续聊，未选不进历史'}
                        </span>
                      </div>
                      <div className="compare-grid">
                        {answers.map((a) => {
                          const chosen = chosenId === a.id;
                          return (
                            <article
                              className={`compare-card${chosen ? ' chosen' : ''}${chosenId && !chosen ? ' dimmed' : ''}`}
                              key={a.id}
                            >
                              <header className="compare-card-head">
                                <div className="compare-card-title">
                                  <strong>{a.label}</strong>
                                  <span className="compare-model">{a.model}</span>
                                </div>
                                <span className={`compare-status ${a.status}`}>
                                  {a.status === 'streaming'
                                    ? '生成中'
                                    : a.status === 'done'
                                      ? '完成'
                                      : a.status === 'error'
                                        ? '出错'
                                        : '已停止'}
                                  {a.elapsedMs !== undefined ? ` · ${formatElapsed(a.elapsedMs)}` : ''}
                                  {a.content ? ` · 约 ${estTokens(a.content)} tokens` : ''}
                                </span>
                              </header>
                              {a.reasoning ? (
                                <details className="reasoning">
                                  <summary>思考过程</summary>
                                  <p>{a.reasoning}</p>
                                </details>
                              ) : null}
                              {a.status === 'error' ? (
                                <div className="msg-error">
                                  <AlertCircle size={17} strokeWidth={1.75} style={{ flex: '0 0 auto', marginTop: 2 }} />
                                  <span>{a.errorText || '请求出错了'}</span>
                                </div>
                              ) : a.content ? (
                                <Markdown text={a.content} />
                              ) : (
                                <p style={{ color: 'var(--text-3)', fontSize: 14 }}>正在想…</p>
                              )}
                              {a.status === 'streaming' && a.content ? <span className="caret" aria-hidden="true" /> : null}
                              <footer className="compare-card-foot">
                                {a.status === 'streaming' ? (
                                  <button type="button" className="small-btn" onClick={() => stopAnswer(a.id)}>
                                    <Square size={12} strokeWidth={0} fill="currentColor" />
                                    停止这个
                                  </button>
                                ) : null}
                                {a.content ? (
                                  <button type="button" className="small-btn" onClick={() => void copyAnswer(a)}>
                                    <Copy size={14} strokeWidth={1.75} />
                                    复制
                                  </button>
                                ) : null}
                                {a.status !== 'streaming' && a.status !== 'error' && a.content ? (
                                  <button
                                    type="button"
                                    className={`small-btn${chosen ? ' chosen-btn' : ''}`}
                                    onClick={() => activeChat && chooseAnswer(activeChat.id, m.id, a)}
                                  >
                                    <Check size={14} strokeWidth={2} />
                                    {chosen ? '已选这个' : '选这个继续聊'}
                                  </button>
                                ) : null}
                              </footer>
                            </article>
                          );
                        })}
                      </div>
                    </div>
                  );
                }
                const isStreamingHere = streaming && m.id === lastAssistantId;
                return (
                  <div className="msg-ai" key={m.id}>
                    <BrandMark size={28} />
                    <div className="ai-body">
                      <div className="ai-name">码坞</div>
                      {m.reasoning ? (
                        <details className="reasoning">
                          <summary>思考过程</summary>
                          <p>{m.reasoning}</p>
                        </details>
                      ) : null}
                      {m.error ? (
                        <div className="msg-error">
                          <AlertCircle size={17} strokeWidth={1.75} style={{ flex: '0 0 auto', marginTop: 2 }} />
                          <span>{m.content}</span>
                        </div>
                      ) : (
                        <>
                          {m.content ? <Markdown text={m.content} /> : null}
                          {isStreamingHere ? (
                            m.content ? (
                              <span className="caret" aria-hidden="true" />
                            ) : (
                              <p style={{ color: 'var(--text-3)', fontSize: 14 }}>正在想…</p>
                            )
                          ) : null}
                        </>
                      )}
                      {m.error && !streaming ? (
                        <div className="retry-row">
                          <button type="button" className="small-btn" onClick={retryLast}>
                            <RotateCcw size={14} strokeWidth={1.75} />
                            重试
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {compareMode ? (
          <div className="compare-bar" role="group" aria-label="对比模型选择">
            <span className="compare-bar-label">对比</span>
            {settings.profiles.map((p) => {
              const ready = profileConfigured(p);
              const checked = settings.compareProfileIds.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  className={`compare-chip${checked ? ' on' : ''}${ready ? '' : ' unready'}`}
                  aria-pressed={checked}
                  title={ready ? `${p.name} · ${p.model}` : `${p.name} 还没填 Key，去设置里填`}
                  onClick={() => toggleCompareProfile(p.id)}
                >
                  {checked ? <Check size={13} strokeWidth={2.4} /> : null}
                  <span>{p.name}</span>
                  {!ready ? <span className="compare-chip-hint">未配置</span> : null}
                </button>
              );
            })}
            <button type="button" className="compare-bar-settings" onClick={() => setSettingsOpen(true)}>
              档案设置
            </button>
          </div>
        ) : null}

        <Composer
          value={draft}
          onChange={setDraft}
          onSend={() => send()}
          streaming={streaming || compareStreaming}
          onStop={stopStreaming}
          modelLabel={
            compareMode
              ? `对比 ${settings.profiles.filter((p) => settings.compareProfileIds.includes(p.id) && profileConfigured(p)).length} 个模型`
              : settings.model.trim() || '未配置'
          }
          configured={configured || compareMode}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      </main>

      {drawerOpen && (
        <div className="overlay" onClick={() => setDrawerOpen(false)} role="presentation">
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
            <Sidebar {...sidebarProps} />
          </div>
        </div>
      )}

      {settingsOpen && (
        <SettingsSheet
          settings={settings}
          onChange={setSettings}
          onClose={() => setSettingsOpen(false)}
          onClearChats={clearChats}
          onToast={showToast}
        />
      )}

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
