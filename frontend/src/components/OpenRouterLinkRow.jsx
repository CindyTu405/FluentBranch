import { API_URL } from '../api';

// 側欄帳號區下方的「連結 OpenRouter」入口，只在尚未連結時渲染（已連結的中斷入口在帳號選單）
export default function OpenRouterLinkRow() {
  const secondaryLinkClass =
    'flex items-center justify-center w-full min-h-[44px] px-3 py-2 text-sm font-semibold text-[#228DCD] bg-white/80 hover:bg-white border border-[#7DB9DE] rounded-xl transition cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7DB9DE]';

  return (
    <div className="mt-2">
      <a href={`${API_URL}/auth/openrouter/connect`} className={secondaryLinkClass}>
        連結 OpenRouter
      </a>
      <p className="mt-1 text-xs text-gray-500 whitespace-normal break-words">
        連結後不限則數，可用任何模型，費用由你的 OpenRouter 帳號支付
      </p>
    </div>
  );
}
