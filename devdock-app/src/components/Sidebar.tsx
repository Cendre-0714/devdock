import { Plus, Settings2, Trash2 } from 'lucide-react';
import type { Chat } from '../lib/types';
import { formatChatTime } from '../lib/storage';

interface Props {
  chats: Chat[];
  activeId: string | null;
  configured: boolean;
  onNew: () => void;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onSettings: () => void;
}

export function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <span className="brand-mark" style={{ width: size, height: size, flexBasis: size, borderRadius: Math.round(size * 0.32) }} aria-hidden="true">
      <svg width={size * 0.56} height={size * 0.56} viewBox="0 0 24 24" fill="none">
        <path d="M7 6l6 6-6 6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M14 18h4" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    </span>
  );
}

export default function Sidebar({ chats, activeId, configured, onNew, onSelect, onDelete, onSettings }: Props) {
  return (
    <div className="sidebar">
      <div className="brand">
        <BrandMark />
        <div style={{ minWidth: 0 }}>
          <div className="brand-name">码坞</div>
          <div className="brand-sub">计算机行业 AI 助手</div>
        </div>
      </div>

      <button type="button" className="newchat-btn" onClick={onNew}>
        <Plus size={18} strokeWidth={2} />
        新对话
      </button>

      <div className="side-scroll">
        <div className="side-label">最近对话</div>
        {chats.length === 0 ? (
          <p className="side-empty">还没有对话，问第一个技术问题吧</p>
        ) : (
          <nav aria-label="历史对话">
            {chats.map((c) => (
              <div key={c.id} className={`chat-row${c.id === activeId ? ' active' : ''}`}>
                <button type="button" className="chat-row-title" onClick={() => onSelect(c.id)} title={c.title}>
                  {c.title || '新对话'}
                </button>
                <span className="chat-row-time">{formatChatTime(c.updatedAt)}</span>
                <button
                  type="button"
                  className="chat-del"
                  aria-label={`删除对话：${c.title}`}
                  onClick={() => onDelete(c.id)}
                >
                  <Trash2 size={15} strokeWidth={1.75} />
                </button>
              </div>
            ))}
          </nav>
        )}
      </div>

      <div className="side-foot">
        <button type="button" className="side-foot-btn" onClick={onSettings}>
          <Settings2 size={18} strokeWidth={1.75} />
          设置
          <span className={`dot${configured ? ' on' : ''}`} aria-hidden="true" />
        </button>
        <p className="side-empty" style={{ paddingTop: 2 }}>
          {configured ? '接口已配置，对话只存在本机' : '接口还没配置，密钥只存在本机'}
        </p>
      </div>
    </div>
  );
}
