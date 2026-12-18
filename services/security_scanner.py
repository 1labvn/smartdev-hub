"""SmartDev Hub - Security Scanner & Intrusion Detection.

Automated security monitoring:
- Daily vulnerability scans (dependencies, ports, permissions)
- Real-time intrusion detection (brute-force, suspicious connections)
- AI-powered threat analysis and auto-response
- Push notifications on security events
"""

import asyncio
import json
import logging
import os
import re
import subprocess
import time
from collections import defaultdict
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Optional

logger = logging.getLogger("smartdev.security")


class ThreatLevel:
    CRITICAL = "critical"
    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"
    INFO = "info"


class SecurityEvent:
    def __init__(self, event_type: str, threat_level: str, source: str,
                 description: str, details: dict = None, action_taken: str = ""):
        self.id = f"evt_{int(time.time()*1000)}"
        self.timestamp = datetime.now(timezone.utc).isoformat()
        self.event_type = event_type
        self.threat_level = threat_level
        self.source = source
        self.description = description
        self.details = details or {}
        self.action_taken = action_taken
        self.resolved = False

    def to_dict(self):
        return {
            "id": self.id,
            "timestamp": self.timestamp,
            "event_type": self.event_type,
            "threat_level": self.threat_level,
            "source": self.source,
            "description": self.description,
            "details": self.details,
            "action_taken": self.action_taken,
            "resolved": self.resolved,
        }


class SecurityScanner:
    """Handles scheduled security scans and real-time monitoring."""

    def __init__(self, config=None, notifier=None, llm=None):
        self.config = config
        self.notifier = notifier
        self.llm = llm
        self.events: list[SecurityEvent] = []
        self.blocked_ips: dict[str, dict] = {}
        self.failed_logins: dict[str, list[float]] = defaultdict(list)
        self.scan_results: dict = {}
        self.last_scan_time: Optional[str] = None
        self.is_monitoring = False
        self._monitor_task: Optional[asyncio.Task] = None
        self._scan_task: Optional[asyncio.Task] = None

        # Thresholds
        self.max_failed_logins = 5
        self.login_window_seconds = 300  # 5 minutes
        self.block_duration_seconds = 3600  # 1 hour
        self.scan_interval_hours = 24

        self.log_dir = os.environ.get("SMARTDEV_LOG_DIR", "/app/logs")
        os.makedirs(self.log_dir, exist_ok=True)

    async def start(self):
        self.is_monitoring = True
        self._monitor_task = asyncio.create_task(self._monitor_loop())
        self._scan_task = asyncio.create_task(self._scheduled_scan_loop())
        logger.info("Security monitoring started")

    async def stop(self):
        self.is_monitoring = False
        if self._monitor_task:
            self._monitor_task.cancel()
        if self._scan_task:
            self._scan_task.cancel()
        logger.info("Security monitoring stopped")

    # --- Scheduled Scans ---

    async def _scheduled_scan_loop(self):
        await asyncio.sleep(10)  # wait for startup
        while self.is_monitoring:
            try:
                await self.run_full_scan()
            except Exception as e:
                logger.error(f"Scheduled scan error: {e}")
            await asyncio.sleep(self.scan_interval_hours * 3600)

    async def run_full_scan(self) -> dict:
        logger.info("Starting full security scan...")
        self.last_scan_time = datetime.now(timezone.utc).isoformat()
        results = {
            "timestamp": self.last_scan_time,
            "scans": {},
            "summary": {"critical": 0, "high": 0, "medium": 0, "low": 0, "info": 0},
        }

        scans = [
            ("open_ports", self._scan_open_ports),
            ("active_connections", self._scan_connections),
            ("running_processes", self._scan_processes),
            ("file_permissions", self._scan_file_permissions),
            ("disk_usage", self._scan_disk_usage),
            ("system_updates", self._scan_system_updates),
            ("auth_logs", self._scan_auth_logs),
            ("docker_security", self._scan_docker),
        ]

        for name, scan_func in scans:
            try:
                scan_result = await scan_func()
                results["scans"][name] = scan_result
                for finding in scan_result.get("findings", []):
                    level = finding.get("level", "info")
                    results["summary"][level] = results["summary"].get(level, 0) + 1
            except Exception as e:
                results["scans"][name] = {"status": "error", "error": str(e)}
                logger.error(f"Scan {name} failed: {e}")

        self.scan_results = results

        # AI analysis if available
        if self.llm:
            try:
                ai_analysis = await self._ai_analyze_scan(results)
                results["ai_analysis"] = ai_analysis
            except Exception as e:
                results["ai_analysis"] = f"AI analysis unavailable: {e}"

        # Notify on critical/high findings
        total_critical = results["summary"]["critical"] + results["summary"]["high"]
        if total_critical > 0:
            await self._notify(
                f"Security Scan: {total_critical} critical/high issues found!",
                "error"
            )
            self._add_event("scan_alert", ThreatLevel.HIGH, "scanner",
                          f"Full scan found {total_critical} critical/high issues",
                          results["summary"])
        else:
            await self._notify("Security Scan completed: No critical issues", "success")
            self._add_event("scan_complete", ThreatLevel.INFO, "scanner",
                          "Full scan completed with no critical issues",
                          results["summary"])

        # Save report
        self._save_scan_report(results)

        logger.info(f"Security scan complete: {results['summary']}")
        return results

    async def _scan_open_ports(self) -> dict:
        findings = []
        try:
            result = await self._run_cmd("ss -tlnp 2>/dev/null || netstat -tlnp 2>/dev/null")
            lines = result.strip().split("\n")[1:]  # skip header
            known_ports = {22, 80, 443, 8420}
            open_ports = []

            for line in lines:
                parts = line.split()
                if len(parts) >= 4:
                    addr = parts[3] if "ss" in result[:20] else parts[3]
                    port_match = re.search(r':(\d+)$', addr)
                    if port_match:
                        port = int(port_match.group(1))
                        open_ports.append({"port": port, "address": addr, "raw": line.strip()})
                        if port not in known_ports and port > 1024:
                            findings.append({
                                "level": "medium",
                                "message": f"Unexpected open port: {port} ({addr})",
                                "port": port,
                            })

            return {"status": "ok", "open_ports": open_ports, "findings": findings}
        except Exception as e:
            return {"status": "error", "error": str(e), "findings": findings}

    async def _scan_connections(self) -> dict:
        findings = []
        try:
            result = await self._run_cmd("ss -tnp 2>/dev/null | grep ESTAB || true")
            connections = []
            foreign_ips = defaultdict(int)

            for line in result.strip().split("\n"):
                if not line.strip():
                    continue
                parts = line.split()
                if len(parts) >= 5:
                    peer = parts[4]
                    ip_match = re.match(r'([\d.]+):', peer)
                    if ip_match:
                        ip = ip_match.group(1)
                        if not ip.startswith(("127.", "10.", "192.168.", "172.")):
                            foreign_ips[ip] += 1
                    connections.append({"peer": peer, "raw": line.strip()})

            for ip, count in foreign_ips.items():
                if count > 20:
                    findings.append({
                        "level": "high",
                        "message": f"Suspicious: {count} connections from external IP {ip}",
                        "ip": ip, "count": count,
                    })

            return {"status": "ok", "total": len(connections), "foreign_ips": dict(foreign_ips), "findings": findings}
        except Exception as e:
            return {"status": "error", "error": str(e), "findings": findings}

    async def _scan_processes(self) -> dict:
        findings = []
        try:
            result = await self._run_cmd("ps aux --sort=-%cpu 2>/dev/null | head -20")
            suspicious_procs = []
            lines = result.strip().split("\n")[1:]

            suspicious_names = ["nc ", "ncat", "netcat", "nmap", "masscan", "hydra",
                              "john", "hashcat", "sqlmap", "msfconsole", "cryptominer",
                              "xmrig", "minerd", "cgminer"]

            for line in lines:
                for s in suspicious_names:
                    if s.lower() in line.lower():
                        findings.append({
                            "level": "critical",
                            "message": f"Suspicious process detected: {s.strip()}",
                            "process": line.strip()[:100],
                        })
                        suspicious_procs.append(line.strip()[:100])

                parts = line.split()
                if len(parts) >= 3:
                    try:
                        cpu = float(parts[2])
                        if cpu > 90:
                            findings.append({
                                "level": "medium",
                                "message": f"High CPU process: {parts[10] if len(parts) > 10 else 'unknown'} ({cpu}%)",
                            })
                    except (ValueError, IndexError):
                        pass

            return {"status": "ok", "suspicious": suspicious_procs, "findings": findings}
        except Exception as e:
            return {"status": "error", "error": str(e), "findings": findings}

    async def _scan_file_permissions(self) -> dict:
        findings = []
        try:
            # World-writable files in critical dirs
            result = await self._run_cmd(
                "find /app /data -perm -002 -type f 2>/dev/null | head -20 || true"
            )
            if result.strip():
                for f in result.strip().split("\n"):
                    if f.strip():
                        findings.append({
                            "level": "medium",
                            "message": f"World-writable file: {f.strip()}",
                        })

            # SUID files
            result2 = await self._run_cmd(
                "find /usr/local -perm -4000 -type f 2>/dev/null | head -10 || true"
            )
            suid_files = [f.strip() for f in result2.strip().split("\n") if f.strip()]
            if suid_files:
                findings.append({
                    "level": "low",
                    "message": f"SUID files found: {len(suid_files)}",
                    "files": suid_files,
                })

            return {"status": "ok", "findings": findings}
        except Exception as e:
            return {"status": "error", "error": str(e), "findings": findings}

    async def _scan_disk_usage(self) -> dict:
        findings = []
        try:
            result = await self._run_cmd("df -h / /data 2>/dev/null || df -h / 2>/dev/null")
            lines = result.strip().split("\n")[1:]
            for line in lines:
                parts = line.split()
                if len(parts) >= 5:
                    usage_str = parts[4].replace("%", "")
                    try:
                        usage = int(usage_str)
                        if usage > 90:
                            findings.append({"level": "high", "message": f"Disk almost full: {parts[5]} at {usage}%"})
                        elif usage > 80:
                            findings.append({"level": "medium", "message": f"Disk usage high: {parts[5]} at {usage}%"})
                    except ValueError:
                        pass
            return {"status": "ok", "output": result.strip(), "findings": findings}
        except Exception as e:
            return {"status": "error", "error": str(e), "findings": findings}

    async def _scan_system_updates(self) -> dict:
        findings = []
        try:
            result = await self._run_cmd("apt list --upgradable 2>/dev/null | wc -l || echo 0")
            count = int(result.strip()) - 1  # subtract header
            if count < 0:
                count = 0
            if count > 50:
                findings.append({"level": "high", "message": f"{count} system packages need updating"})
            elif count > 10:
                findings.append({"level": "medium", "message": f"{count} system packages need updating"})
            elif count > 0:
                findings.append({"level": "low", "message": f"{count} system packages need updating"})
            return {"status": "ok", "upgradable_count": count, "findings": findings}
        except Exception as e:
            return {"status": "error", "error": str(e), "findings": findings}

    async def _scan_auth_logs(self) -> dict:
        findings = []
        try:
            # Check auth.log for failed attempts
            result = await self._run_cmd(
                "grep 'Failed password\\|authentication failure' /var/log/auth.log 2>/dev/null | tail -50 || "
                "grep 'Failed password\\|authentication failure' /var/log/secure 2>/dev/null | tail -50 || "
                "echo 'no_auth_log'"
            )
            if result.strip() == "no_auth_log":
                return {"status": "ok", "message": "Auth log not accessible", "findings": findings}

            failed_ips = defaultdict(int)
            for line in result.strip().split("\n"):
                ip_match = re.search(r'from\s+([\d.]+)', line)
                if ip_match:
                    failed_ips[ip_match.group(1)] += 1

            for ip, count in failed_ips.items():
                if count >= 10:
                    findings.append({
                        "level": "high",
                        "message": f"Brute force attempt: {count} failed logins from {ip}",
                        "ip": ip, "count": count,
                    })
                elif count >= 5:
                    findings.append({
                        "level": "medium",
                        "message": f"Multiple failed logins ({count}) from {ip}",
                        "ip": ip, "count": count,
                    })

            return {"status": "ok", "failed_ips": dict(failed_ips), "findings": findings}
        except Exception as e:
            return {"status": "error", "error": str(e), "findings": findings}

    async def _scan_docker(self) -> dict:
        findings = []
        try:
            # Check running containers
            result = await self._run_cmd("docker ps --format '{{.Names}}|{{.Image}}|{{.Status}}' 2>/dev/null || echo 'no_docker'")
            if result.strip() == "no_docker":
                return {"status": "ok", "message": "Docker not accessible", "findings": findings}

            containers = []
            for line in result.strip().split("\n"):
                if "|" in line:
                    parts = line.split("|")
                    containers.append({"name": parts[0], "image": parts[1], "status": parts[2] if len(parts) > 2 else ""})

            # Check for privileged containers
            result2 = await self._run_cmd(
                "docker inspect --format='{{.Name}} {{.HostConfig.Privileged}}' $(docker ps -q) 2>/dev/null || true"
            )
            for line in result2.strip().split("\n"):
                if "true" in line.lower():
                    name = line.split()[0] if line.split() else "unknown"
                    findings.append({
                        "level": "high",
                        "message": f"Privileged container running: {name}",
                    })

            return {"status": "ok", "containers": containers, "findings": findings}
        except Exception as e:
            return {"status": "error", "error": str(e), "findings": findings}

    # --- Real-time Monitoring ---

    async def _monitor_loop(self):
        while self.is_monitoring:
            try:
                await self._check_auth_realtime()
                await self._check_connections_realtime()
                self._cleanup_expired_blocks()
            except Exception as e:
                logger.error(f"Monitor loop error: {e}")
            await asyncio.sleep(30)

    async def _check_auth_realtime(self):
        try:
            result = await self._run_cmd(
                "tail -20 /var/log/auth.log 2>/dev/null || tail -20 /var/log/secure 2>/dev/null || echo ''"
            )
            if not result.strip():
                return

            now = time.time()
            for line in result.strip().split("\n"):
                if "Failed password" in line or "authentication failure" in line:
                    ip_match = re.search(r'from\s+([\d.]+)', line)
                    if ip_match:
                        ip = ip_match.group(1)
                        self.failed_logins[ip].append(now)

                        # Clean old entries
                        self.failed_logins[ip] = [
                            t for t in self.failed_logins[ip]
                            if now - t < self.login_window_seconds
                        ]

                        if len(self.failed_logins[ip]) >= self.max_failed_logins:
                            if ip not in self.blocked_ips:
                                await self._block_ip(ip, "Brute force attack detected")
        except Exception:
            pass

    async def _check_connections_realtime(self):
        try:
            result = await self._run_cmd("ss -tn state established 2>/dev/null | wc -l || echo 0")
            count = int(result.strip())
            if count > 500:
                self._add_event("high_connections", ThreatLevel.HIGH, "monitor",
                              f"Unusually high number of connections: {count}",
                              {"connection_count": count},
                              "Alert generated")
                await self._notify(f"Alert: {count} active connections detected!", "error")
        except Exception:
            pass

    async def _block_ip(self, ip: str, reason: str):
        if ip.startswith(("127.", "10.", "192.168.", "172.")):
            return  # Don't block local IPs

        self.blocked_ips[ip] = {
            "blocked_at": datetime.now(timezone.utc).isoformat(),
            "reason": reason,
            "expires": (datetime.now(timezone.utc) + timedelta(seconds=self.block_duration_seconds)).isoformat(),
        }

        # Try to block with iptables
        try:
            await self._run_cmd(f"iptables -A INPUT -s {ip} -j DROP 2>/dev/null || true")
            action = f"IP {ip} blocked via iptables for {self.block_duration_seconds}s"
        except Exception:
            action = f"IP {ip} flagged (iptables not available)"

        self._add_event("ip_blocked", ThreatLevel.HIGH, ip, reason, {"ip": ip}, action)
        await self._notify(f"BLOCKED: {ip} - {reason}", "error")

        # AI analysis
        if self.llm:
            try:
                analysis = await self._ai_analyze_threat(ip, reason)
                self.events[-1].details["ai_analysis"] = analysis
            except Exception:
                pass

        logger.warning(f"Security: {action} - {reason}")

    async def unblock_ip(self, ip: str) -> str:
        if ip in self.blocked_ips:
            del self.blocked_ips[ip]
            await self._run_cmd(f"iptables -D INPUT -s {ip} -j DROP 2>/dev/null || true")
            self.failed_logins.pop(ip, None)
            return f"IP {ip} unblocked"
        return f"IP {ip} was not blocked"

    def _cleanup_expired_blocks(self):
        now = datetime.now(timezone.utc)
        expired = []
        for ip, info in self.blocked_ips.items():
            try:
                expires = datetime.fromisoformat(info["expires"])
                if now > expires:
                    expired.append(ip)
            except (ValueError, KeyError):
                pass

        for ip in expired:
            del self.blocked_ips[ip]
            asyncio.create_task(
                self._run_cmd(f"iptables -D INPUT -s {ip} -j DROP 2>/dev/null || true")
            )
            logger.info(f"Auto-unblocked expired IP: {ip}")

    # --- AI Analysis ---

    async def _ai_analyze_scan(self, scan_results: dict) -> str:
        summary = json.dumps(scan_results.get("summary", {}))
        findings_text = ""
        for scan_name, scan_data in scan_results.get("scans", {}).items():
            for f in scan_data.get("findings", []):
                findings_text += f"[{f.get('level', 'info')}] {scan_name}: {f.get('message', '')}\n"

        if not findings_text:
            findings_text = "No issues found."

        prompt = (
            f"Analyze this server security scan. Summary: {summary}\n"
            f"Findings:\n{findings_text}\n"
            "Provide a brief security assessment (3-5 sentences) and top recommendations."
        )
        return await self.llm.chat(prompt)

    async def _ai_analyze_threat(self, source: str, description: str) -> str:
        prompt = (
            f"A security threat was detected on our server:\n"
            f"Source: {source}\nDescription: {description}\n"
            "Briefly assess the threat severity and recommend immediate actions (2-3 sentences)."
        )
        try:
            return await self.llm.chat(prompt)
        except Exception:
            return "AI analysis unavailable"

    # --- Helpers ---

    def _add_event(self, event_type: str, threat_level: str, source: str,
                   description: str, details: dict = None, action_taken: str = ""):
        event = SecurityEvent(event_type, threat_level, source, description, details, action_taken)
        self.events.insert(0, event)
        if len(self.events) > 500:
            self.events = self.events[:500]
        return event

    async def _notify(self, message: str, level: str = "info"):
        if self.notifier:
            try:
                await self.notifier.send(f"[Security] {message}", level)
            except Exception:
                pass

    async def _run_cmd(self, cmd: str, timeout: int = 30) -> str:
        try:
            proc = await asyncio.create_subprocess_shell(
                cmd,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=timeout)
            return stdout.decode("utf-8", errors="replace")
        except asyncio.TimeoutError:
            return ""
        except Exception as e:
            return ""

    def _save_scan_report(self, results: dict):
        try:
            report_path = os.path.join(self.log_dir, "security_report.json")
            with open(report_path, "w") as f:
                json.dump(results, f, indent=2, default=str)
        except Exception as e:
            logger.error(f"Failed to save scan report: {e}")

    # --- Status / API ---

    def get_status(self) -> dict:
        recent_critical = sum(
            1 for e in self.events[:50]
            if e.threat_level in (ThreatLevel.CRITICAL, ThreatLevel.HIGH) and not e.resolved
        )
        return {
            "monitoring": self.is_monitoring,
            "last_scan": self.last_scan_time,
            "blocked_ips": len(self.blocked_ips),
            "total_events": len(self.events),
            "unresolved_critical": recent_critical,
            "scan_summary": self.scan_results.get("summary", {}),
        }

    def get_events(self, limit: int = 50, threat_level: str = None) -> list[dict]:
        events = self.events
        if threat_level:
            events = [e for e in events if e.threat_level == threat_level]
        return [e.to_dict() for e in events[:limit]]

    def get_blocked_ips(self) -> dict:
        return dict(self.blocked_ips)

    def get_scan_results(self) -> dict:
        return self.scan_results

    def resolve_event(self, event_id: str) -> bool:
        for e in self.events:
            if e.id == event_id:
                e.resolved = True
                return True
        return False
