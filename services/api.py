"""SmartDev Hub API Server - The brain of the operation.

REST API + WebSocket for real-time updates.
Accessible from any device: phone, tablet, desktop.
"""

import asyncio
import hashlib
import hmac
import json
import logging
import os
import sys
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect, Depends, Header
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates

from .claude_bridge import ClaudeBridge
from .config_loader import HubConfig
from .github_sync import GitHubSync
from .llm_bridge import LLMBridge
from .models import CommandRequest, CommandResponse, DeployRequest
from .notifier import Notifier
from .project_runner import ProjectRunner
from .security_scanner import SecurityScanner

logger = logging.getLogger("smartdev.api")

# Global instances
config: HubConfig = None
runner: ProjectRunner = None
syncer: GitHubSync = None
notifier: Notifier = None
llm: LLMBridge = None
claude: ClaudeBridge = None
security: SecurityScanner = None
ws_clients: set[WebSocket] = set()
command_history: list[dict] = []


@asynccontextmanager
async def lifespan(app: FastAPI):
    global config, runner, syncer, notifier, llm, claude, security

    config_dir = os.environ.get("SMARTDEV_CONFIG", str(Path(__file__).parent.parent / "config"))
    config = HubConfig(config_dir)
    runner = ProjectRunner(config)
    syncer = GitHubSync(config)
    notifier = Notifier(config)
    llm = LLMBridge()
    claude = ClaudeBridge(str(config.get_base_dir()))
    security = SecurityScanner(config=config, notifier=notifier, llm=llm)

    sync_task = asyncio.create_task(syncer.run_periodic_sync(runner))
    broadcast_task = asyncio.create_task(broadcast_status_loop())
    await security.start()

    logger.info("SmartDev Hub started")
    await notifier.send("SmartDev Hub started", "success")

    yield

    sync_task.cancel()
    broadcast_task.cancel()
    await security.stop()
    await runner.stop_all()
    logger.info("SmartDev Hub stopped")


app = FastAPI(
    title="SmartDev Hub",
    description="Remote multi-project management system",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

BASE_DIR = Path(__file__).parent.parent
app.mount("/static", StaticFiles(directory=str(BASE_DIR / "web" / "static")), name="static")
templates = Jinja2Templates(directory=str(BASE_DIR / "web" / "templates"))


# --- Auth ---

async def verify_token(authorization: Optional[str] = Header(None)):
    token = config.get_api_token()
    if not token:
        return True
    if not authorization:
        raise HTTPException(status_code=401, detail="Missing Authorization header")
    provided = authorization.replace("Bearer ", "")
    if provided != token:
        raise HTTPException(status_code=401, detail="Invalid token")
    return True


# --- WebSocket broadcast ---

async def broadcast_status_loop():
    global ws_clients
    while True:
        try:
            if ws_clients:
                data = {
                    "type": "status",
                    "projects": runner.get_all_states(),
                    "sync": syncer.get_sync_status(),
                    "llm": llm.get_status(),
                    "claude": claude.get_status(),
                    "security": security.get_status() if security else {},
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                }
                msg = json.dumps(data, default=str)
                dead = set()
                for ws in ws_clients:
                    try:
                        await ws.send_text(msg)
                    except Exception:
                        dead.add(ws)
                ws_clients -= dead
        except Exception as e:
            logger.error(f"Broadcast error: {e}")
        await asyncio.sleep(3)


async def broadcast_event(event_type: str, data: dict):
    global ws_clients
    msg = json.dumps({"type": event_type, **data}, default=str)
    dead = set()
    for ws in ws_clients:
        try:
            await ws.send_text(msg)
        except Exception:
            dead.add(ws)
    ws_clients -= dead


# --- Dashboard ---

@app.get("/", response_class=HTMLResponse)
async def dashboard(request: Request):
    return templates.TemplateResponse("dashboard.html", {"request": request})


# --- WebSocket ---

@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    token = websocket.query_params.get("token", "")
    expected = config.get_api_token()
    is_authed = not expected or token == expected

    await websocket.accept()
    ws_clients.add(websocket)

    try:
        data = {
            "type": "init",
            "projects": runner.get_all_states(),
            "sync": syncer.get_sync_status(),
            "llm": llm.get_status(),
            "claude": claude.get_status(),
        }
        await websocket.send_text(json.dumps(data, default=str))

        while True:
            msg = await websocket.receive_text()
            try:
                cmd = json.loads(msg)
                result = await handle_ws_command(cmd)
                await websocket.send_text(json.dumps(result, default=str))
            except json.JSONDecodeError:
                await websocket.send_text(json.dumps({"error": "Invalid JSON"}))
    except WebSocketDisconnect:
        ws_clients.discard(websocket)


async def handle_ws_command(cmd: dict) -> dict:
    action = cmd.get("action", "")
    project = cmd.get("project", "")

    if action == "start" and project:
        ok, msg = await runner.start_project(project)
        return {"action": "start", "project": project, "success": ok, "message": msg}
    elif action == "stop" and project:
        ok, msg = runner.stop_project(project)
        return {"action": "stop", "project": project, "success": ok, "message": msg}
    elif action == "restart" and project:
        ok, msg = await runner.restart_project(project)
        return {"action": "restart", "project": project, "success": ok, "message": msg}
    elif action == "deploy" and project:
        ok, msg = await runner.deploy_project(project)
        return {"action": "deploy", "project": project, "success": ok, "message": msg}
    elif action == "sync" and project:
        ok, msg = await syncer.clone_or_pull(project)
        return {"action": "sync", "project": project, "success": ok, "message": msg}
    elif action == "sync_all":
        results = await syncer.sync_all()
        return {"action": "sync_all", "success": True, "results": results}
    elif action == "logs" and project:
        lines = cmd.get("lines", 100)
        logs = runner.get_logs(project, lines)
        return {"action": "logs", "project": project, "logs": logs}
    elif action == "chat":
        message = cmd.get("message", "")
        response = await llm.chat(message)
        return {"action": "chat", "response": response}
    elif action == "claude":
        message = cmd.get("message", "")
        project = cmd.get("project")
        session_id = cmd.get("session_id")
        result = await claude.run_command(message, project=project, session_id=session_id)
        return {"action": "claude", **result}
    elif action == "claude_multi":
        message = cmd.get("message", "")
        projects = cmd.get("projects", [])
        results = await claude.run_in_multiple_projects(message, projects)
        return {"action": "claude_multi", "results": results}
    elif action == "claude_auto":
        project = cmd.get("project", "")
        task = cmd.get("task", "")
        steps = cmd.get("steps")
        result = await claude.auto_task(task, project, steps)
        return {"action": "claude_auto", **result}
    else:
        return {"error": f"Unknown action: {action}"}


# --- REST API: Projects ---

@app.get("/api/projects")
async def list_projects(auth=Depends(verify_token)):
    return runner.get_all_states()


@app.get("/api/projects/{name}")
async def get_project(name: str, auth=Depends(verify_token)):
    states = runner.get_all_states()
    if name not in states:
        raise HTTPException(404, f"Project '{name}' not found")
    return states[name]


@app.post("/api/projects/{name}/start")
async def start_project(name: str, auth=Depends(verify_token)):
    ok, msg = await runner.start_project(name)
    if ok:
        await notifier.send(f"Started project: {name}", "success")
        await broadcast_event("project_started", {"project": name})
    return CommandResponse(success=ok, message=msg)


@app.post("/api/projects/{name}/stop")
async def stop_project(name: str, auth=Depends(verify_token)):
    ok, msg = runner.stop_project(name)
    if ok:
        await notifier.send(f"Stopped project: {name}", "info")
        await broadcast_event("project_stopped", {"project": name})
    return CommandResponse(success=ok, message=msg)


@app.post("/api/projects/{name}/restart")
async def restart_project(name: str, auth=Depends(verify_token)):
    ok, msg = await runner.restart_project(name)
    return CommandResponse(success=ok, message=msg)


@app.post("/api/projects/{name}/deploy")
async def deploy_project(name: str, req: Optional[DeployRequest] = None, auth=Depends(verify_token)):
    ok, msg = await runner.deploy_project(name)
    if ok:
        await notifier.send(f"Deployed project: {name}", "success")
        await broadcast_event("project_deployed", {"project": name})
    return CommandResponse(success=ok, message=msg)


@app.get("/api/projects/{name}/logs")
async def get_logs(name: str, lines: int = 100, auth=Depends(verify_token)):
    return {"logs": runner.get_logs(name, lines)}


@app.post("/api/projects/{name}/sync")
async def sync_project(name: str, auth=Depends(verify_token)):
    ok, msg = await syncer.clone_or_pull(name)
    return CommandResponse(success=ok, message=msg)


# --- REST API: Project CRUD ---

@app.post("/api/projects")
async def create_project(req: dict, auth=Depends(verify_token)):
    name = req.get("name", "").strip()
    if not name:
        raise HTTPException(400, "Tên dự án không được để trống")
    if config.get_project(name):
        raise HTTPException(409, f"Dự án '{name}' đã tồn tại")
    proj = {}
    for k in ("repo", "branch", "run_cmd", "build_cmd", "deploy_cmd", "port",
              "description", "type", "health_url", "docker"):
        if k in req and req[k] not in (None, ""):
            proj[k] = req[k]
    proj.setdefault("branch", "main")
    proj.setdefault("auto_sync", True)
    proj.setdefault("auto_deploy", False)
    config.add_project(name, proj)
    runner.reload_projects()
    await broadcast_event("project_created", {"project": name})
    return {"success": True, "message": f"Đã tạo dự án '{name}'"}


@app.put("/api/projects/{name}")
async def update_project(name: str, req: dict, auth=Depends(verify_token)):
    if not config.get_project(name):
        raise HTTPException(404, f"Dự án '{name}' không tồn tại")
    proj = config.get_project(name).copy()
    for k in ("repo", "branch", "run_cmd", "build_cmd", "deploy_cmd", "port",
              "description", "type", "health_url", "docker", "auto_sync", "auto_deploy"):
        if k in req:
            if req[k] in (None, ""):
                proj.pop(k, None)
            else:
                proj[k] = req[k]
    config.add_project(name, proj)
    runner.reload_projects()
    return {"success": True, "message": f"Đã cập nhật dự án '{name}'"}


@app.delete("/api/projects/{name}")
async def delete_project(name: str, auth=Depends(verify_token)):
    if not config.get_project(name):
        raise HTTPException(404, f"Dự án '{name}' không tồn tại")
    runner.stop_project(name)
    config.remove_project(name)
    runner.reload_projects()
    await broadcast_event("project_deleted", {"project": name})
    return {"success": True, "message": f"Đã xóa dự án '{name}'"}


@app.post("/api/projects/ai-config")
async def ai_project_config(request: Request, auth=Depends(verify_token)):
    data = await request.json()
    prompt = data.get("prompt", "").strip()
    if not prompt:
        raise HTTPException(400, "Prompt không được để trống")
    system_prompt = """Bạn là trợ lý cấu hình dự án. Dựa vào mô tả của người dùng, hãy tạo cấu hình dự án phù hợp.
Trả về JSON (không có markdown, không có ```json) với các trường sau:
{
  "name": "tên-dự-án-kebab-case",
  "repo": "github-username/repo-name hoặc rỗng",
  "branch": "main",
  "port": 3000,
  "type": "node|python|react|api|web|docker|other",
  "description": "mô tả ngắn",
  "run_cmd": "lệnh chạy dự án",
  "build_cmd": "lệnh build",
  "deploy_cmd": "lệnh deploy",
  "auto_sync": true,
  "auto_deploy": false
}
Chỉ trả về JSON thuần, không giải thích gì thêm."""
    full_prompt = f"{system_prompt}\n\nMô tả dự án: {prompt}"
    try:
        response = await llm.chat(full_prompt)
        import json
        text = response.strip()
        if text.startswith("```"):
            text = text.split("\n", 1)[1].rsplit("```", 1)[0].strip()
        config_data = json.loads(text)
        return {"success": True, "config": config_data}
    except json.JSONDecodeError:
        return {"success": True, "config": {"name": "", "description": prompt}, "warning": "AI trả về không đúng định dạng, vui lòng điền thủ công"}
    except Exception as e:
        return {"success": False, "message": f"Lỗi AI: {str(e)}"}


# --- REST API: Sync ---

@app.post("/api/sync/all")
async def sync_all(auth=Depends(verify_token)):
    results = await syncer.sync_all()
    return {"success": True, "results": results}


@app.get("/api/sync/status")
async def sync_status(auth=Depends(verify_token)):
    return syncer.get_sync_status()


# --- REST API: GitHub Webhook ---

@app.post("/api/webhook/github")
async def github_webhook(request: Request):
    body = await request.body()
    secret = config.github.get("webhook_secret", "")

    if secret:
        sig = request.headers.get("X-Hub-Signature-256", "")
        expected = "sha256=" + hmac.new(
            secret.encode(), body, hashlib.sha256
        ).hexdigest()
        if not hmac.compare_digest(sig, expected):
            raise HTTPException(403, "Invalid signature")

    payload = json.loads(body)
    event = request.headers.get("X-GitHub-Event", "")

    if event == "push":
        ok, msg = await syncer.handle_webhook(payload)
        if ok:
            repo = payload.get("repository", {}).get("full_name", "")
            await notifier.send(f"Push received: {repo}\n{msg}", "info")

            for name, proj in config.projects.items():
                if proj.get("repo") == repo and proj.get("auto_deploy", False):
                    deploy_ok, deploy_msg = await runner.deploy_project(name)
                    if deploy_ok:
                        await notifier.send(f"Auto-deployed: {name}", "success")
        return CommandResponse(success=ok, message=msg)

    return CommandResponse(success=True, message=f"Event '{event}' ignored")


# --- REST API: LLM Bridge ---

@app.get("/api/llm/status")
async def llm_status(auth=Depends(verify_token)):
    return llm.get_status()


@app.get("/api/llm/health")
async def llm_health(auth=Depends(verify_token)):
    return await llm.health()


@app.post("/api/llm/providers")
async def add_llm_provider(request: Request, auth=Depends(verify_token)):
    data = await request.json()
    name = data.get("name", "")
    provider_type = data.get("type", "")
    kwargs = {k: v for k, v in data.items() if k not in ("name", "type")}
    msg = llm.add_provider(name, provider_type, **kwargs)
    return CommandResponse(success=True, message=msg)


@app.delete("/api/llm/providers/{name}")
async def remove_llm_provider(name: str, auth=Depends(verify_token)):
    msg = llm.remove_provider(name)
    return CommandResponse(success=True, message=msg)


@app.post("/api/llm/chat")
async def llm_chat(request: Request, auth=Depends(verify_token)):
    data = await request.json()
    message = data.get("message", "")
    response = await llm.chat(message)
    return {"response": response}


@app.post("/api/llm/active/{name}")
async def set_active_provider(name: str, auth=Depends(verify_token)):
    msg = llm.set_active(name)
    return CommandResponse(success=True, message=msg)


# --- REST API: Claude Code (Subscription) ---

@app.get("/api/claude/status")
async def claude_status(auth=Depends(verify_token)):
    return claude.get_status()


@app.get("/api/claude/auth")
async def claude_auth(auth=Depends(verify_token)):
    return await claude.check_auth()


@app.post("/api/claude/run")
async def claude_run(request: Request, auth=Depends(verify_token)):
    data = await request.json()
    message = data.get("message", "")
    project = data.get("project")
    session_id = data.get("session_id")
    timeout = data.get("timeout", 300)
    if not message:
        raise HTTPException(400, "message is required")
    result = await claude.run_command(message, project=project, timeout=timeout, session_id=session_id)
    return result


@app.post("/api/claude/run-multi")
async def claude_run_multi(request: Request, auth=Depends(verify_token)):
    data = await request.json()
    message = data.get("message", "")
    projects = data.get("projects", [])
    if not message or not projects:
        raise HTTPException(400, "message and projects are required")
    results = await claude.run_in_multiple_projects(message, projects)
    return results


@app.post("/api/claude/auto-task")
async def claude_auto_task(request: Request, auth=Depends(verify_token)):
    data = await request.json()
    task = data.get("task", "")
    project = data.get("project", "")
    steps = data.get("steps")
    if not task or not project:
        raise HTTPException(400, "task and project are required")
    result = await claude.auto_task(task, project, steps)
    return result


@app.post("/api/claude/sessions")
async def create_claude_session(request: Request, auth=Depends(verify_token)):
    data = await request.json()
    session = claude.create_session(data.get("project"), data.get("name", ""))
    return session.to_dict()


@app.get("/api/claude/sessions")
async def list_claude_sessions(auth=Depends(verify_token)):
    return claude.list_sessions()


@app.delete("/api/claude/sessions/{session_id}")
async def close_claude_session(session_id: str, auth=Depends(verify_token)):
    ok = claude.close_session(session_id)
    return CommandResponse(success=ok, message="Session closed" if ok else "Session not found")


# --- REST API: System ---

def _get_power_info():
    """Estimate power consumption from CPU/system sensors."""
    import psutil
    power = {"available": False}
    try:
        cpu_pct = psutil.cpu_percent(interval=0)
        cpu_count = psutil.cpu_count(logical=False) or psutil.cpu_count() or 1
        base_watts = 10
        cpu_tdp = cpu_count * 15
        ram_watts = 3
        disk_watts = 5
        estimated_watts = base_watts + (cpu_tdp * cpu_pct / 100) + ram_watts + disk_watts
        monthly_kwh = (estimated_watts * 24 * 30) / 1000
        cost_per_kwh = 2500
        monthly_cost_vnd = monthly_kwh * cost_per_kwh
        power = {
            "available": True,
            "current_watts": round(estimated_watts, 1),
            "cpu_watts": round(cpu_tdp * cpu_pct / 100, 1),
            "monthly_kwh": round(monthly_kwh, 2),
            "monthly_cost_vnd": round(monthly_cost_vnd),
            "cost_per_kwh": cost_per_kwh,
        }
        try:
            with open("/sys/class/powercap/intel-rapl:0/energy_uj", "r") as f:
                power["rapl_available"] = True
        except (FileNotFoundError, PermissionError):
            power["rapl_available"] = False
    except Exception:
        pass
    return power


@app.get("/api/public/dashboard")
async def public_dashboard_status():
    """Public endpoint for dashboard - no auth required."""
    import psutil
    import platform
    mem = psutil.virtual_memory()
    disk = psutil.disk_usage("/")
    disks = [{"mount": "/", "label": "SSD", "percent": disk.percent, "used": disk.used, "total": disk.total}]
    try:
        hdd = psutil.disk_usage("/data")
        disks.append({"mount": "/data", "label": "HDD", "percent": hdd.percent, "used": hdd.used, "total": hdd.total})
    except Exception:
        pass
    net = psutil.net_io_counters()
    net_info = {"bytes_sent": net.bytes_sent, "bytes_recv": net.bytes_recv}
    try:
        addrs = psutil.net_if_addrs()
        stats = psutil.net_if_stats()
        for iface, snics in addrs.items():
            if iface == "lo" or not stats.get(iface, None) or not stats[iface].isup:
                continue
            for snic in snics:
                if snic.family == 2:
                    net_info["interface"] = iface
                    speed = stats[iface].speed
                    if iface.startswith(("eth", "veth")) and speed >= 10000:
                        speed = 1000
                    net_info["speed"] = speed
                    break
            if "interface" in net_info:
                break
    except Exception:
        pass
    gpu_info = None
    try:
        import json as _json
        with open("/app/config/gpu_stats.json", "r") as f:
            gpu_info = _json.load(f)
    except Exception:
        try:
            import subprocess
            nv = subprocess.run(["nvidia-smi", "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu", "--format=csv,noheader,nounits"], capture_output=True, text=True, timeout=5)
            if nv.returncode == 0 and nv.stdout.strip():
                parts = nv.stdout.strip().split(", ")
                gpu_info = {"name": parts[0], "usage": float(parts[1]), "mem_used": float(parts[2]), "mem_total": float(parts[3]), "temp": float(parts[4])}
        except Exception:
            pass
    boot_time = datetime.fromtimestamp(psutil.boot_time(), tz=timezone.utc)
    uptime_seconds = (datetime.now(timezone.utc) - boot_time).total_seconds()
    try:
        hostname = platform.node()
    except Exception:
        hostname = "Unknown"
    try:
        import socket
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
    except Exception:
        ip = "127.0.0.1"
    return {
        "cpu_percent": psutil.cpu_percent(interval=1),
        "memory": {"percent": mem.percent, "used": mem.used, "total": mem.total},
        "disk": {"percent": disk.percent, "used": disk.used, "total": disk.total},
        "disks": disks,
        "uptime_seconds": int(uptime_seconds),
        "hostname": hostname,
        "ip": ip,
        "projects_running": sum(1 for s in runner.states.values() if s.status == "running"),
        "projects_total": len(runner.states),
        "power": _get_power_info(),
        "network": net_info,
        "gpu": gpu_info,
        "security": security.get_status() if security else {},
    }


@app.get("/api/system/status")
async def system_status(auth=Depends(verify_token)):
    import psutil
    return {
        "cpu_percent": psutil.cpu_percent(interval=1),
        "memory": dict(psutil.virtual_memory()._asdict()),
        "disk": dict(psutil.disk_usage("/")._asdict()),
        "uptime": datetime.now(timezone.utc).isoformat(),
        "projects_running": sum(
            1 for s in runner.states.values() if s.status == "running"
        ),
        "projects_total": len(runner.states),
    }


@app.post("/api/system/reload")
async def reload_config(auth=Depends(verify_token)):
    config.reload()
    runner.reload_projects()
    return CommandResponse(success=True, message="Configuration reloaded")


# --- REST API: File Manager ---

@app.get("/api/files/disks")
async def list_disks():
    import psutil
    result = []
    for part in psutil.disk_partitions(all=False):
        try:
            usage = psutil.disk_usage(part.mountpoint)
            result.append({
                "device": part.device,
                "mount": part.mountpoint,
                "fstype": part.fstype,
                "total": usage.total,
                "used": usage.used,
                "free": usage.free,
                "percent": usage.percent,
            })
        except Exception:
            pass
    return result


@app.get("/api/files/browse")
async def browse_files(path: str = "/data"):
    import os, stat
    base = os.path.realpath(path)
    allowed = ["/data", "/app", "/tmp"]
    if not any(base == a or base.startswith(a + "/") for a in allowed):
        raise HTTPException(403, "Không được phép truy cập đường dẫn này")
    if not os.path.isdir(base):
        raise HTTPException(404, "Thư mục không tồn tại")
    items = []
    try:
        for name in sorted(os.listdir(base)):
            fp = os.path.join(base, name)
            try:
                st = os.stat(fp)
                items.append({
                    "name": name,
                    "path": fp,
                    "is_dir": os.path.isdir(fp),
                    "size": st.st_size if not os.path.isdir(fp) else None,
                    "modified": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
                    "permissions": stat.filemode(st.st_mode),
                })
            except Exception:
                items.append({"name": name, "path": fp, "is_dir": False, "size": 0, "modified": None, "permissions": "?"})
    except PermissionError:
        raise HTTPException(403, "Không có quyền đọc thư mục này")
    return {"path": base, "parent": os.path.dirname(base) if base != "/" else None, "items": items}


@app.post("/api/files/mkdir")
async def make_directory(req: dict):
    import os
    path = req.get("path", "").strip()
    if not path or not path.startswith("/data"):
        raise HTTPException(403, "Chỉ được tạo thư mục trong /data")
    try:
        os.makedirs(path, exist_ok=True)
        return {"success": True, "message": f"Đã tạo thư mục {path}"}
    except Exception as e:
        return {"success": False, "message": str(e)}


@app.post("/api/files/delete")
async def delete_file(req: dict):
    import os, shutil
    path = req.get("path", "").strip()
    if not path or not path.startswith("/data"):
        raise HTTPException(403, "Chỉ được xóa trong /data")
    if not os.path.exists(path):
        raise HTTPException(404, "Không tìm thấy")
    try:
        if os.path.isdir(path):
            shutil.rmtree(path)
        else:
            os.remove(path)
        return {"success": True, "message": f"Đã xóa {os.path.basename(path)}"}
    except Exception as e:
        return {"success": False, "message": str(e)}


@app.post("/api/files/rename")
async def rename_file(req: dict):
    import os
    old = req.get("old_path", "").strip()
    new_name = req.get("new_name", "").strip()
    if not old or not old.startswith("/data") or not new_name:
        raise HTTPException(403, "Chỉ được đổi tên trong /data")
    new_path = os.path.join(os.path.dirname(old), new_name)
    try:
        os.rename(old, new_path)
        return {"success": True, "message": f"Đã đổi tên thành {new_name}"}
    except Exception as e:
        return {"success": False, "message": str(e)}


@app.get("/api/command/history")
async def get_command_history(auth=Depends(verify_token)):
    return command_history[-50:]


# --- REST API: Execute shell command ---

@app.post("/api/exec")
async def exec_command(req: CommandRequest, auth=Depends(verify_token)):
    cwd = None
    if req.project:
        cwd = str(config.get_base_dir() / req.project)

    try:
        proc = await asyncio.create_subprocess_shell(
            req.command,
            cwd=cwd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
        )
        stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=60)
        output = stdout.decode("utf-8", errors="replace")

        entry = {
            "command": req.command,
            "project": req.project,
            "output": output[:2000],
            "exit_code": proc.returncode,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
        command_history.append(entry)
        if len(command_history) > 200:
            command_history.pop(0)

        return CommandResponse(
            success=proc.returncode == 0,
            message=output[:2000],
            data={"exit_code": proc.returncode},
        )
    except asyncio.TimeoutError:
        return CommandResponse(success=False, message="Command timed out (60s)")
    except Exception as e:
        return CommandResponse(success=False, message=str(e))


# --- REST API: Security ---

@app.get("/api/security/status")
async def security_status(auth=Depends(verify_token)):
    return security.get_status()


@app.get("/api/security/events")
async def security_events(limit: int = 50, threat_level: str = None, auth=Depends(verify_token)):
    return security.get_events(limit=limit, threat_level=threat_level)


@app.get("/api/security/scan")
async def security_scan_results(auth=Depends(verify_token)):
    return security.get_scan_results()


@app.post("/api/security/scan")
async def trigger_security_scan(auth=Depends(verify_token)):
    results = await security.run_full_scan()
    await broadcast_event("security_scan", {"results": results.get("summary", {})})
    return results


@app.get("/api/security/blocked")
async def security_blocked_ips(auth=Depends(verify_token)):
    return security.get_blocked_ips()


@app.post("/api/security/unblock/{ip}")
async def security_unblock_ip(ip: str, auth=Depends(verify_token)):
    msg = await security.unblock_ip(ip)
    return CommandResponse(success=True, message=msg)


@app.post("/api/security/resolve/{event_id}")
async def security_resolve_event(event_id: str, auth=Depends(verify_token)):
    ok = security.resolve_event(event_id)
    return CommandResponse(success=ok, message="Event resolved" if ok else "Event not found")


@app.get("/api/public/projects")
async def public_project_list():
    return runner.get_all_states()


# --- REST API: Workspace ---

import json as _json
_ws_sessions_file = "/app/config/workspace_sessions.json"
_ws_history_dir = "/app/config/workspace_history"

def _ensure_ws_dirs():
    import os
    os.makedirs(_ws_history_dir, exist_ok=True)
    if not os.path.exists(_ws_sessions_file):
        with open(_ws_sessions_file, "w") as f:
            _json.dump([], f)

@app.get("/api/workspace/sessions")
async def ws_get_sessions():
    _ensure_ws_dirs()
    try:
        with open(_ws_sessions_file) as f:
            sessions = _json.load(f)
        return {"sessions": sessions}
    except Exception:
        return {"sessions": []}

@app.post("/api/workspace/sessions")
async def ws_create_session(request: Request):
    _ensure_ws_dirs()
    data = await request.json()
    try:
        with open(_ws_sessions_file) as f:
            sessions = _json.load(f)
    except Exception:
        sessions = []
    sessions.insert(0, data)
    with open(_ws_sessions_file, "w") as f:
        _json.dump(sessions, f, ensure_ascii=False)
    return {"success": True}

@app.get("/api/workspace/history/{session_id}")
async def ws_get_history(session_id: str):
    _ensure_ws_dirs()
    history_file = f"{_ws_history_dir}/{session_id}.json"
    try:
        with open(history_file) as f:
            history = _json.load(f)
        return {"messages": history}
    except Exception:
        return {"messages": []}

@app.post("/api/workspace/chat")
async def ws_chat(request: Request):
    data = await request.json()
    message = data.get("message", "")
    session_id = data.get("session_id", "default")
    project = data.get("project", "")
    model = data.get("model", "claude-sonnet-4")

    _ensure_ws_dirs()
    history_file = f"{_ws_history_dir}/{session_id}.json"
    try:
        with open(history_file) as f:
            history = _json.load(f)
    except Exception:
        history = []
    history.append({"role": "user", "content": message, "ts": __import__('datetime').datetime.now().isoformat()})

    import subprocess, psutil, platform
    msg_lower = message.lower().strip()
    response = ""
    terminal_output = ""

    # Built-in: status
    status_keys = ["trạng thái", "trang thai", "status", "server info", "thong tin server", "thông tin server"]
    project_keys = ["dự án", "du an", "projects", "danh sach", "danh sách", "liệt kê", "liet ke", "list project"]
    is_status = any(k in msg_lower for k in status_keys)
    is_projects = any(k in msg_lower for k in project_keys)

    if is_status:
        mem = psutil.virtual_memory()
        cpu = psutil.cpu_percent(interval=1)
        disk = psutil.disk_usage("/")
        uptime_s = __import__('time').time() - psutil.boot_time()
        days, remainder = divmod(int(uptime_s), 86400)
        hours, remainder = divmod(remainder, 3600)
        mins, _ = divmod(remainder, 60)
        response = f"**Trạng thái Server Mimi**\n\n**OS:** {platform.system()} {platform.release()}\n**CPU:** {cpu}% ({psutil.cpu_count()} cores)\n**RAM:** {mem.percent}% ({mem.used // (1024**3):.1f}GB / {mem.total // (1024**3):.1f}GB)\n**Ổ đĩa /:** {disk.percent}% ({disk.used // (1024**3):.1f}GB / {disk.total // (1024**3):.1f}GB)\n**Uptime:** {days}d {hours}h {mins}m"
    elif is_projects:
        states = runner.get_all_states()
        projects_data = states.get("projects", states)
        lines = ["**Danh sách dự án:**\n"]
        for name in projects_data:
            info = projects_data[name] if isinstance(projects_data[name], dict) else {}
            status = info.get("status", "stopped")
            icon = "🟢" if status == "running" else "⚪"
            path = info.get("path", "")
            lines.append(f"{icon} **{name}** - {status} `{path}`")
        response = "\n".join(lines)
    elif msg_lower.startswith(("ls ", "cat ", "git ", "df ", "free ", "pwd", "whoami", "uname", "docker ", "find ", "grep ")):
        try:
            cwd = f"/data/workspace/{project}" if project else "/data"
            proc = subprocess.run(message, shell=True, capture_output=True, text=True, timeout=30, cwd=cwd)
            terminal_output = proc.stdout + proc.stderr
            response = f"```\n{terminal_output.strip()}\n```"
        except Exception as e:
            response = f"Lỗi chạy lệnh: {str(e)}"
    else:
        import os, httpx
        system_prompt = "Bạn là trợ lý AI của SmartDev Hub - hệ thống quản lý dự án chạy trên server Ubuntu. Trả lời bằng tiếng Việt. Bạn có thể giúp viết code, gỡ lỗi, quản lý dự án, và điều khiển server."
        if project:
            system_prompt += f" Dự án hiện tại: {project} (đường dẫn: /data/workspace/{project})"

        chat_history = []
        for h in history[-10:]:
            role = "user" if h["role"] == "user" else "assistant"
            chat_history.append({"role": role, "content": h["content"]})

        # Load API keys from env or config
        woku_key = os.environ.get("WOKUSHOP_API_KEY", "")
        anthropic_key = os.environ.get("ANTHROPIC_API_KEY", "")
        if not woku_key or not anthropic_key:
            try:
                with open("/app/config/hub.yml") as f:
                    import yaml
                    cfg = yaml.safe_load(f)
                    if not woku_key:
                        woku_key = cfg.get("wokushop_api_key", "") or cfg.get("llm", {}).get("wokushop_key", "")
                    if not anthropic_key:
                        anthropic_key = cfg.get("anthropic_api_key", "") or cfg.get("llm", {}).get("anthropic_key", "")
            except Exception:
                pass

        provider = data.get("provider", "wokushop" if woku_key else "anthropic" if anthropic_key else "")

        if provider == "wokushop" and woku_key:
            try:
                model_id = model
                msgs = [{"role": "system", "content": system_prompt}] + chat_history
                async with httpx.AsyncClient(timeout=120) as client:
                    r = await client.post(
                        "https://llm.wokushop.com/v1/chat/completions",
                        headers={"Authorization": f"Bearer {woku_key}", "Content-Type": "application/json"},
                        json={"model": model_id, "messages": msgs, "max_tokens": 4096},
                    )
                    if r.status_code == 200:
                        result = r.json()
                        response = result.get("choices", [{}])[0].get("message", {}).get("content", "")
                    else:
                        response = f"Lỗi Wokushop API ({r.status_code}): {r.text[:300]}"
            except Exception as e:
                response = f"Lỗi kết nối Wokushop: {str(e)}"

        elif provider == "claude-max":
            try:
                prompt_text = system_prompt + "\n\nLịch sử:\n"
                for h in chat_history[-6:]:
                    prompt_text += f"{h['role']}: {h['content']}\n"
                prompt_text += f"user: {message}"
                cwd = f"/data/workspace/{project}" if project else "/home/mimi"
                proxy_host = os.environ.get("CLAUDE_PROXY_HOST", "172.17.0.1")
                async with httpx.AsyncClient(timeout=180) as client:
                    r = await client.post(
                        f"http://{proxy_host}:8421/claude",
                        json={"prompt": prompt_text, "cwd": cwd},
                    )
                    if r.status_code == 200:
                        result = r.json()
                        response = result.get("response", "")
                        if not response and result.get("error"):
                            response = f"Lỗi Claude Code: {result['error']}"
                    else:
                        response = f"Claude Proxy lỗi ({r.status_code})"
            except httpx.ConnectError:
                response = "Claude Proxy chưa chạy. Trên server chạy:\n```\npython3 /home/mimi/smartdev-hub/claude_proxy.py &\n```"
            except Exception as e:
                response = f"Lỗi Claude Max: {str(e)}"

        elif provider == "anthropic" and anthropic_key:
            try:
                model_id = "claude-sonnet-4-20250514"
                if "opus" in model.lower():
                    model_id = "claude-opus-4-20250514"
                elif "haiku" in model.lower():
                    model_id = "claude-haiku-4-20250414"
                async with httpx.AsyncClient(timeout=120) as client:
                    r = await client.post(
                        "https://api.anthropic.com/v1/messages",
                        headers={"x-api-key": anthropic_key, "anthropic-version": "2023-06-01", "content-type": "application/json"},
                        json={"model": model_id, "max_tokens": 4096, "system": system_prompt, "messages": chat_history},
                    )
                    if r.status_code == 200:
                        result = r.json()
                        response = result.get("content", [{}])[0].get("text", "")
                    else:
                        response = f"Lỗi Anthropic API ({r.status_code}): {r.text[:200]}"
            except Exception as e:
                response = f"Lỗi kết nối Anthropic: {str(e)}"
        else:
            response = "Chưa có API key. Thêm vào **config/hub.yml**:\n```\nwokushop_api_key: sk-xxx\n```\nhoặc:\n```\nanthropic_api_key: sk-ant-xxx\n```\n\nHiện hỗ trợ:\n- `trang thai server` - xem trạng thái\n- `danh sach du an` - liệt kê dự án\n- Lệnh shell: `ls`, `git status`, `df -h`"

    history.append({"role": "ai", "content": response, "ts": __import__('datetime').datetime.now().isoformat()})
    with open(history_file, "w") as f:
        _json.dump(history, f, ensure_ascii=False)

    return {"response": response, "terminal_output": terminal_output}
