"""GitHub sync daemon - keeps all projects in sync with their repos."""

import asyncio
import logging
from datetime import datetime, timezone
from pathlib import Path

import httpx
from git import Repo, GitCommandError

from .config_loader import HubConfig
from .models import SyncStatus

logger = logging.getLogger("smartdev.sync")


class GitHubSync:
    def __init__(self, config: HubConfig):
        self.config = config
        self.sync_status: dict[str, dict] = {}

    async def clone_or_pull(self, name: str) -> tuple[bool, str]:
        proj = self.config.get_project(name)
        if not proj:
            return False, f"Project '{name}' not found"

        repo_url = proj.get("repo", "")
        branch = proj.get("branch", self.config.defaults.get("branch", "main"))
        project_dir = self.config.get_base_dir() / name

        token = self.config.get_github_token()
        if token and not repo_url.startswith("http"):
            clone_url = f"https://{token}@github.com/{repo_url}.git"
        elif not repo_url.startswith("http"):
            clone_url = f"https://github.com/{repo_url}.git"
        else:
            clone_url = repo_url

        self.sync_status[name] = {"status": SyncStatus.SYNCING, "last_error": None}

        try:
            if not project_dir.exists():
                logger.info(f"Cloning {repo_url} into {project_dir}")
                repo = Repo.clone_from(clone_url, str(project_dir), branch=branch)
                commit = repo.head.commit
                self.sync_status[name] = {
                    "status": SyncStatus.UP_TO_DATE,
                    "last_sync": datetime.now(timezone.utc),
                    "last_commit": str(commit.hexsha)[:8],
                    "last_commit_msg": commit.message.strip()[:100],
                    "last_error": None,
                }
                return True, f"Cloned {repo_url} ({branch})"
            else:
                repo = Repo(str(project_dir))
                origin = repo.remotes.origin

                old_url = origin.url
                if token and "github.com" in old_url:
                    parts = old_url.split("github.com/")
                    if len(parts) == 2:
                        new_url = f"https://{token}@github.com/{parts[1]}"
                        if old_url != new_url:
                            origin.set_url(new_url)

                old_head = repo.head.commit.hexsha
                origin.fetch()
                remote_branch = f"origin/{branch}"

                if remote_branch in [str(r) for r in repo.refs]:
                    repo.git.checkout(branch)
                    repo.git.reset("--hard", remote_branch)

                new_head = repo.head.commit.hexsha
                commit = repo.head.commit

                self.sync_status[name] = {
                    "status": SyncStatus.UP_TO_DATE,
                    "last_sync": datetime.now(timezone.utc),
                    "last_commit": str(commit.hexsha)[:8],
                    "last_commit_msg": commit.message.strip()[:100],
                    "last_error": None,
                }

                if old_head != new_head:
                    return True, f"Updated {repo_url}: {old_head[:8]} -> {new_head[:8]}"
                return True, f"Already up to date ({new_head[:8]})"

        except GitCommandError as e:
            err = str(e)[:200]
            self.sync_status[name] = {
                "status": SyncStatus.ERROR,
                "last_error": err,
            }
            logger.error(f"Git error syncing '{name}': {err}")
            return False, err
        except Exception as e:
            err = str(e)[:200]
            self.sync_status[name] = {
                "status": SyncStatus.ERROR,
                "last_error": err,
            }
            logger.error(f"Error syncing '{name}': {err}")
            return False, err

    async def sync_all(self) -> dict[str, str]:
        results = {}
        for name, proj in self.config.projects.items():
            if proj.get("auto_sync", True):
                ok, msg = await self.clone_or_pull(name)
                results[name] = msg
        return results

    async def run_periodic_sync(self, runner=None):
        interval = self.config.github.get("sync_interval", 300)
        logger.info(f"Starting periodic sync every {interval}s")
        while True:
            try:
                results = await self.sync_all()
                for name, msg in results.items():
                    if "Updated" in msg and runner:
                        proj = self.config.get_project(name)
                        if proj and proj.get("auto_deploy", False):
                            logger.info(f"Auto-deploying '{name}' after sync")
                            await runner.deploy_project(name)
            except Exception as e:
                logger.error(f"Periodic sync error: {e}")
            await asyncio.sleep(interval)

    async def handle_webhook(self, payload: dict) -> tuple[bool, str]:
        repo_full = payload.get("repository", {}).get("full_name", "")
        ref = payload.get("ref", "")
        branch = ref.replace("refs/heads/", "") if ref.startswith("refs/heads/") else ""

        for name, proj in self.config.projects.items():
            if proj.get("repo") == repo_full:
                proj_branch = proj.get("branch", "main")
                if branch == proj_branch:
                    ok, msg = await self.clone_or_pull(name)
                    return ok, f"Webhook sync for '{name}': {msg}"

        return False, f"No matching project for {repo_full}:{branch}"

    def get_sync_status(self) -> dict:
        return {name: status for name, status in self.sync_status.items()}
