import { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import {
  LOCAL_MODEL,
  PRESETS,
  profileConfigured,
  type ProviderProfile,
  type Settings,
} from '../lib/types';
import {
  cancelLocalDownload,
  deleteLocalModel,
  localState,
  startLocalDownload,
  type LocalState,
} from '../lib/local';
import { onWebModelState, type WebModelState } from '../lib/webllm';
import { testConnection } from '../lib/api';
import { loadChats } from '../lib/storage';

interface Props {
  settings: Settings;
  onChange: (next: Settings) => void;
  onClose: () => void;
  onClearChats: () => void;
  onToast: (msg: string) => void;
}

export default function SettingsSheet({ settings, onChange, onClose, onClearChats, onToast }: Props) {
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const preset = PRESETS.find((p) => p.id === settings.provider) ?? PRESETS[PRESETS.length - 1];
  const isLocal = settings.provider === LOCAL_MODEL.providerId;
  const [local, setLocal] = useState<LocalState>(() => localState());
  const [webModel, setWebModel] = useState<WebModelState | null>(null);
  useEffect(() => {
    if (!isLocal) return;
    setLocal(localState());
    const t = window.setInterval(() => setLocal(localState()), 800);
    const off = onWebModelState(setWebModel);
    return () => { window.clearInterval(t); off(); };
  }, [isLocal]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  /** 顶层单聊配置同步进同 id 档案，对比模式直接能用 */
  const syncProfile = (next: Settings): Settings => ({
    ...next,
    profiles: next.profiles.map((p) =>
      p.id === next.provider
        ? { ...p, baseUrl: next.baseUrl, apiKey: next.apiKey, model: next.model }
        : p,
    ),
  });

  const patch = (part: Partial<Settings>) => {
    onChange(syncProfile({ ...settings, ...part }));
    if (testResult) setTestResult(null);
  };

  const patchProfile = (id: string, part: Partial<ProviderProfile>) => {
    const profiles = settings.profiles.map((p) => (p.id === id ? { ...p, ...part } : p));
    const edited = profiles.find((p) => p.id === id);
    // 编辑的正是当前单聊供应商时，顶层字段跟随
    if (edited && settings.provider === id) {
      onChange({
        ...settings,
        profiles,
        baseUrl: edited.baseUrl,
        apiKey: edited.apiKey,
        model: edited.model,
      });
    } else {
      onChange({ ...settings, profiles });
    }
  };

  const toggleCompare = (id: string) => {
    const ids = settings.compareProfileIds.includes(id)
      ? settings.compareProfileIds.filter((x) => x !== id)
      : [...settings.compareProfileIds, id];
    onChange({ ...settings, compareProfileIds: ids });
  };

  const pickProvider = (id: string) => {
    const next = PRESETS.find((p) => p.id === id);
    if (!next) return;
    // 切供应商时优先用档案里已填的地址/Key/模型，没填才用预置
    const profile = settings.profiles.find((p) => p.id === id);
    onChange({
      ...settings,
      provider: id,
      baseUrl: profile?.baseUrl || next.baseUrl,
      apiKey: profile?.apiKey ?? settings.apiKey,
      model: profile?.model || next.model,
    });
    setTestResult(null);
  };

  const runTest = async () => {
    setTesting(true);
    setTestResult(null);
    const result = await testConnection(settings);
    setTestResult(result);
    setTesting(false);
  };

  const exportChats = () => {
    const chats = loadChats();
    const blob = new Blob([JSON.stringify(chats, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `devdock-chats-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onToast(chats.length ? `已导出 ${chats.length} 条对话` : '还没有对话可以导出');
  };

  const clearAll = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    onClearChats();
    setConfirmClear(false);
    onToast('对话记录已清空');
  };

  return (
    <div className="overlay" onClick={onClose} role="presentation">
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label="设置"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="sheet-head">
          <h2>设置</h2>
          <button type="button" className="sheet-done" onClick={onClose}>
            完成
          </button>
        </div>

        <div className="sheet-body">
          <p className="form-group-label">模型接口</p>
          <div className="group">
            <div className="form-row">
              <label htmlFor="provider">服务商</label>
              <select id="provider" value={settings.provider} onChange={(e) => pickProvider(e.target.value)}>
                {PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            {isLocal ? (
              <div className="about-line">
                {LOCAL_MODEL.name}（Q4_K_M，{LOCAL_MODEL.sizeLabel}）已预置好，不用填地址和 Key。
                {!local.available
                  ? `网页版自动加载的是 Hermes-3-8B（WebGPU/WebLLM），与安卓版 Ornith 不同：Ornith 只有 GGUF 版、没有浏览器能跑的 MLC 编译版。${webModel ? webModel.text : '正在准备…'}${webModel?.phase === 'loading' ? `（${webModel.progress}%）` : ''} 手机浏览器多半跑不动 8B，会自动降 Qwen3-4B 或明确报错，不会假装能跑。`
                  : local.downloaded
                    ? '模型已下载到手机，可离线聊。'
                    : local.downloading
                      ? `正在下载… ${local.progress.toFixed(1)}%（${(local.downloadedBytes / 1e9).toFixed(2)} / ${LOCAL_MODEL.sizeLabel}，断网可续传）`
                      : `尚未下载。点下方按钮下载到手机（${LOCAL_MODEL.sizeLabel}，建议 Wi-Fi），下完离线可用。`}
                {local.available && local.totalRamGb > 0 && local.totalRamGb < LOCAL_MODEL.minRamGb
                  ? ` ⚠️ 本机内存约 ${local.totalRamGb.toFixed(0)} GB，低于建议 ${LOCAL_MODEL.minRamGb} GB，可能加载失败或被系统杀掉，可强行尝试。`
                  : ''}
                {local.error ? ` ${local.error}` : ''}
              </div>
            ) : (
              <>
            <div className="form-row">
              <label htmlFor="baseUrl">API 地址</label>
              <input
                id="baseUrl"
                type="url"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="https://…/v1"
                value={settings.baseUrl}
                onChange={(e) => patch({ baseUrl: e.target.value })}
              />
            </div>

            <div className="form-row">
              <label htmlFor="apiKey">API Key</label>
              <input
                id="apiKey"
                type={showKey ? 'text' : 'password'}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="sk-…"
                value={settings.apiKey}
                onChange={(e) => patch({ apiKey: e.target.value })}
              />
              <button
                type="button"
                className="eye-btn"
                onClick={() => setShowKey((v) => !v)}
                aria-label={showKey ? '隐藏密钥' : '显示密钥'}
              >
                {showKey ? <EyeOff size={17} strokeWidth={1.75} /> : <Eye size={17} strokeWidth={1.75} />}
              </button>
            </div>

            <div className="form-row">
              <label htmlFor="model">模型 ID</label>
              <input
                id="model"
                type="text"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="例如 deepseek-chat"
                value={settings.model}
                onChange={(e) => patch({ model: e.target.value })}
              />
            </div>

              </>
            )}
            {isLocal && local.available ? (
              <div className="test-row">
                {!local.downloaded && !local.downloading ? (
                  <button type="button" className="test-btn" onClick={() => { startLocalDownload(); setLocal(localState()); }}>
                    下载模型（{LOCAL_MODEL.sizeLabel}）
                  </button>
                ) : null}
                {local.downloading ? (
                  <button type="button" className="test-btn" onClick={() => { cancelLocalDownload(); setLocal(localState()); }}>
                    取消下载
                  </button>
                ) : null}
                {local.downloaded ? (
                  <button type="button" className="test-btn" onClick={() => { deleteLocalModel(); setLocal(localState()); }}>
                    删除本地模型
                  </button>
                ) : null}
                <span className="test-result">
                  {local.downloaded ? '已下载，可离线使用' : local.downloading ? `下载中 ${local.progress.toFixed(1)}%` : '下载到 App 私有目录，不占相册'}
                </span>
              </div>
            ) : null}
            <div className="test-row">
              <button type="button" className="test-btn" onClick={runTest} disabled={testing}>
                {testing ? '测试中…' : '测试连接'}
              </button>
              <span className={`test-result${testResult ? (testResult.ok ? ' ok' : ' err') : ''}`}>
                {testResult ? testResult.message : '发一条小请求，验证地址、Key、模型是否对得上'}
              </span>
            </div>
          </div>
          <p className="form-hint">{preset.hint}。接口地址填到 /v1 这一层，任何兼容 OpenAI 格式的服务都能接。</p>
          {/^http:\/\//i.test(settings.baseUrl.trim()) &&
          !/^http:\/\/(localhost|127\.0\.0\.1)([:/]|$)/i.test(settings.baseUrl.trim()) ? (
            <p className="form-hint" role="alert">
              ⚠️ 这是 http 明文地址：API Key 和对话会明文传输，安卓 App 内会被拦截无法使用。建议换 https 地址。
            </p>
          ) : null}

          <p className="form-group-label">多模型对比档案</p>
          <div className="group">
            {settings.profiles.map((p) => {
              const ready = profileConfigured(p);
              const checked = settings.compareProfileIds.includes(p.id);
              const isLocalProfile = p.provider === LOCAL_MODEL.providerId;
              return (
                <div className="profile-row" key={p.id}>
                  <label className="profile-check">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCompare(p.id)}
                      aria-label={`对比时包含 ${p.name}`}
                    />
                    <span className="profile-name">{p.name}</span>
                    <span className={`profile-state${ready ? ' ok' : ''}`}>
                      {isLocalProfile ? '本地运行' : ready ? p.model : '未填 Key'}
                    </span>
                  </label>
                  {!isLocalProfile ? (
                    <details className="profile-edit">
                      <summary>填地址 / Key / 模型</summary>
                      <div className="profile-fields">
                        <input
                          type="url"
                          inputMode="url"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          placeholder="API 地址 https://…/v1"
                          aria-label={`${p.name} API 地址`}
                          value={p.baseUrl}
                          onChange={(e) => patchProfile(p.id, { baseUrl: e.target.value })}
                        />
                        <input
                          type="password"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          placeholder="API Key"
                          aria-label={`${p.name} API Key`}
                          value={p.apiKey}
                          onChange={(e) => patchProfile(p.id, { apiKey: e.target.value })}
                        />
                        <input
                          type="text"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          placeholder="模型 ID"
                          aria-label={`${p.name} 模型 ID`}
                          value={p.model}
                          onChange={(e) => patchProfile(p.id, { model: e.target.value })}
                        />
                      </div>
                    </details>
                  ) : null}
                </div>
              );
            })}
          </div>
          <p className="form-hint">
            对话页点顶栏对比图标进入对比模式：勾选的档案会并行回答同一问题、并排对照。每个档案独立填
            Key，只存在这台设备；本地模型不用 Key。至少勾 2 个已配置的。
          </p>

          <p className="form-group-label">生成</p>
          <div className="group">
            <div className="form-row">
              <label htmlFor="temperature">温度</label>
              <input
                id="temperature"
                type="range"
                min={0}
                max={1.4}
                step={0.1}
                value={settings.temperature}
                onChange={(e) => patch({ temperature: Number(e.target.value) })}
                style={{ flex: 1, height: 28, accentColor: 'var(--primary)' }}
              />
              <span
                style={{
                  flex: '0 0 34px',
                  textAlign: 'right',
                  fontVariantNumeric: 'tabular-nums',
                  color: 'var(--text-2)',
                  fontSize: 15,
                }}
              >
                {settings.temperature.toFixed(1)}
              </span>
            </div>
          </div>
          <p className="form-hint">调低更稳、更贴代码；调高更发散。写代码建议 0.2–0.6。</p>
          {isLocal ? (
            <>
              <div className="group">
                <div className="form-row">
                  <label htmlFor="localCtx">上下文</label>
                  <input id="localCtx" type="number" min={1024} max={32768} step={1024} value={settings.localCtx}
                    onChange={(e) => { const v = Math.round(Number(e.target.value)); if (Number.isFinite(v)) patch({ localCtx: Math.min(32768, Math.max(1024, v)) }); }} />
                </div>
                <div className="form-row">
                  <label htmlFor="localTopP">top_p</label>
                  <input id="localTopP" type="number" min={0.1} max={1} step={0.05} value={settings.localTopP}
                    onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) patch({ localTopP: Math.min(1, Math.max(0.1, v)) }); }} />
                </div>
              </div>
              <p className="form-hint">本地模型参数：上下文默认 4096（调大更吃内存），top_p 默认 0.95。</p>
            </>
          ) : null}
          <div className="group">
            <div className="form-row">
              <label htmlFor="historyRounds">历史轮数</label>
              <input
                id="historyRounds"
                type="number"
                min={1}
                max={200}
                step={1}
                value={settings.historyRounds}
                onChange={(e) => {
                  const v = Math.round(Number(e.target.value));
                  if (Number.isFinite(v)) patch({ historyRounds: Math.min(200, Math.max(1, v)) });
                }}
              />
            </div>
          </div>
          <p className="form-hint">每次发送只带最近这么多轮对话（默认 20）。调小省 token，调大记得更久。</p>

          <p className="form-group-label">数据</p>
          <div className="group">
            <button type="button" className="group-row" onClick={exportChats}>
              <span className="row-text">导出全部对话</span>
            </button>
            <button type="button" className="danger-btn" onClick={clearAll}>
              {confirmClear ? '再点一次，确认清空全部对话' : '清空全部对话'}
            </button>
          </div>

          <p className="form-group-label">关于</p>
          <div className="group">
            <div className="about-line">
              码坞 1.0 · 只服务计算机与软件技术问题。对话记录和 API Key 只保存在这台设备的浏览器里，不会上传到别处。
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
