"""使用者偏好（GET /auth/me 的 settings、PATCH /auth/settings、訪客合併時的沿用）端到端測試（本機 uvicorn，不連 LLM）。"""
import os
import random
import sys
import threading
import time
import uuid

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND_DIR)

os.environ["GUEST_IP_DAILY_GUESTS"] = "1000"
os.environ["CORS_ORIGINS"] = "http://localhost:5173"

import httpx  # noqa: E402
import uvicorn  # noqa: E402
from sqlalchemy import delete as sa_delete  # noqa: E402
from sqlmodel import Session, select  # noqa: E402

from database import engine  # noqa: E402

# 防呆：絕不對正式的 chat_db 跑（在 import main 之前就停）
if engine.url.database == "chat_db":
    print("REFUSED: this harness must not run against chat_db; use POSTGRES_DB=x2_tmp")
    sys.exit(1)

import main  # noqa: E402
import auth_routes  # noqa: E402
import guest  # noqa: E402
from models import AuthSession, GuestIpUsage, User  # noqa: E402

engine.echo = False
main.limiter.enabled = False
main.get_free_models = lambda session, force_refresh=False: []

from harness_util import free_port  # noqa: E402

PORT = free_port()
BASE = f"http://127.0.0.1:{PORT}"
DEFAULTS = {"export_format": "single", "export_link_style": "wiki"}

GH_NEXT: dict = {"id": None}


async def fake_authorize_access_token(request):
    return {"access_token": "fake"}


async def fake_fetch_github_user(token):
    return {"id": GH_NEXT["id"], "email": None}


auth_routes.is_provider_configured = lambda provider: True
auth_routes.oauth.github.authorize_access_token = fake_authorize_access_token
auth_routes._fetch_github_user = fake_fetch_github_user

PREFIX = f"10.{random.randint(0, 255)}.{random.randint(0, 255)}"
EXTRA_IPS: list[str] = []
OPEN_CLIENTS: list[httpx.Client] = []
CREATED_UIDS: list[uuid.UUID] = []
RESULTS: list[tuple[str, bool, str]] = []


def check(name: str, cond: bool, detail: str = ""):
    RESULTS.append((name, bool(cond), detail))
    print(f"PASS {name}" if cond else f"FAIL {name}: {detail}")


def run(fn):
    try:
        fn()
    except Exception as e:  # noqa: BLE001
        check(fn.__name__, False, f"exception: {e!r}")


def fresh_ip() -> str:
    ip = f"{PREFIX}.{len(EXTRA_IPS) + 1}"
    EXTRA_IPS.append(ip)
    return ip


def mk() -> httpx.Client:
    c = httpx.Client(base_url=BASE, timeout=60, headers={"X-Forwarded-For": fresh_ip()})
    OPEN_CLIENTS.append(c)
    return c


def tok(c: httpx.Client, name: str = "session") -> str | None:
    for ck in c.cookies.jar:
        if ck.name == name:
            return ck.value
    return None


def uid_of_token(token: str | None) -> uuid.UUID | None:
    if not token:
        return None
    with Session(engine) as s:
        a = s.exec(
            select(AuthSession).where(AuthSession.token_hash == auth_routes.hash_token(token))
        ).first()
        return a.user_id if a else None


def new_guest() -> httpx.Client:
    c = mk()
    r = c.post("/auth/guest")
    if r.status_code != 200 or r.json().get("created") is not True:
        raise RuntimeError(f"create guest failed: {r.status_code}")
    CREATED_UIDS.append(uid_of_token(tok(c)))
    return c


def new_account() -> httpx.Client:
    c = mk()
    gh = int(uuid.uuid4().hex[:15], 16)
    GH_NEXT["id"] = gh
    r = c.get("/auth/github/callback?code=fake&state=fake", follow_redirects=False)
    if r.status_code != 303:
        raise RuntimeError(f"login failed: {r.status_code}")
    CREATED_UIDS.append(uid_of_token(tok(c)))
    return c


def me_settings(c: httpx.Client) -> dict:
    return c.get("/auth/me").json()["settings"]


def stored_settings(c: httpx.Client):
    with Session(engine) as s:
        return s.get(User, uid_of_token(tok(c))).settings


def claim(account: httpx.Client, guest_client: httpx.Client, action: str) -> httpx.Response:
    account.cookies.set("guest_session", tok(guest_client), domain="127.0.0.1", path="/")
    return account.post("/auth/guest-claim", json={"action": action})


def s01_unauthenticated():
    c = mk()
    check("s01 GET /auth/me without cookie is 401", c.get("/auth/me").status_code == 401)
    r = c.patch("/auth/settings", json={"export_format": "zip"})
    check("s01 PATCH without cookie is 401", r.status_code == 401, str(r.status_code))


def s02_defaults():
    c = new_account()
    check("s02 fresh user settings equal defaults", me_settings(c) == DEFAULTS, str(me_settings(c)))
    check("s02 nothing stored yet", stored_settings(c) is None)


def s03_valid_patch():
    c = new_account()
    r = c.patch("/auth/settings", json={"export_format": "zip"})
    want = {"export_format": "zip", "export_link_style": "wiki"}
    check("s03 PATCH returns full merged settings", r.status_code == 200 and r.json() == want, f"{r.status_code} {r.text}")
    check("s03 PATCH is no-store", r.headers.get("cache-control") == "no-store")
    check("s03 persisted for /auth/me", me_settings(c) == want, str(me_settings(c)))
    r = c.patch("/auth/settings", json={"export_link_style": "markdown"})
    want2 = {"export_format": "zip", "export_link_style": "markdown"}
    check("s03 second key merges with first", r.json() == want2, r.text)
    r = c.patch("/auth/settings", json={})
    check("s03 empty body keeps settings", r.status_code == 200 and r.json() == want2, r.text)


def s04_guest_may_patch():
    c = new_guest()
    r = c.patch("/auth/settings", json={"export_format": "zip"})
    check("s04 guest PATCH ok", r.status_code == 200 and r.json()["export_format"] == "zip", r.text)


def s05_rejects_bad_input():
    c = new_account()
    r = c.patch("/auth/settings", json={"export_format": "zip", "theme": "dark"})
    check("s05 unknown key is 422", r.status_code == 422, str(r.status_code))
    r = c.patch("/auth/settings", json={"user_id": str(uuid.uuid4())})
    check("s05 id in body is 422", r.status_code == 422, str(r.status_code))
    r = c.patch("/auth/settings", json={"export_format": "tar"})
    check("s05 invalid value is 422", r.status_code == 422, str(r.status_code))
    r = c.patch("/auth/settings", json={"export_link_style": "html"})
    check("s05 invalid link style is 422", r.status_code == 422, str(r.status_code))
    check("s05 rejected requests stored nothing", stored_settings(c) is None, str(stored_settings(c)))


def s06_isolation():
    a, b = new_account(), new_account()
    a.patch("/auth/settings", json={"export_format": "zip", "export_link_style": "markdown"})
    check("s06 B unchanged after A's PATCH", me_settings(b) == DEFAULTS and stored_settings(b) is None, str(me_settings(b)))


def s07_merge_copies_when_account_null():
    g, a = new_guest(), new_account()
    g.patch("/auth/settings", json={"export_format": "zip"})
    r = claim(a, g, "merge")
    check("s07 merge ok", r.status_code == 200, r.text)
    want = {"export_format": "zip", "export_link_style": "wiki"}
    check("s07 account got guest settings", me_settings(a) == want, str(me_settings(a)))


def s08_merge_keeps_existing_account_settings():
    g, a = new_guest(), new_account()
    g.patch("/auth/settings", json={"export_format": "zip", "export_link_style": "markdown"})
    a.patch("/auth/settings", json={"export_format": "single"})
    r = claim(a, g, "merge")
    check("s08 merge ok", r.status_code == 200, r.text)
    check("s08 account settings not overwritten", stored_settings(a) == {"export_format": "single"}, str(stored_settings(a)))


def s09_merge_guest_without_settings():
    g, a = new_guest(), new_account()
    r = claim(a, g, "merge")
    check("s09 merge ok", r.status_code == 200, r.text)
    check("s09 account stays null", stored_settings(a) is None, str(stored_settings(a)))


def s10_discard_does_not_copy():
    g, a = new_guest(), new_account()
    g.patch("/auth/settings", json={"export_format": "zip"})
    r = claim(a, g, "discard")
    check("s10 discard ok", r.status_code == 200, r.text)
    check("s10 account stays null", stored_settings(a) is None, str(stored_settings(a)))


CASES = [
    s01_unauthenticated, s02_defaults, s03_valid_patch, s04_guest_may_patch, s05_rejects_bad_input,
    s06_isolation, s07_merge_copies_when_account_null, s08_merge_keeps_existing_account_settings,
    s09_merge_guest_without_settings, s10_discard_does_not_copy,
]


def start_server() -> uvicorn.Server:
    config = uvicorn.Config(
        main.app, host="127.0.0.1", port=PORT, log_level="warning",
        proxy_headers=True, forwarded_allow_ips="*",
    )
    server = uvicorn.Server(config)
    threading.Thread(target=server.run, daemon=True).start()
    deadline = time.time() + 20
    while not server.started and time.time() < deadline:
        time.sleep(0.05)
    if not server.started:
        raise RuntimeError(f"uvicorn did not start on 127.0.0.1:{PORT}")
    return server


def cleanup():
    try:
        hashes = [guest.hash_ip(ip) for ip in EXTRA_IPS]
        with Session(engine) as s:
            s.execute(sa_delete(GuestIpUsage).where(GuestIpUsage.ip_hash.in_(hashes)))
            for uid in dict.fromkeys(u for u in CREATED_UIDS if u):
                s.execute(sa_delete(AuthSession).where(AuthSession.user_id == uid))
                u = s.get(User, uid)
                if u is not None:
                    s.delete(u)
            s.commit()
    except Exception as e:  # noqa: BLE001
        print(f"cleanup FAILED: {e}")


def main_entry() -> int:
    server = None
    try:
        server = start_server()
        for fn in CASES:
            run(fn)
    except Exception as e:  # noqa: BLE001
        check("harness setup", False, f"exception: {e!r}")
    finally:
        for c in OPEN_CLIENTS:
            c.close()
        if server is not None:
            server.should_exit = True
        cleanup()

    total = len(RESULTS)
    failed = [(n, d) for n, ok, d in RESULTS if not ok]
    for n, d in failed:
        print(f"  FAIL {n}: {d}")
    if failed or total == 0:
        print(f"FAILED {len(failed)}/{total}")
        return 1
    print(f"ALL PASS ({total})")
    return 0


if __name__ == "__main__":
    sys.exit(main_entry())
