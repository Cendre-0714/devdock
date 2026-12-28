import { useEffect, useRef } from 'react';
import { ArrowUp, Cpu, Square } from 'lucide-react';

interface Props {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  streaming: boolean;
  onStop: () => void;
  modelLabel: string;
  configured: boolean;
  onOpenSettings: () => void;
}

export default function Composer({
  value,
  onChange,
  onSend,
  streaming,
  onStop,
  modelLabel,
  configured,
  onOpenSettings,
}: Props) {
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [value]);

  useEffect(() => {
    const focus = () => taRef.current?.focus({ preventScroll: true });
    window.addEventListener('devdock:focus-composer', focus);
    return () => window.removeEventListener('devdock:focus-composer', focus);
  }, []);

  return (
    <footer className="composer-wrap">
      <div className="composer-inner">
        <div className="composer">
          <textarea
            ref={taRef}
            rows={1}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && window.innerWidth >= 900) {
                e.preventDefault();
                onSend();
              }
            }}
            placeholder="问点计算机技术问题…"
            aria-label="输入问题"
          />
          <div className="composer-bar">
            <button
              type="button"
              className={`model-chip${configured ? '' : ' warn'}`}
              onClick={onOpenSettings}
              title="模型设置"
            >
              <Cpu size={13} strokeWidth={1.75} />
              <span>{configured ? modelLabel : '未配置接口'}</span>
            </button>
            {streaming ? (
              <button type="button" className="stop-btn" onClick={onStop} aria-label="停止生成">
                <Square size={13} strokeWidth={0} fill="currentColor" />
              </button>
            ) : (
              <button
                type="button"
                className="send-btn"
                onClick={onSend}
                disabled={!value.trim()}
                aria-label="发送"
              >
                <ArrowUp size={19} strokeWidth={2.2} />
              </button>
            )}
          </div>
        </div>
        <p className="composer-hint">内容由 AI 生成，关键结论和命令请自己核对一遍</p>
      </div>
    </footer>
  );
}
