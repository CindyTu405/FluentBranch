import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api';
import { buildExport } from '../exportMarkdown';
import { downloadExport } from '../download';

const ERROR_CLEAR_MS = 4000;

export function useChatExport(user) {
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(null);
  const exportingRef = useRef(false);
  const errorTimerRef = useRef(null);

  useEffect(() => () => clearTimeout(errorTimerRef.current), []);

  const exportChat = useCallback(async ({ chatId, rootTitle }) => {
    // ref 而非 state：同一輪事件內的連點也要擋住
    if (exportingRef.current) return;
    exportingRef.current = true;
    clearTimeout(errorTimerRef.current);
    setExporting(true);
    setExportError(null);
    try {
      const [treeRes, branchRes] = await Promise.all([
        apiFetch(`/chats/${chatId}/tree`),
        apiFetch(`/chats/${chatId}/branches`),
      ]);
      if (!treeRes.ok || !branchRes.ok) throw new Error('export fetch failed');
      const [messages, branches] = await Promise.all([treeRes.json(), branchRes.json()]);
      downloadExport(
        buildExport({
          rootTitle,
          messages,
          branches,
          format: user?.settings?.export_format || 'single',
          linkStyle: user?.settings?.export_link_style || 'wiki',
          now: new Date(),
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      );
    } catch {
      setExportError('匯出失敗，請稍後再試');
      errorTimerRef.current = setTimeout(() => setExportError(null), ERROR_CLEAR_MS);
    } finally {
      exportingRef.current = false;
      setExporting(false);
    }
  }, [user]);

  return { exporting, exportError, exportChat };
}
