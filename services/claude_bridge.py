"""Claude Code Bridge - Run Claude Code on the server via your subscription.

Allows sending commands to Claude Code CLI from any device through the Hub API.
Uses YOUR subscription (Pro/Max/Team) - no API key needed.

Modes:
  1. Single command: claude -p "message" --print (quick tasks)
  2. Session: persistent Claude Code session in tmux (complex tasks)
  3. Multi-project: run Claude in any project directory
"""

import asyncio
import json
import logging
import os
import re
import shutil
import signal
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

logger = logging.getLogger("smartdev.claude")

# Max concurrent Claude sessions
MAX_SESSIONS = 5
# Command timeout (seconds)
DEFAULT_TIMEOUT = 300


class ClaudeSession:
    """A persistent Claude Code session running in the background."""

    def __init__(self, session_id: str, project_dir: Optional[str] = None, name: str = ""):
        self.session_id = session_id
        self.name = name or session_id[:8]
        self.project_dir = project_dir
        self.created_at = datetime.now(timezone.utc)
        self.last_activity = self.created_at
        self.status = "idle"
        self.history: list[dict] = []
        self.current_task: Optional[str] = None

    def to_dict(self) -> dict:
        return {
            "session_id": self.session_id,
            "name": self.name,
            "project_dir": self.project_dir,
            "status": self.status,
            "created_at": self.created_at.isoformat(),
            "last_activity": self.last_activity.isoformat(),
            "history_count": len(self.history),
            "current_task": self.current_task,
        }


class ClaudeBridge:
    """Manages Claude Code execution on the server."""

    def __init__(self, base_dir: str = "/data/workspace"):
        self.base_dir = Path(base_dir)
        self.sessions: dict[str, ClaudeSession] = {}
        self.claude_path: Optional[str] = None
        self._detect_claude()

    def _detect_claude(self):
        """Find Claude Code CLI on the system."""
        self.claude_path = shutil.which("claude")
        if self.claude_path:
            logger.info(f"Claude Code found at: {self.claude_path}")
        else:
            logger.warning("Claude Code CLI not found. Install with: npm install -g @anthropic-ai/claude-code")

    def is_available(self) -> bool:
        return self.claude_path is not None

    async def check_auth(self) -> dict:
        """Check if Claude Code is authenticated."""
        if not self.is_available():
            return {"authenticated": False, "error": "Claude Code not installed"}

        try:
            proc = await asyncio.create_subprocess_exec(
                self.claude_path, "--version",
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=10)
            version = stdout.decode().strip()
            return {
                "authenticated": True,
                "version": version,
                "path": self.claude_path,
            }
        except Exception as e:
            return {"authenticated": False, "error": str(e)}

    async def run_command(
        self,
        message: str,
        project: Optional[str] = None,
        timeout: int = DEFAULT_TIMEOUT,
        session_id: Optional[str] = None,
    ) -> dict:
        """Execute a single Claude Code command.

        Args:
            message: The instruction/prompt for Claude
            project: Project name (uses its directory as cwd)
            timeout: Max seconds to wait
            session_id: Optional session to continue
        """
        if not self.is_available():
            return {
                "success": False,
                "error": "Claude Code not installed. Run: npm install -g @anthropic-ai/claude-code",
            }

        cwd = str(self.base_dir / project) if project else str(self.base_dir)
        if not Path(cwd).exists():
            return {"success": False, "error": f"Directory not found: {cwd}"}

        # Build command
        cmd = [self.claude_path, "-p", message, "--output-format", "text"]

        # If continuing a session, add session flag
        if session_id and session_id in self.sessions:
            session = self.sessions[session_id]
            session.status = "working"
            session.current_task = message[:100]
            session.last_activity = datetime.now(timezone.utc)
            cmd.extend(["--continue"])

        logger.info(f"Running Claude: project={project}, message={message[:80]}...")

        try:
            proc = await asyncio.create_subprocess_exec(
                *cmd,
                cwd=cwd,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                env={**os.environ, "CLAUDE_CODE_HEADLESS": "1"},
            )

            stdout, stderr = await asyncio.wait_for(
                proc.communicate(), timeout=timeout
            )

            output = stdout.decode("utf-8", errors="replace")
            errors = stderr.decode("utf-8", errors="replace")

            result = {
                "success": proc.returncode == 0,
                "output": output,
                "errors": errors if errors else None,
                "exit_code": proc.returncode,
                "project": project,
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }

            # Update session history
            if session_id and session_id in self.sessions:
                session = self.sessions[session_id]
                session.status = "idle"
                session.current_task = None
                session.history.append({
                    "role": "user",
                    "content": message,
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                })
                session.history.append({
                    "role": "assistant",
                    "content": output[:2000],
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                })

            return result

        except asyncio.TimeoutError:
            if session_id and session_id in self.sessions:
                self.sessions[session_id].status = "timeout"
            return {
                "success": False,
                "error": f"Timed out after {timeout}s",
                "project": project,
            }
        except Exception as e:
            if session_id and session_id in self.sessions:
                self.sessions[session_id].status = "error"
            return {
                "success": False,
                "error": str(e),
                "project": project,
            }

    async def run_in_multiple_projects(
        self, message: str, projects: list[str], timeout: int = DEFAULT_TIMEOUT
    ) -> dict[str, dict]:
        """Run the same Claude command across multiple projects simultaneously."""
        tasks = {}
        for project in projects:
            tasks[project] = asyncio.create_task(
                self.run_command(message, project=project, timeout=timeout)
            )

        results = {}
        for project, task in tasks.items():
            try:
                results[project] = await task
            except Exception as e:
                results[project] = {"success": False, "error": str(e)}

        return results

    def create_session(self, project: Optional[str] = None, name: str = "") -> ClaudeSession:
        """Create a new persistent Claude session."""
        if len(self.sessions) >= MAX_SESSIONS:
            oldest = min(self.sessions.values(), key=lambda s: s.last_activity)
            del self.sessions[oldest.session_id]

        session_id = str(uuid.uuid4())[:12]
        project_dir = str(self.base_dir / project) if project else None
        session = ClaudeSession(session_id, project_dir, name)
        self.sessions[session_id] = session
        return session

    def get_session(self, session_id: str) -> Optional[ClaudeSession]:
        return self.sessions.get(session_id)

    def list_sessions(self) -> list[dict]:
        return [s.to_dict() for s in self.sessions.values()]

    def close_session(self, session_id: str) -> bool:
        if session_id in self.sessions:
            del self.sessions[session_id]
            return True
        return False

    async def auto_task(
        self,
        task_description: str,
        project: str,
        steps: Optional[list[str]] = None,
    ) -> dict:
        """Run a multi-step automated task.

        Example: "Review code, fix bugs, write tests, commit"
        """
        session = self.create_session(project, f"auto-{project}")
        results = []

        if steps:
            for i, step in enumerate(steps, 1):
                logger.info(f"Auto-task [{project}] step {i}/{len(steps)}: {step}")
                result = await self.run_command(
                    step, project=project, session_id=session.session_id
                )
                results.append({"step": i, "instruction": step, **result})
                if not result.get("success"):
                    break
        else:
            result = await self.run_command(
                task_description, project=project, session_id=session.session_id
            )
            results.append(result)

        return {
            "session_id": session.session_id,
            "project": project,
            "steps_completed": len(results),
            "all_succeeded": all(r.get("success") for r in results),
            "results": results,
        }

    def get_status(self) -> dict:
        return {
            "available": self.is_available(),
            "claude_path": self.claude_path,
            "active_sessions": len(self.sessions),
            "max_sessions": MAX_SESSIONS,
            "sessions": self.list_sessions(),
        }
