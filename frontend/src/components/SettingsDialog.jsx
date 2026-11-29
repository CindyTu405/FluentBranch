import { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { apiFetch } from '../api';

const GROUPS = [
  {
    key: 'export_format',
    label: '匯出模式',
    fallback: 'single',
    options: [
      { value: 'single', label: '單一檔' },
      { value: 'zip', label: '資料夾（zip）' },
    ],
  },
  {
    key: 'export_link_style',
    label: '連結格式',
    fallback: 'wiki',
    options: [
      { value: 'wiki', label: 'Obsidian wiki 連結' },
      { value: 'markdown', label: '標準 Markdown' },
    ],
  },
];

// 選了就立刻 PATCH；失敗時還原該組並在對話框內顯示錯誤
export default function SettingsDialog({ user, onClose, onUserChanged }) {
  const titleId = useId();
  // 樂觀值：PATCH 回應與 /auth/me 重新讀取之間先顯示使用者剛選的值
  const [pending, setPending] = useState({});
  const [error, setError] = useState(null);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const current = (g) => pending[g.key] ?? user?.settings?.[g.key] ?? g.fallback;

  const choose = async (g, value) => {
    if (value === current(g)) return;
    const previous = current(g);
    setError(null);
    setPending((p) => ({ ...p, [g.key]: value }));
    try {
      const res = await apiFetch('/auth/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [g.key]: value }),
      });
      if (!res.ok) throw new Error('patch failed');
      await onUserChanged();
      setPending((p) => {
        const next = { ...p };
        delete next[g.key];
        return next;
      });
    } catch {
      setPending((p) => ({ ...p, [g.key]: previous }));
      setError('設定儲存失敗，請再試一次');
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 px-4 md:px-0"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="w-full md:max-w-[24rem] bg-white rounded-lg shadow-xl p-5"
      >
        <div className="flex items-center justify-between mb-3">
          <h2 id={titleId} className="text-base font-semibold text-gray-800">設定</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉設定"
            className="p-1.5 text-gray-500 hover:text-[#7DB9DE] rounded-lg cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7DB9DE]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {GROUPS.map((g) => (
          <fieldset key={g.key} className="mb-4">
            <legend className="mb-1.5 text-sm font-medium text-gray-700">{g.label}</legend>
            <div className="space-y-1">
              {g.options.map((o) => (
                <label
                  key={o.value}
                  className="flex items-center gap-2 min-h-[36px] px-2 text-sm text-gray-700 rounded-lg hover:bg-gray-50 cursor-pointer"
                >
                  <input
                    type="radio"
                    name={g.key}
                    value={o.value}
                    checked={current(g) === o.value}
                    onChange={() => choose(g, o.value)}
                    className="accent-[#51A8DD] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7DB9DE]"
                  />
                  {o.label}
                </label>
              ))}
            </div>
          </fieldset>
        ))}

        {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
      </div>
    </div>,
    document.body,
  );
}
