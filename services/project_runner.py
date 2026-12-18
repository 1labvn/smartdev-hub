"""Project runner - manages running multiple projects simultaneously."""

import asyncio
import logging
import os
import signal
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

import psutil

from .config_loader import HubConfig
from .models import ProjectState, ProjectStatus, SyncStatus

logger = logging.getLogger("smartdev.runner")


class ProjectRunner:
    def __init__(self, config: HubConfig):
        self.config = config
        self.states: dict[str, ProjectState] = {}
        self.processes: dict[str, subprocess.Popen] = {}
        self.log_tasks: dict[str, asyncio.Task] = {}
        self._init_states()

    def _init_states(self):
        for name, proj in self.config.projects.items():
            self.states[name] = ProjectState(
                name=name,
                repo=proj.get("repo", ""),
                branch=proj.get("branch", self.config.defaults.get("branch", "main")),
                port=proj.get("port"),
            )

    def reload_projects(self):
        self.config.reload()
        for name, proj in self.config.projects.items():
            if name not in self.states:
                self.states[name] = ProjectState(
                    name=name,
                    repo=proj.get("repo", ""),
                    branch=proj.get("branch", "main"),
                    port=proj.get("port"),
                )
        removed = [n for n in self.states if n not in self.config.projects]
        for name in removed:
            if name in self.processes:
                self.stop_project(name)
            del self.states[name]

    def get_project_dir(self, name: str) -> Path:
        return self.config.get_base_dir() / name

    def get_log_path(self, name: str) -> Path:
        return self.config.get_logs_dir() / f"{name}.log"

    async def start_project(self, name: str) -> tuple[bool, str]:
        if name not in self.config.projects:
            return False, f"Project '{name}' not found in config"

        proj = self.config.projects[name]
        run_cmd = proj.get("run_cmd")
        if not run_cmd:
            return False, f"No run_cmd defined for '{name}'"

        project_dir = self.get_project_dir(name)
        if not project_dir.exists():
            return False, f"Project directory not found: {project_dir}. Run sync first."

        if name in self.processes and self.processes[name].poll() is None:
            return False, f"Project '{name}' is already running (PID: {self.processes[name].pid})"

        env = {**os.environ, **proj.get("env", {})}
        log_path = self.get_log_path(name)

        try:
            log_file = open(log_path, "a", encoding="utf-8")
            log_file.write(f"\n{'='*60}\n")
            log_file.write(f"[SmartDev Hub] Starting at {datetime.now(timezone.utc).isoformat()}\n")
            log_file.write(f"[SmartDev Hub] Command: {run_cmd}\n")
            log_file.write(f"{'='*60}\n\n")

            process = subprocess.Popen(
                run_cmd,
                shell=True,
                cwd=str(project_dir),
                env=env,
                stdout=log_file,
                stderr=subprocess.STDOUT,
                preexec_fn=os.setsid if sys.platform != "win32" else None,
            )

            self.processes[name] = process
            state = self.states[name]
            state.status = ProjectStatus.RUNNING
            state.pid = process.pid
            state.uptime_start = datetime.now(timezone.utc)
            state.error_msg = None

            self.log_tasks[name] = asyncio.create_task(
                self._monitor_process(name, process, log_file)
            )

            logger.info(f"Started '{name}' (PID: {process.pid})")
            return True, f"Started '{name}' (PID: {process.pid})"

        except Exception as e:
            self.states[name].status = ProjectStatus.ERROR
            self.states[name].error_msg = str(e)
            logger.error(f"Failed to start '{name}': {e}")
            return False, str(e)

    async def _monitor_process(
        self, name: str, process: subprocess.Popen, log_file
    ):
        try:
            while process.poll() is None:
                await asyncio.sleep(2)
            exit_code = process.returncode
            if name in self.states:
                if exit_code == 0:
                    self.states[name].status = ProjectStatus.STOPPED
                else:
                    self.states[name].status = ProjectStatus.ERROR
                    self.states[name].error_msg = f"Exited with code {exit_code}"
                self.states[name].pid = None
                self.states[name].uptime_start = None
        except asyncio.CancelledError:
            pass
        finally:
            log_file.close()

    def stop_project(self, name: str) -> tuple[bool, str]:
        if name not in self.processes:
            return False, f"Project '{name}' is not running"

        process = self.processes[name]
        if process.poll() is not None:
            del self.processes[name]
            self.states[name].status = ProjectStatus.STOPPED
            self.states[name].pid = None
            return True, f"Project '{name}' was already stopped"

        try:
            if sys.platform != "win32":
                os.killpg(os.getpgid(process.pid), signal.SIGTERM)
            else:
                process.terminate()

            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                if sys.platform != "win32":
                    os.killpg(os.getpgid(process.pid), signal.SIGKILL)
                else:
                    process.kill()

            if name in self.log_tasks:
                self.log_tasks[name].cancel()
                del self.log_tasks[name]

            del self.processes[name]
            self.states[name].status = ProjectStatus.STOPPED
            self.states[name].pid = None
            self.states[name].uptime_start = None

            logger.info(f"Stopped '{name}'")
            return True, f"Stopped '{name}'"

        except Exception as e:
            logger.error(f"Error stopping '{name}': {e}")
            return False, str(e)

    async def restart_project(self, name: str) -> tuple[bool, str]:
        self.stop_project(name)
        await asyncio.sleep(1)
        return await self.start_project(name)

    async def build_project(self, name: str) -> tuple[bool, str]:
        if name not in self.config.projects:
            return False, f"Project '{name}' not found"

        proj = self.config.projects[name]
        build_cmd = proj.get("build_cmd")
        if not build_cmd:
            return True, "No build command defined, skipping"

        project_dir = self.get_project_dir(name)
        self.states[name].status = ProjectStatus.BUILDING

        try:
            env = {**os.environ, **proj.get("env", {})}
            result = await asyncio.create_subprocess_shell(
                build_cmd,
                cwd=str(project_dir),
                env=env,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.STDOUT,
            )
            stdout, _ = await result.communicate()
            output = stdout.decode("utf-8", errors="replace")

            log_path = self.get_log_path(name)
            with open(log_path, "a", encoding="utf-8") as f:
                f.write(f"\n[BUILD] {datetime.now(timezone.utc).isoformat()}\n")
                f.write(output)

            if result.returncode == 0:
                return True, "Build succeeded"
            else:
                self.states[name].status = ProjectStatus.ERROR
                self.states[name].error_msg = f"Build failed (exit {result.returncode})"
                return False, f"Build failed:\n{output[-500:]}"

        except Exception as e:
            self.states[name].status = ProjectStatus.ERROR
            self.states[name].error_msg = str(e)
            return False, str(e)

    async def deploy_project(self, name: str) -> tuple[bool, str]:
        if name not in self.config.projects:
            return False, f"Project '{name}' not found"

        proj = self.config.projects[name]
        self.states[name].status = ProjectStatus.DEPLOYING
        steps = []

        ok, msg = await self.build_project(name)
        steps.append(f"Build: {msg}")
        if not ok:
            return False, "\n".join(steps)

        deploy_cmd = proj.get("deploy_cmd")
        if deploy_cmd:
            project_dir = self.get_project_dir(name)
            env = {**os.environ, **proj.get("env", {})}
            try:
                result = await asyncio.create_subprocess_shell(
                    deploy_cmd,
                    cwd=str(project_dir),
                    env=env,
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.STDOUT,
                )
                stdout, _ = await result.communicate()
                output = stdout.decode("utf-8", errors="replace")
                if result.returncode == 0:
                    steps.append(f"Deploy: succeeded")
                else:
                    self.states[name].status = ProjectStatus.ERROR
                    steps.append(f"Deploy: failed\n{output[-300:]}")
                    return False, "\n".join(steps)
            except Exception as e:
                steps.append(f"Deploy: error - {e}")
                return False, "\n".join(steps)
        else:
            ok, msg = await self.restart_project(name)
            steps.append(f"Restart: {msg}")
            if not ok:
                return False, "\n".join(steps)

        self.states[name].last_deploy = datetime.now(timezone.utc)
        self.states[name].status = ProjectStatus.RUNNING
        return True, "\n".join(steps)

    def get_all_states(self) -> dict[str, dict]:
        result = {}
        for name, state in self.states.items():
            d = state.model_dump()
            if name in self.processes and self.processes[name].poll() is None:
                try:
                    proc = psutil.Process(self.processes[name].pid)
                    d["cpu_percent"] = proc.cpu_percent(interval=0)
                    d["memory_mb"] = round(proc.memory_info().rss / 1024 / 1024, 1)
                except (psutil.NoSuchProcess, psutil.AccessDenied):
                    pass
            result[name] = d
        return result

    def get_logs(self, name: str, lines: int = 100) -> list[str]:
        log_path = self.get_log_path(name)
        if not log_path.exists():
            return []
        try:
            with open(log_path, "r", encoding="utf-8", errors="replace") as f:
                all_lines = f.readlines()
                return all_lines[-lines:]
        except Exception:
            return []

    async def stop_all(self):
        for name in list(self.processes.keys()):
            self.stop_project(name)
        for task in self.log_tasks.values():
            task.cancel()
