"""Data models for SmartDev Hub."""

from datetime import datetime
from enum import Enum
from typing import Optional
from pydantic import BaseModel


class ProjectStatus(str, Enum):
    STOPPED = "stopped"
    RUNNING = "running"
    BUILDING = "building"
    DEPLOYING = "deploying"
    ERROR = "error"
    SYNCING = "syncing"


class SyncStatus(str, Enum):
    IDLE = "idle"
    SYNCING = "syncing"
    ERROR = "error"
    UP_TO_DATE = "up_to_date"


class ProjectState(BaseModel):
    name: str
    repo: str
    branch: str = "main"
    status: ProjectStatus = ProjectStatus.STOPPED
    sync_status: SyncStatus = SyncStatus.IDLE
    pid: Optional[int] = None
    port: Optional[int] = None
    last_sync: Optional[datetime] = None
    last_deploy: Optional[datetime] = None
    last_commit: Optional[str] = None
    last_commit_msg: Optional[str] = None
    uptime_start: Optional[datetime] = None
    error_msg: Optional[str] = None
    log_tail: list[str] = []


class CommandRequest(BaseModel):
    project: Optional[str] = None
    command: str
    args: Optional[dict] = None


class CommandResponse(BaseModel):
    success: bool
    message: str
    data: Optional[dict] = None


class DeployRequest(BaseModel):
    project: str
    branch: Optional[str] = None
    force: bool = False


class ProjectConfig(BaseModel):
    repo: str
    branch: str = "main"
    auto_sync: bool = True
    auto_deploy: bool = False
    run_cmd: Optional[str] = None
    build_cmd: Optional[str] = None
    deploy_cmd: Optional[str] = None
    port: Optional[int] = None
    env: dict[str, str] = {}
    docker: bool = False
    health_url: Optional[str] = None
