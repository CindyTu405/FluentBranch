**English** | [繁體中文](README.md)

# FluentBranch

A multi-model AI chat site where a conversation is a tree, not a line. Select any passage in an AI reply to open a branch and ask a follow-up there, without cluttering the main thread.

- Live site: <https://fluentbranch.com> (invite-only for now, not fully public yet)
- Internal codename: CT-Chat-Router

## Demo

https://github.com/user-attachments/assets/78270ed4-3bd7-4a4c-9262-499483097318

## Features

**Conversations and branches**
- Select text in a reply to open a branch; branches open in a side panel, several at once as tabs
- Branch map: a tree view of every branch in a conversation (React Flow)
- Passages that have branches are highlighted in the source message; click one to jump to its branch
- Regenerate a reply, edit the last message, copy a message

**Models**
- Google Gemini (native SDK) and models on OpenRouter
- Model allowlist: the platform key can only call approved models, so it can't be spent on paid ones
- Users can link their own OpenRouter account via OAuth; the key is stored encrypted

**Streaming**
- Token-by-token output over SSE
- Generation runs as a backend background task: switch to another chat and back, and the reply resumes where it left off instead of being cut off

**Accounts and usage**
- Google and GitHub sign-in (httpOnly cookie sessions)
- Guest mode: try it without signing in, then move the guest chats into your account after signing in
- Per-user daily message quota, a site-wide daily cap, and per-minute rate limiting
- Ownership checks on every chat and branch; users are isolated from each other

**Markdown export**
- Export a whole conversation, with all its branches, from the sidebar ⋯ menu or the button in the chat header
- Two modes: a single `.md` file, or a zip folder (one file for the main thread, one per branch)
- Two link styles: Obsidian `[[wiki links]]` or standard Markdown links; branches opened from a passage become links on that text
- YAML frontmatter at the top; each message is labeled with role, model and time
- The default mode and link style are saved in account settings; files are built in the browser and never pass through the server

**Interface**
- Desktop and mobile layouts (drawer sidebar and long-press actions on mobile)
- Interactive branching demo on the signed-out landing page

## Tech stack

| Layer | Tools |
|---|---|
| Frontend | React 19, Vite 7, Tailwind CSS v4, react-markdown, React Flow, fflate, lucide-react |
| Backend | Python 3.11+, FastAPI, SQLModel / SQLAlchemy, Alembic, Authlib, slowapi, uv |
| Database | PostgreSQL 16 (pgvector image) |
| Infrastructure | Docker Compose, nginx, AWS EC2, GitHub Actions |

## Architecture notes

**Conversation tree**: each message has a `parent_id` pointing to the previous one; the root's `parent_id` is `NULL`. Reading a chat walks from a leaf up to the root with a PostgreSQL recursive CTE and returns a linear thread. Deleting removes nodes deepest-first to avoid foreign-key conflicts.

**Branches**: `Branch` is its own table that records which passage of which message it came from (character offsets plus a text snapshot). The frontend maps the selection back to the Markdown source using remark/rehype source offsets, so emoji don't shift the positions.

**Model routing**: models starting with `gemini` go to `backend/gemini_llm.py`; everything else goes to `backend/openrouter_llm.py`. `ALLOWED_MODELS` controls which models are allowed.

**Background generation**: `POST /chat` hands generation to a background task that writes into an in-memory buffer and saves to the database when done. After a disconnect the frontend resumes with `GET /messages/{id}/stream?offset=N`.

## Project layout

```text
.
├── backend/
│   ├── main.py                # FastAPI app: chats, branches, streaming, model options
│   ├── auth_routes.py         # OAuth sign-in, guests, sign-out
│   ├── openrouter_connect.py  # Link a user's own OpenRouter account
│   ├── models.py              # SQLModel tables
│   ├── database.py            # Database connection
│   ├── gemini_llm.py          # Gemini streaming
│   ├── openrouter_llm.py      # OpenRouter streaming
│   ├── alembic/               # Database migrations
│   └── dev/                   # Test harnesses (fake LLM) and dev tools
├── frontend/
│   ├── src/
│   │   ├── App.jsx            # Main screen
│   │   ├── components/        # Sidebar, message list, branch panel, etc.
│   │   └── hooks/
│   └── e2e/                   # Playwright tests (API mocked)
├── docs/                      # Per-feature guides and design notes (HTML, Chinese)
├── docker-compose.yml         # Local development
└── docker-compose.prod.yml    # Production
```

## Local development

Requires Docker, Node.js 20+ and [uv](https://docs.astral.sh/uv/).

**1. Environment**: create `.env` in the repo root (not committed). Minimum:

| Variable | Purpose |
|---|---|
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Local database credentials |
| `GOOGLE_API_KEY` | Gemini key (optional if you only use OpenRouter) |
| `OPENROUTER_API_KEY` | OpenRouter key |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth (callback `http://localhost:8000/auth/google/callback`) |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | GitHub OAuth (callback `http://localhost:8000/auth/github/callback`) |
| `CREDENTIAL_ENCRYPTION_KEY` | Fernet key that encrypts users' OpenRouter keys |

Other settings (quotas, model allowlist, guest limits) and their defaults are in `api.environment` of `docker-compose.yml`.

**2. Start the backend and database**

```bash
docker compose up -d
```

```bash
docker compose exec api alembic upgrade head
```

The API runs at <http://localhost:8000> and pgAdmin at <http://localhost:5050>. The backend source is mounted into the container and reloads on save.

**3. Start the frontend**: put `VITE_API_URL=http://localhost:8000` in `frontend/.env.local`, then:

```bash
cd frontend && npm install && npm run dev
```

Open <http://localhost:5173>.

## Tests

Backend harnesses use a fake LLM and a throwaway database, so no real model is called. Point them at the throwaway database `g2_tmp` (create it and run `alembic upgrade head` first), never your dev database:

```bash
cd backend && POSTGRES_DB=g2_tmp ./dev/run_harnesses.sh
```

Frontend build and end-to-end tests (the API is fully mocked in E2E):

```bash
cd frontend && npm run build
```

```bash
cd frontend && npm run test:e2e
```

GitHub Actions runs the backend harnesses and the frontend build on every push and on pull requests to `main` (`.github/workflows/ci.yml`).

## Deployment

Production runs on EC2 with `docker-compose.prod.yml`; nginx serves the frontend and proxies the API. To update:

1. `git pull`
2. `sudo docker compose up -d --build`
3. If the pull added `backend/alembic/versions/*`: `sudo docker compose exec api alembic upgrade head`

First-time setup and caveats: `docs/20261102_prod-deploy-guide.html`.

## Documents (Chinese)

- `PLAN_v2.md`: product plan and progress
- `BUGS.md`, `BACKLOG.md`: known issues and open requests
- `DESIGN_P3.md`: design of branches and highlight offsets
- `docs/*.html`: per-feature guides
