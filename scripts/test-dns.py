#!/usr/bin/env python3
"""Benchmark mainstream DNS upstreams (DoH, DoT, and optional UDP) for Mihomo tuning."""

from __future__ import annotations

import argparse
import base64
import json
import os
import random
import shutil
import socket
import ssl
import statistics
import string
import struct
import subprocess
import sys
import time
from dataclasses import asdict, dataclass
from typing import Iterable


@dataclass(frozen=True)
class Upstream:
    """Definition of a DNS upstream server to benchmark."""

    name: str
    group: str  # "cn" or "global"
    proto: str  # "doh", "dot", or "udp"
    endpoint: str  # URL for DoH, IP for DoT/UDP
    port: int = 443
    sni: str = ""
    note: str = ""


UPSTREAMS: list[Upstream] = [
    # 国内主流（直连 DIRECT）
    Upstream("AliDNS DoH (223.5.5.5)", "cn", "doh", "https://223.5.5.5/dns-query", 443, note="纯IP"),
    Upstream("AliDNS DoH (223.6.6.6)", "cn", "doh", "https://223.6.6.6/dns-query", 443, note="纯IP"),
    Upstream("DNSPod DoH (1.12.12.12)", "cn", "doh", "https://1.12.12.12/dns-query", 443, note="纯IP"),
    Upstream("DNSPod DoH (120.53.53.53)", "cn", "doh", "https://120.53.53.53/dns-query", 443, note="纯IP"),
    Upstream("DNSPod DoH (doh.pub)", "cn", "doh", "https://doh.pub/dns-query", 443, note="域名"),
    Upstream("360 DoH (doh.360.cn)", "cn", "doh", "https://doh.360.cn/dns-query", 443, note="域名"),
    Upstream("AliDNS DoT (223.5.5.5)", "cn", "dot", "223.5.5.5", 853, "dns.alidns.com", "纯IP"),
    Upstream("AliDNS DoT (223.6.6.6)", "cn", "dot", "223.6.6.6", 853, "dns.alidns.com", "纯IP"),
    Upstream("DNSPod DoT (120.53.53.53)", "cn", "dot", "120.53.53.53", 853, "dot.pub", "纯IP"),
    Upstream("DNSPod DoT (1.12.12.12)", "cn", "dot", "1.12.12.12", 853, "dot.pub", "纯IP"),
    Upstream("AliDNS UDP (223.5.5.5)", "cn", "udp", "223.5.5.5", 53, note="明文"),
    Upstream("DNSPod UDP (119.29.29.29)", "cn", "udp", "119.29.29.29", 53, note="明文"),
    Upstream("114DNS UDP (114.114.114.114)", "cn", "udp", "114.114.114.114", 53, note="明文"),
    # 境外主流（若开启代理规则通常经代理出口）
    Upstream("Cloudflare DoH (1.1.1.1)", "global", "doh", "https://1.1.1.1/dns-query", 443, note="纯IP"),
    Upstream("Cloudflare DoH (1.0.0.1)", "global", "doh", "https://1.0.0.1/dns-query", 443, note="纯IP"),
    Upstream("Google DoH (8.8.8.8)", "global", "doh", "https://8.8.8.8/dns-query", 443, note="纯IP"),
    Upstream("Google DoH (8.8.4.4)", "global", "doh", "https://8.8.4.4/dns-query", 443, note="纯IP"),
    Upstream("Google DoH (dns.google)", "global", "doh", "https://dns.google/dns-query", 443, note="域名"),
    Upstream("Quad9 DoH (9.9.9.9)", "global", "doh", "https://9.9.9.9/dns-query", 443, note="纯IP"),
    Upstream("Cloudflare DoT (1.1.1.1)", "global", "dot", "1.1.1.1", 853, "cloudflare-dns.com", "纯IP"),
    Upstream("Google DoT (8.8.8.8)", "global", "dot", "8.8.8.8", 853, "dns.google", "纯IP"),
    Upstream("Quad9 DoT (9.9.9.9)", "global", "dot", "9.9.9.9", 853, "dns.quad9.net", "纯IP"),
]


def build_dns_query(domain: str, qtype: int = 1) -> bytes:
    """Build a standard RFC 1035 DNS A query wire-format packet."""
    txid = random.randint(1, 0xFFFF)
    header = struct.pack(">HHHHHH", txid, 0x0100, 1, 0, 0, 0)
    labels = b"".join(bytes([len(part)]) + part.encode("ascii") for part in domain.strip(".").split("."))
    return header + labels + b"\x00" + struct.pack(">HH", qtype, 1)


def parse_dns_response(packet: bytes) -> tuple[int, int]:
    """Return (rcode, answer_count) from a DNS wire-format response."""
    if len(packet) < 12:
        raise ValueError(f"truncated DNS packet ({len(packet)} bytes)")
    _, flags, _, ancount, _, _ = struct.unpack(">HHHHHH", packet[:12])
    rcode = flags & 0x0F
    return rcode, ancount


def make_query_domain(base_domain: str, random_prefix: bool) -> str:
    """Optionally prepend a random label to bypass upstream DNS cache."""
    if not random_prefix:
        return base_domain
    token = "".join(random.choices(string.ascii_lowercase + string.digits, k=8))
    return f"{token}.{base_domain}"


def detect_tun_dns_hijack() -> bool:
    """Detect whether a local Mihomo/Clash TUN interface is active (likely hijacking UDP 53)."""
    try:
        out = subprocess.check_output(["ip", "-brief", "link", "show"], text=True, timeout=2)
    except Exception:
        return False
    return any(tok in out.lower() for tok in ("utun", "mihomo", "clash"))


def recv_exact(sock: socket.socket, n: int) -> bytes:
    """Read exactly n bytes from a stream socket."""
    chunks = []
    remaining = n
    while remaining > 0:
        chunk = sock.recv(remaining)
        if not chunk:
            raise EOFError("unexpected EOF from DoT server")
        chunks.append(chunk)
        remaining -= len(chunk)
    return b"".join(chunks)


def probe_doh(
    upstream: Upstream,
    base_domain: str,
    rounds: int,
    warm_rounds: int,
    timeout: float,
    random_prefix: bool,
    proxy_url: str | None,
) -> dict:
    """Measure cold and warm DoH query latency using curl (real HTTP/2)."""
    cold_tls_ms: list[float] = []
    cold_total_ms: list[float] = []
    errors: list[str] = []

    proxy_args = ["-x", proxy_url] if proxy_url else []

    for _ in range(rounds):
        domain = make_query_domain(base_domain, random_prefix)
        pkt = build_dns_query(domain)
        b64 = base64.urlsafe_b64encode(pkt).decode("ascii").rstrip("=")
        url = f"{upstream.endpoint}?dns={b64}"
        cmd = [
            "curl",
            "-sS",
            "--max-time",
            str(timeout),
            "-H",
            "accept: application/dns-message",
            *proxy_args,
            "-o",
            "/dev/null",
            "-w",
            "%{http_code} %{time_appconnect} %{time_starttransfer}",
            url,
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True)
        if proc.returncode != 0:
            errors.append(proc.stderr.strip().splitlines()[-1] if proc.stderr.strip() else f"curl rc={proc.returncode}")
            continue
        parts = proc.stdout.strip().split()
        if len(parts) != 3:
            errors.append(f"unexpected curl output: {proc.stdout!r}")
            continue
        code, tls_s, total_s = parts[0], float(parts[1]), float(parts[2])
        if code != "200":
            errors.append(f"HTTP {code}")
            continue
        cold_tls_ms.append(tls_s * 1000.0)
        cold_total_ms.append(total_s * 1000.0)

    warm_ms: list[float] = []
    if warm_rounds > 0 and cold_total_ms:
        # First request establishes HTTP/2 session; subsequent --next requests reuse it.
        args = ["curl", "-sS", "--max-time", str(timeout * (warm_rounds + 2)), *proxy_args]
        for idx in range(warm_rounds + 1):
            if idx > 0:
                args.append("--next")
            domain = make_query_domain(base_domain, random_prefix)
            b64 = base64.urlsafe_b64encode(build_dns_query(domain)).decode("ascii").rstrip("=")
            args += [
                "-o",
                "/dev/null",
                "-H",
                "accept: application/dns-message",
                "-w",
                "%{http_code} %{time_starttransfer}\n",
                f"{upstream.endpoint}?dns={b64}",
            ]
        proc_w = subprocess.run(args, capture_output=True, text=True)
        if proc_w.returncode == 0:
            lines = proc_w.stdout.strip().splitlines()
            for line in lines[1:]:
                p = line.split()
                if len(p) == 2 and p[0] == "200":
                    warm_ms.append(float(p[1]) * 1000.0)
        elif not errors:
            errors.append(proc_w.stderr.strip().splitlines()[-1] if proc_w.stderr.strip() else f"warm rc={proc_w.returncode}")

    return summarize_result(upstream, rounds, cold_tls_ms, cold_total_ms, warm_ms, errors)


def probe_dot(
    upstream: Upstream,
    base_domain: str,
    rounds: int,
    warm_rounds: int,
    timeout: float,
    random_prefix: bool,
) -> dict:
    """Measure cold and warm DoT (DNS over TLS, port 853) latency."""
    cold_tls_ms: list[float] = []
    cold_total_ms: list[float] = []
    warm_ms: list[float] = []
    errors: list[str] = []
    ctx = ssl.create_default_context()

    for idx in range(rounds):
        domain = make_query_domain(base_domain, random_prefix)
        pkt = build_dns_query(domain)
        t0 = time.perf_counter()
        tls_sock = None
        try:
            raw = socket.create_connection((upstream.endpoint, upstream.port), timeout=timeout)
            tls_sock = ctx.wrap_socket(raw, server_hostname=upstream.sni)
            t_tls = (time.perf_counter() - t0) * 1000.0
            tls_sock.sendall(struct.pack(">H", len(pkt)) + pkt)
            resp_len = struct.unpack(">H", recv_exact(tls_sock, 2))[0]
            resp = recv_exact(tls_sock, resp_len)
            t_tot = (time.perf_counter() - t0) * 1000.0
            rcode, _ = parse_dns_response(resp)
            if rcode != 0 and not random_prefix:
                errors.append(f"DNS RCODE={rcode}")
                continue
            cold_tls_ms.append(t_tls)
            cold_total_ms.append(t_tot)

            # Reuse the first successful TLS socket to measure warm query latency.
            if warm_rounds > 0 and not warm_ms:
                try:
                    for _ in range(warm_rounds):
                        wpkt = build_dns_query(make_query_domain(base_domain, random_prefix))
                        tw0 = time.perf_counter()
                        tls_sock.sendall(struct.pack(">H", len(wpkt)) + wpkt)
                        wlen = struct.unpack(">H", recv_exact(tls_sock, 2))[0]
                        _ = recv_exact(tls_sock, wlen)
                        warm_ms.append((time.perf_counter() - tw0) * 1000.0)
                except Exception as wexc:
                    errors.append(f"warm: {wexc}")
        except Exception as exc:
            errors.append(str(exc))
        finally:
            if tls_sock is not None:
                try:
                    tls_sock.close()
                except OSError:
                    pass

    return summarize_result(upstream, rounds, cold_tls_ms, cold_total_ms, warm_ms, errors)


def probe_udp(
    upstream: Upstream,
    base_domain: str,
    rounds: int,
    timeout: float,
    random_prefix: bool,
) -> dict:
    """Measure UDP:53 DNS latency (note: affected by local TUN dns-hijack if active)."""
    total_ms: list[float] = []
    errors: list[str] = []

    for _ in range(rounds):
        pkt = build_dns_query(make_query_domain(base_domain, random_prefix))
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.settimeout(timeout)
        t0 = time.perf_counter()
        try:
            sock.sendto(pkt, (upstream.endpoint, upstream.port))
            resp, _ = sock.recvfrom(4096)
            dt = (time.perf_counter() - t0) * 1000.0
            rcode, _ = parse_dns_response(resp)
            if rcode != 0 and not random_prefix:
                errors.append(f"DNS RCODE={rcode}")
                continue
            total_ms.append(dt)
        except Exception as exc:
            errors.append(str(exc))
        finally:
            sock.close()

    return summarize_result(upstream, rounds, [], total_ms, total_ms, errors)


def summarize_result(
    upstream: Upstream,
    rounds: int,
    cold_tls_ms: list[float],
    cold_total_ms: list[float],
    warm_ms: list[float],
    errors: list[str],
) -> dict:
    """Aggregate per-upstream timing metrics."""
    return {
        "name": upstream.name,
        "group": upstream.group,
        "proto": upstream.proto,
        "endpoint": upstream.endpoint,
        "note": upstream.note,
        "ok": len(cold_total_ms),
        "rounds": rounds,
        "cold_tls_med": round(statistics.median(cold_tls_ms), 1) if cold_tls_ms else None,
        "cold_med": round(statistics.median(cold_total_ms), 1) if cold_total_ms else None,
        "cold_max": round(max(cold_total_ms), 1) if cold_total_ms else None,
        "warm_med": round(statistics.median(warm_ms), 1) if warm_ms else None,
        "warm_max": round(max(warm_ms), 1) if warm_ms else None,
        "errors": errors[:2],
    }


def fmt_ms(val: float | None) -> str:
    return f"{val:.1f}ms" if val is not None else "-"


def print_group_table(group: str, rows: list[dict], domain: str) -> None:
    """Print sorted benchmark results for one group."""
    title = "国内直连上游 (cn)" if group == "cn" else "境外上游 (global，当前路由/代理)"
    print(f"\n=== {title} | 测试域名: {domain} ===")
    header = f"{'名称':28s} | {'协议':4s} | {'成功':5s} | {'冷TLS中位':9s} | {'冷连中位':9s} | {'冷连最大':9s} | {'热查中位':9s} | {'备注/错误'}"
    print(header)
    print("-" * len(header))

    def sort_key(r: dict) -> tuple:
        ok_flag = 0 if r["ok"] > 0 else 1
        fail_rate = 1.0 - (r["ok"] / max(1, r["rounds"]))
        warm = r["warm_med"] if r["warm_med"] is not None else 1e9
        cold = r["cold_med"] if r["cold_med"] is not None else 1e9
        return (ok_flag, round(fail_rate, 2), warm, cold)

    for r in sorted(rows, key=sort_key):
        succ = f"{r['ok']}/{r['rounds']}"
        note_or_err = r["note"]
        if r["errors"]:
            err = r["errors"][0][:48]
            note_or_err = f"{note_or_err} | ERR: {err}".strip(" |")
        print(
            f"{r['name']:28s} | {r['proto'].upper():4s} | {succ:5s} | "
            f"{fmt_ms(r['cold_tls_med']):9s} | {fmt_ms(r['cold_med']):9s} | "
            f"{fmt_ms(r['cold_max']):9s} | {fmt_ms(r['warm_med']):9s} | {note_or_err}"
        )


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Benchmark mainstream DoH / DoT / UDP DNS upstreams.")
    parser.add_argument("--group", choices=("cn", "global", "all"), default="all", help="Upstream group to test")
    parser.add_argument("--proto", choices=("doh", "dot", "all"), default="all", help="Encrypted protocol to test")
    parser.add_argument("--include-udp", action="store_true", help="Also probe UDP:53 (caveat: TUN dns-hijack intercepts 53)")
    parser.add_argument("--rounds", type=int, default=3, help="Cold connection rounds per upstream (default: 3)")
    parser.add_argument("--warm", type=int, default=4, help="Warm reuse queries per upstream (default: 4)")
    parser.add_argument("--timeout", type=float, default=3.5, help="Per-request timeout in seconds (default: 3.5)")
    parser.add_argument("--domain", help="Override query domain for all groups")
    parser.add_argument("--random", action="store_true", help="Prepend random subdomain to bypass upstream cache")
    parser.add_argument("--proxy", help="Optional proxy URL passed to curl for DoH (e.g. http://127.0.0.1:7890)")
    parser.add_argument("--json", action="store_true", help="Output JSON instead of tables")
    return parser.parse_args(argv)


def main(argv: list[str]) -> int:
    args = parse_args(argv)
    if shutil.which("curl") is None:
        print("Error: 'curl' is required for DoH HTTP/2 benchmarking.", file=sys.stderr)
        return 1

    selected: list[Upstream] = []
    for u in UPSTREAMS:
        if args.group != "all" and u.group != args.group:
            continue
        if u.proto == "udp":
            if not args.include_udp:
                continue
        elif args.proto != "all" and u.proto != args.proto:
            continue
        selected.append(u)

    if args.include_udp and detect_tun_dns_hijack() and not args.json:
        print("[提示] 检测到本地 TUN 网卡处于开启状态，UDP:53 可能被 Mihomo dns-hijack 截获导致出现 <1ms 假延迟。", file=sys.stderr)

    results: list[dict] = []
    for u in selected:
        domain = args.domain or ("www.baidu.com" if u.group == "cn" else "chatgpt.com")
        if not args.json:
            print(f"Testing {u.name} ...", file=sys.stderr, flush=True)
        if u.proto == "doh":
            res = probe_doh(u, domain, args.rounds, args.warm, args.timeout, args.random, args.proxy)
        elif u.proto == "dot":
            res = probe_dot(u, domain, args.rounds, args.warm, args.timeout, args.random)
        else:
            res = probe_udp(u, domain, args.rounds, args.timeout, args.random)
        res["domain"] = domain
        results.append(res)

    if args.json:
        print(json.dumps(results, ensure_ascii=False, indent=2))
        return 0

    for grp in ("cn", "global"):
        grp_rows = [r for r in results if r["group"] == grp]
        if grp_rows:
            dom = args.domain or ("www.baidu.com" if grp == "cn" else "chatgpt.com")
            print_group_table(grp, grp_rows, dom)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
