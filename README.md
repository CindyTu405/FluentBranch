[English](README_en.md) | **繁體中文**

# FluentBranch

多模型 AI 聊天網站。對話不是一條直線而是一棵樹：在 AI 的回覆裡選一段文字，就能從那裡開一條分支追問，主對話不受干擾。

- 正式站：<https://fluentbranch.com>（目前僅限受邀使用者，尚未完全對外開放）
- 專案內部代號：CT-Chat-Router

## 展示影片

https://github.com/user-attachments/assets/78270ed4-3bd7-4a4c-9262-499483097318

## 功能

**對話與分支**
- 選取回覆中的文字即可開分支，分支在右側面板開啟，可同時開多個分頁
- 分支地圖：以樹狀圖檢視整個對話的所有分支（React Flow）
- 原文中被開過分支的段落會以標記顯示，點擊即可跳到該分支
- 重新生成回覆、編輯最後一則訊息、複製訊息

**模型**
- Google Gemini（原生 SDK）與 OpenRouter 上的模型
- 模型白名單：平台金鑰只能呼叫允許的模型，避免被拿去跑付費模型
- 使用者可用 OAuth 連結自己的 OpenRouter 帳號，金鑰加密後保存

**串流**
- 以 SSE 逐字輸出
- 生成在後端背景執行：切換到別的對話再切回來，會從斷點接著顯示，不會中斷生成

**帳號與用量**
- Google、GitHub 登入（httpOnly cookie session）
- 訪客模式：不登入也能試用，之後登入可把訪客對話轉到帳號下
- 每人每日訊息額度、全站每日上限、每分鐘限流
- 所有對話與分支都做擁有者檢查，使用者之間互相隔離

**匯出 Markdown**
- 從側欄 ⋯ 選單或對話頂部的按鈕，把整個對話連同所有分支匯出成 Markdown
- 兩種模式：單一 `.md` 檔，或 zip 資料夾（主線一個檔、每條分支各一個檔）
- 兩種連結格式：Obsidian `[[wiki 連結]]` 或標準 Markdown 連結；在原文開出的分支會變成文字上的連結
- 檔頭含 YAML frontmatter，每則訊息標註角色、模型與時間
- 預設模式與連結格式存在帳號設定裡；檔案在瀏覽器本地產生，不經過伺服器

**介面**
- 桌面與手機版面（手機側邊欄為抽屜、長按操作）
- 未登入時的首頁有可互動的分支示範

## 技術棧

| 層 | 使用 |
|---|---|
| 前端 | React 19、Vite 7、Tailwind CSS v4、react-markdown、React Flow、fflate、lucide-react |
| 後端 | Python 3.11+、FastAPI、SQLModel／SQLAlchemy、Alembic、Authlib、slowapi、uv |
| 資料庫 | PostgreSQL 16（pgvector 映像檔） |
| 基礎設施 | Docker Compose、nginx、AWS EC2、GitHub Actions |

## 架構重點

**對話樹**：每則訊息有 `parent_id` 指向上一則，根訊息的 `parent_id` 為 `NULL`。讀取對話時用 PostgreSQL 遞迴 CTE 從葉節點往上走回根，組成一條線性對話；刪除時依深度由深到淺刪，避開外鍵衝突。

**分支**：`Branch` 是獨立的資料表，記錄它從哪則訊息的哪一段文字（字元位移與文字快照）開出來。前端用 remark／rehype 的原始碼位移把選取範圍對應回 Markdown 原文，含 emoji 也不會錯位。

**模型路由**：`gemini` 開頭的模型走 `backend/gemini_llm.py`，其他一律走 `backend/openrouter_llm.py`。允許的模型由 `ALLOWED_MODELS` 決定。

**背景生成**：`POST /chat` 把生成交給背景工作，輸出寫進記憶體緩衝區並在結束時寫回資料庫。前端斷線後用 `GET /messages/{id}/stream?offset=N` 從斷點續讀。

## 專案結構

```text
.
├── backend/
│   ├── main.py                # FastAPI 應用：對話、分支、串流、模型選項
│   ├── auth_routes.py         # OAuth 登入、訪客、登出
│   ├── openrouter_connect.py  # 連結使用者自己的 OpenRouter 帳號
│   ├── models.py              # SQLModel 資料表
│   ├── database.py            # 資料庫連線
│   ├── gemini_llm.py          # Gemini 串流
│   ├── openrouter_llm.py      # OpenRouter 串流
│   ├── alembic/               # 資料庫 migration
│   └── dev/                   # 測試 harness（假模型）與開發工具
├── frontend/
│   ├── src/
│   │   ├── App.jsx            # 主畫面
│   │   ├── components/        # 側邊欄、訊息列表、分支面板等元件
│   │   └── hooks/
│   └── e2e/                   # Playwright 測試（API 以 mock 取代）
├── docs/                      # 各功能的教學與設計說明（HTML）
├── docker-compose.yml         # 本機開發
└── docker-compose.prod.yml    # 正式環境
```

## 本機開發

需要：Docker、Node.js 20+、[uv](https://docs.astral.sh/uv/)。

**1. 環境變數**：在專案根目錄建立 `.env`（不進版控）。最少需要：

| 變數 | 說明 |
|---|---|
| `POSTGRES_USER`、`POSTGRES_PASSWORD`、`POSTGRES_DB` | 本機資料庫帳密 |
| `GOOGLE_API_KEY` | Gemini 金鑰（只用 OpenRouter 可不填） |
| `OPENROUTER_API_KEY` | OpenRouter 金鑰 |
| `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` | Google OAuth（回呼網址 `http://localhost:8000/auth/google/callback`） |
| `GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET` | GitHub OAuth（回呼網址 `http://localhost:8000/auth/github/callback`） |
| `CREDENTIAL_ENCRYPTION_KEY` | 加密使用者 OpenRouter 金鑰用的 Fernet 金鑰 |

其他可調參數（額度、模型白名單、訪客限制等）及預設值見 `docker-compose.yml` 的 `api.environment`。

**2. 啟動後端與資料庫**

```bash
docker compose up -d
```

```bash
docker compose exec api alembic upgrade head
```

API 在 <http://localhost:8000>，pgAdmin 在 <http://localhost:5050>。後端原始碼掛載進容器，存檔即重載。

**3. 啟動前端**：在 `frontend/.env.local` 寫入 `VITE_API_URL=http://localhost:8000`，然後：

```bash
cd frontend && npm install && npm run dev
```

開啟 <http://localhost:5173>。

## 測試

後端 harness 使用假模型與臨時資料庫，不會呼叫真的 LLM。請指向臨時資料庫 `g2_tmp`（需先建立並跑過 `alembic upgrade head`），不要指向開發用的資料庫：

```bash
cd backend && POSTGRES_DB=g2_tmp ./dev/run_harnesses.sh
```

前端建置與 E2E 測試（E2E 的 API 全部由 mock 取代）：

```bash
cd frontend && npm run build
```

```bash
cd frontend && npm run test:e2e
```

每次 push 與對 `main` 的 PR 都會由 GitHub Actions 跑後端 harness 與前端建置（`.github/workflows/ci.yml`）。

## 部署

正式環境在 EC2 上以 `docker-compose.prod.yml` 執行，由 nginx 提供前端並代理 API。更新步驟：

1. `git pull`
2. `sudo docker compose up -d --build`
3. 有新增 `backend/alembic/versions/*` 時：`sudo docker compose exec api alembic upgrade head`

首次設定與注意事項見 `docs/20261102_prod-deploy-guide.html`。

## 文件

- `PLAN_v2.md`：產品規劃與進度
- `BUGS.md`、`BACKLOG.md`：已知問題與待討論需求
- `DESIGN_P3.md`：分支與標記位移的設計
- `docs/*.html`：各功能的教學說明
