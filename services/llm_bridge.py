"""LLM Bridge - Use external AI APIs when Claude tokens run out.

Supports: Anthropic Claude, OpenAI GPT, Google Gemini, local Ollama.
Provides a unified interface for the hub to execute AI-powered tasks
independently of this chat window.
"""

import asyncio
import json
import logging
from typing import AsyncIterator, Optional

import httpx

logger = logging.getLogger("smartdev.llm")

SYSTEM_PROMPT = """You are SmartDev Hub AI Assistant. You help manage software projects running on an Ubuntu server.
You can execute commands, manage deployments, review code, and help with development tasks.
Always respond with structured JSON when the user requests an action.
For actions, respond with: {"action": "<action_name>", "project": "<project>", "params": {}}
For information, respond normally."""


class LLMProvider:
    """Base class for LLM providers."""

    async def chat(
        self, messages: list[dict], stream: bool = False
    ) -> str | AsyncIterator[str]:
        raise NotImplementedError

    async def health_check(self) -> bool:
        raise NotImplementedError


class AnthropicProvider(LLMProvider):
    def __init__(self, api_key: str, model: str = "claude-sonnet-4-20250514"):
        self.api_key = api_key
        self.model = model
        self.base_url = "https://api.anthropic.com/v1"

    async def chat(self, messages: list[dict], stream: bool = False) -> str:
        async with httpx.AsyncClient(timeout=120) as client:
            system_msg = ""
            chat_msgs = []
            for m in messages:
                if m["role"] == "system":
                    system_msg = m["content"]
                else:
                    chat_msgs.append(m)

            resp = await client.post(
                f"{self.base_url}/messages",
                headers={
                    "x-api-key": self.api_key,
                    "anthropic-version": "2023-06-01",
                    "content-type": "application/json",
                },
                json={
                    "model": self.model,
                    "max_tokens": 4096,
                    "system": system_msg or SYSTEM_PROMPT,
                    "messages": chat_msgs,
                },
            )
            resp.raise_for_status()
            data = resp.json()
            return data["content"][0]["text"]

    async def health_check(self) -> bool:
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                resp = await client.get(
                    f"{self.base_url}/messages",
                    headers={"x-api-key": self.api_key, "anthropic-version": "2023-06-01"},
                )
                return resp.status_code in (200, 401, 405)
        except Exception:
            return False


class OpenAIProvider(LLMProvider):
    def __init__(self, api_key: str, model: str = "gpt-4o", base_url: str = "https://api.openai.com/v1"):
        self.api_key = api_key
        self.model = model
        self.base_url = base_url

    async def chat(self, messages: list[dict], stream: bool = False) -> str:
        if not any(m["role"] == "system" for m in messages):
            messages = [{"role": "system", "content": SYSTEM_PROMPT}] + messages

        async with httpx.AsyncClient(timeout=120) as client:
            resp = await client.post(
                f"{self.base_url}/chat/completions",
                headers={
                    "Authorization": f"Bearer {self.api_key}",
                    "Content-Type": "application/json",
                },
                json={"model": self.model, "messages": messages, "max_tokens": 4096},
            )
            resp.raise_for_status()
            data = resp.json()
            return data["choices"][0]["message"]["content"]

    async def health_check(self) -> bool:
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                resp = await client.get(
                    f"{self.base_url}/models",
                    headers={"Authorization": f"Bearer {self.api_key}"},
                )
                return resp.status_code == 200
        except Exception:
            return False


class OllamaProvider(LLMProvider):
    def __init__(self, model: str = "llama3.1", base_url: str = "http://localhost:11434"):
        self.model = model
        self.base_url = base_url

    async def chat(self, messages: list[dict], stream: bool = False) -> str:
        if not any(m["role"] == "system" for m in messages):
            messages = [{"role": "system", "content": SYSTEM_PROMPT}] + messages

        async with httpx.AsyncClient(timeout=300) as client:
            resp = await client.post(
                f"{self.base_url}/api/chat",
                json={"model": self.model, "messages": messages, "stream": False},
            )
            resp.raise_for_status()
            data = resp.json()
            return data["message"]["content"]

    async def health_check(self) -> bool:
        try:
            async with httpx.AsyncClient(timeout=5) as client:
                resp = await client.get(f"{self.base_url}/api/tags")
                return resp.status_code == 200
        except Exception:
            return False


class LLMBridge:
    """Manages multiple LLM providers with automatic failover."""

    def __init__(self):
        self.providers: dict[str, LLMProvider] = {}
        self.active_provider: Optional[str] = None
        self.conversation_history: list[dict] = []

    def add_provider(self, name: str, provider_type: str, **kwargs) -> str:
        if provider_type == "anthropic":
            self.providers[name] = AnthropicProvider(**kwargs)
        elif provider_type == "openai":
            self.providers[name] = OpenAIProvider(**kwargs)
        elif provider_type == "ollama":
            self.providers[name] = OllamaProvider(**kwargs)
        else:
            return f"Unknown provider type: {provider_type}"

        if not self.active_provider:
            self.active_provider = name
        return f"Added provider '{name}' ({provider_type})"

    def remove_provider(self, name: str) -> str:
        if name in self.providers:
            del self.providers[name]
            if self.active_provider == name:
                self.active_provider = next(iter(self.providers), None)
            return f"Removed provider '{name}'"
        return f"Provider '{name}' not found"

    def set_active(self, name: str) -> str:
        if name in self.providers:
            self.active_provider = name
            return f"Active provider set to '{name}'"
        return f"Provider '{name}' not found"

    async def chat(self, message: str) -> str:
        if not self.providers:
            return "No LLM providers configured. Add one via /api/llm/providers"

        self.conversation_history.append({"role": "user", "content": message})

        providers_to_try = []
        if self.active_provider:
            providers_to_try.append(self.active_provider)
        providers_to_try.extend(
            n for n in self.providers if n != self.active_provider
        )

        last_error = ""
        for name in providers_to_try:
            try:
                provider = self.providers[name]
                response = await provider.chat(self.conversation_history)
                self.conversation_history.append(
                    {"role": "assistant", "content": response}
                )
                if self.active_provider != name:
                    logger.info(f"Failover: switched to provider '{name}'")
                    self.active_provider = name
                return response
            except Exception as e:
                last_error = f"{name}: {e}"
                logger.warning(f"Provider '{name}' failed: {e}")

        return f"All providers failed. Last error: {last_error}"

    async def health(self) -> dict:
        result = {}
        for name, provider in self.providers.items():
            ok = await provider.health_check()
            result[name] = {
                "healthy": ok,
                "active": name == self.active_provider,
                "type": type(provider).__name__,
            }
        return result

    def clear_history(self):
        self.conversation_history.clear()

    def get_status(self) -> dict:
        return {
            "active_provider": self.active_provider,
            "providers": list(self.providers.keys()),
            "history_length": len(self.conversation_history),
        }
