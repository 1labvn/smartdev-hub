"""Notification service - sends alerts via Telegram, Discord, etc."""

import logging
from typing import Optional

import httpx

from .config_loader import HubConfig

logger = logging.getLogger("smartdev.notify")


class Notifier:
    def __init__(self, config: HubConfig):
        self.config = config

    async def send(self, message: str, level: str = "info") -> None:
        icon = {"info": "ℹ️", "success": "✅", "warning": "⚠️", "error": "❌"}.get(level, "📋")
        full_msg = f"{icon} SmartDev Hub\n{message}"

        await self._send_telegram(full_msg)
        await self._send_discord(full_msg)

    async def _send_telegram(self, message: str) -> None:
        cfg = self.config.notifications
        bot_token = cfg.get("telegram_bot_token", "")
        chat_id = cfg.get("telegram_chat_id", "")
        if not bot_token or not chat_id:
            return
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                await client.post(
                    f"https://api.telegram.org/bot{bot_token}/sendMessage",
                    json={"chat_id": chat_id, "text": message, "parse_mode": "HTML"},
                )
        except Exception as e:
            logger.warning(f"Telegram notification failed: {e}")

    async def _send_discord(self, message: str) -> None:
        url = self.config.notifications.get("discord_webhook_url", "")
        if not url:
            return
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                await client.post(url, json={"content": message})
        except Exception as e:
            logger.warning(f"Discord notification failed: {e}")
