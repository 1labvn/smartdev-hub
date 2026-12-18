"""Configuration loader for SmartDev Hub."""

import os
from pathlib import Path
from typing import Any

import yaml


CONFIG_DIR = Path(__file__).parent.parent / "config"


def load_yaml(filepath: Path) -> dict:
    with open(filepath, "r", encoding="utf-8") as f:
        return yaml.safe_load(f) or {}


def save_yaml(filepath: Path, data: dict) -> None:
    with open(filepath, "w", encoding="utf-8") as f:
        yaml.dump(data, f, default_flow_style=False, allow_unicode=True)


class HubConfig:
    def __init__(self, config_dir: str | None = None):
        self.config_dir = Path(config_dir) if config_dir else CONFIG_DIR
        self._hub: dict[str, Any] = {}
        self._projects: dict[str, Any] = {}
        self.reload()

    def reload(self):
        hub_path = self.config_dir / "hub.yml"
        projects_path = self.config_dir / "projects.yml"
        self._hub = load_yaml(hub_path) if hub_path.exists() else {}
        raw = load_yaml(projects_path) if projects_path.exists() else {}
        self._projects = raw.get("projects", {}) or {}

    @property
    def server(self) -> dict:
        return self._hub.get("server", {})

    @property
    def github(self) -> dict:
        return self._hub.get("github", {})

    @property
    def workspace(self) -> dict:
        return self._hub.get("workspace", {})

    @property
    def notifications(self) -> dict:
        return self._hub.get("notifications", {})

    @property
    def defaults(self) -> dict:
        return self._hub.get("defaults", {})

    @property
    def projects(self) -> dict:
        return self._projects

    def get_project(self, name: str) -> dict | None:
        return self._projects.get(name)

    def add_project(self, name: str, config: dict) -> None:
        self._projects[name] = config
        self._save_projects()

    def remove_project(self, name: str) -> None:
        self._projects.pop(name, None)
        self._save_projects()

    def _save_projects(self):
        save_yaml(
            self.config_dir / "projects.yml",
            {"projects": self._projects},
        )

    def get_base_dir(self) -> Path:
        d = Path(self.workspace.get("base_dir", "/data/workspace"))
        d.mkdir(parents=True, exist_ok=True)
        return d

    def get_logs_dir(self) -> Path:
        d = Path(self.workspace.get("logs_dir", "/app/logs"))
        d.mkdir(parents=True, exist_ok=True)
        return d

    def get_api_token(self) -> str:
        return self.server.get("api_token", "")

    def get_github_token(self) -> str:
        return os.environ.get("GITHUB_TOKEN", self.github.get("token", ""))
