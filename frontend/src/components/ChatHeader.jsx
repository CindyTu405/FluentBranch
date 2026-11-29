import { Menu, PanelRight, Download, Loader2 } from 'lucide-react';
import { useChatExport } from '../hooks/useChatExport';

// 頂部導航列：側邊欄開關、對話標題、分支面板開關
function ChatHeader({
  sidebarOpen,
  setSidebarOpen,
  messages,
  branchPanelOpen,
  setBranchPanelOpen,
  user,
  isLoading,
}) {
  const { exporting, exportError, exportChat } = useChatExport(user);

  return (
    <div className="h-14 border-b border-gray-200 flex items-center justify-between px-4 bg-white/80 backdrop-blur-sm z-10 sticky top-0 shadow-sm">
      <div className="flex items-center gap-3">
        <button 
          onClick={() => setSidebarOpen(!sidebarOpen)}
          className="p-2 text-gray-500 hover:text-[#7DB9DE] hover:bg-gray-100 rounded-lg transition cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>
        <span className="font-medium text-gray-800 truncate max-w-[150px] md:max-w-md">
          {messages.length > 0 ? (
            // 有對話時：優先顯示 title，沒有則顯示內容摘要
            messages[0].title || messages[0].content.slice(0, 20) + (messages[0].content.length > 20 ? "..." : "")
          ) : (
            "AI Chat"
          )}
        </span>
      </div>

      <div className="flex items-center gap-1">
        {messages.length > 0 && (
          <div className="relative">
            <button
              onClick={() => exportChat({ chatId: messages[0].id, rootTitle: messages[0].title || messages[0].content })}
              disabled={exporting || isLoading}
              title="匯出 Markdown"
              aria-label="匯出 Markdown"
              className="p-2 rounded-lg transition cursor-pointer text-gray-500 hover:text-[#7DB9DE] hover:bg-gray-100 disabled:opacity-50 disabled:cursor-default"
            >
              {exporting ? <Loader2 className="w-5 h-5 animate-spin" /> : <Download className="w-5 h-5" />}
            </button>
            {exportError && (
              <p role="alert" className="absolute right-0 top-full mt-1 whitespace-nowrap text-xs text-red-500 bg-white border border-red-200 rounded-lg px-2 py-1 shadow-sm z-20">
                {exportError}
              </p>
            )}
          </div>
        )}
        <button
          onClick={() => setBranchPanelOpen(!branchPanelOpen)}
          title={branchPanelOpen ? '收起分支面板' : '展開分支面板'}
          aria-label={branchPanelOpen ? '收起分支面板' : '展開分支面板'}
          aria-pressed={branchPanelOpen}
          className={`p-2 rounded-lg transition cursor-pointer ${branchPanelOpen ? 'text-[#228DCD] bg-[#E8F1F5]' : 'text-gray-500 hover:text-[#7DB9DE] hover:bg-gray-100'}`}
        >
          <PanelRight className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}

export default ChatHeader;
