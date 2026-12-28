import { ChevronRight, KeyRound } from 'lucide-react';
import { SCENES } from '../lib/scenes';
import { greeting } from '../lib/storage';

interface Props {
  configured: boolean;
  onOpenSettings: () => void;
  onPickScene: (template: string) => void;
}

export default function Welcome({ configured, onOpenSettings, onPickScene }: Props) {
  return (
    <section className="welcome">
      <h1 className="welcome-greet">
        {greeting()}，今天想解决
        <br />
        哪个技术问题？
      </h1>
      <p className="welcome-sub">
        写代码、查报错、排服务器故障、看技术资料、做技术选型——计算机这一行的事，都能直接问。
      </p>

      {!configured && (
        <div className="setup-card">
          <span className="row-icon" style={{ color: 'var(--primary)', display: 'grid', placeItems: 'center' }}>
            <KeyRound size={20} strokeWidth={1.75} />
          </span>
          <p className="setup-text">
            <strong>还差一步：接上模型接口</strong>
            在设置里填入你自己的 API 地址和 Key，就能开始对话。
          </p>
          <button type="button" className="pill-btn" onClick={onOpenSettings}>
            去设置
          </button>
        </div>
      )}

      <p className="welcome-label">常用场景</p>
      <div className="group">
        {SCENES.map((scene) => {
          const Icon = scene.icon;
          return (
            <button
              key={scene.id}
              type="button"
              className="group-row"
              onClick={() => onPickScene(scene.template)}
            >
              <span className="row-icon">
                <Icon size={19} strokeWidth={1.75} />
              </span>
              <span className="row-text">{scene.label}</span>
              <ChevronRight className="chev" size={18} strokeWidth={1.75} />
            </button>
          );
        })}
      </div>

      <p className="welcome-foot">对话和密钥只存在这台设备上 · 填什么模型由你决定</p>
    </section>
  );
}
