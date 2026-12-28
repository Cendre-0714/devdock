import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, PanelLeft, RotateCcw, Settings2, SquarePen } from 'lucide-react';
import Markdown from './components/Markdown';
import Composer from './components/Composer';
import SettingsSheet from './components/SettingsSheet';
import Sidebar, { BrandMark } from './components/Sidebar';
import Welcome from './components/Welcome';
import { loadChats, loadSettings, saveChats, saveSettings, uid } from './lib/storage';
import { streamChat } from './lib/api';
import { ensureWebModel } from './lib/webllm';
import { LOCAL_MODEL, type Chat, type ChatMessage, type Settings } from './lib/types';

function makeTitle(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 20 ? `${clean.slice(0, 20)}…` : clean || '新对话';
}

export default function App() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [chats, setChats] = useState<Chat[]>(() => loadChats());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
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
  };

  const runCompletion = async (chatId: string, historyWithUser: ChatMessage[], assistantId: string) => {
    setStreaming(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    // 报错消息不进历史；只带最近 N 轮，避免长对话烧 token / 超上下文
    const rounds = Math.min(200, Math.max(1, settings.historyRounds || 20));
    const usable = historyWithUser.filter((m) => !m.error && m.content.trim().length > 0);
    const tail = usable.slice(-rounds * 2);
    while (tail.length && tail[0].role !== 'user') tail.shift();
    const wire = tail.map((m) => ({ role: m.role, content: m.content }));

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

  const send = (preset?: string) => {
    const text = (preset ?? draft).trim();
    if (!text || streaming) return;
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

        <Composer
          value={draft}
          onChange={setDraft}
          onSend={() => send()}
          streaming={streaming}
          onStop={stopStreaming}
          modelLabel={settings.model.trim() || '未配置'}
          configured={configured}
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
