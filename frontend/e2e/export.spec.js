// 匯出 Markdown 與設定對話框（API 全部由 mockApi 假造）
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { mockApi, expectNoUnhandled, exportHandlers, guestUser } from './mockApi';
import { sidebarChat } from './locators';

async function openExportMenu(page) {
  const row = sidebarChat(page, '甲對話');
  await expect(row).toBeVisible();
  await row.hover();
  await page.getByRole('button', { name: /的更多操作/ }).click();
}

async function openSettings(page) {
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '設定' })).toBeVisible();
}

test('預設設定匯出單一 .md', async ({ page }) => {
  const { handlers } = exportHandlers();
  const api = await mockApi(page, handlers);
  await page.goto('/');
  await openExportMenu(page);

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: '匯出 Markdown' }).click();
  const download = await downloadPromise;

  expect(download.suggestedFilename()).toMatch(/\.md$/);
  const text = await readFile(await download.path(), 'utf8');
  expect(text).toContain('甲對話的問題');
  expect(text).toContain('甲對話的回答');
  expect(text).toContain('↳ 分支');
  expect(text).toContain('## 分支：');
  expectNoUnhandled(api);
});

test('設定選資料夾（zip）後匯出 .zip', async ({ page }) => {
  const { handlers, state } = exportHandlers();
  const api = await mockApi(page, handlers);
  await page.goto('/');

  await openSettings(page);
  await page.getByRole('radio', { name: '資料夾（zip）' }).check();
  await expect.poll(() => state.export_format).toBe('zip');
  await page.getByRole('button', { name: '關閉設定' }).click();

  await openExportMenu(page);
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: '匯出 Markdown' }).click();
  const download = await downloadPromise;

  expect(download.suggestedFilename()).toMatch(/\.zip$/);
  expectNoUnhandled(api);
});

test('設定儲存失敗時還原選項並顯示錯誤', async ({ page }) => {
  const { handlers } = exportHandlers({ failPatch: true });
  const api = await mockApi(page, handlers);
  await page.goto('/');

  await openSettings(page);
  const single = page.getByRole('radio', { name: '單一檔' });
  const zip = page.getByRole('radio', { name: '資料夾（zip）' });
  await expect(single).toBeChecked();

  await zip.click();
  await expect(page.getByRole('alert')).toContainText('設定儲存失敗');
  await expect(single).toBeChecked();
  await expect(zip).not.toBeChecked();
  expectNoUnhandled(api);
});

test('帳號選單依序列出設定與登出，Escape 關閉', async ({ page }) => {
  const api = await mockApi(page, {
    'GET /auth/me': {
      status: 200,
      json: guestUser({ is_guest: false, email: 'a@example.com', provider: 'google' }),
    },
  });
  await page.goto('/');
  const trigger = page.getByRole('button', { name: '帳號選單' });
  await trigger.click();
  await expect(page.getByRole('menuitem')).toHaveText(['設定', '登出']);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  expectNoUnhandled(api);
});
