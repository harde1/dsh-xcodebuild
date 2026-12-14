#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
thermal_merge.py — 把 iPhone 电池温度实时合流进 App 日志

为什么是宿主机合流而不是 App 内读温度：
  · App 里没有公开的电池温度 API，私有 IOKit 在 stock iOS 上多半直接失败；
  · 宿主机通过 diagnostics 服务读 PMU，零代码、零上架风险；
  · 可以对着 Release / Test-Release 包测，数据才代表真实用户。

它做两件事：
  1. 1Hz 读电池温度（`pymobiledevice3 diagnostics battery monitor`）；
  2. 实时 stream App 的 os_log（`pymobiledevice3 syslog live`），
     给每一行日志加上 `[T=28.69C]` 前缀，写进同一个文件。

退出时（Ctrl-C）自动分析：
  · 最近 5 分钟升温 ≥ 0.3°C 的窗口；
  · 每个窗口里的高频日志（做数字归一化后计数），直接指向刷屏热点；
  · 给出对应的 sed 命令，方便回看那段时间的完整日志。

用法：
  python3 tools/thermal_merge.py --udid <UDID>
  python3 tools/thermal_merge.py --udid <UDID> --process-name 蜜语-Dev
  python3 tools/thermal_merge.py --udid <UDID> --duration 900 --quiet
  python3 tools/thermal_merge.py --list-devices

默认按 os_log subsystem 过滤（PPLog 固定用 com.suishoubo.ppmain3），
这样 Debug(蜜语-Dev)、Test-Release(蜜语-Pre)、Release(漂漂) 都不用改参数。

依赖：pymobiledevice3（本机已装）、Python 3.8+。
"""

import argparse
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import threading
import time
from datetime import datetime

PMD = shutil.which("pymobiledevice3") or "pymobiledevice3"

# 子进程登记表：Ctrl-C 时由主线程统一终止，避免 pymobiledevice3 变孤儿进程
LIVE_PROCS = []
PROC_LOCK = threading.Lock()


def register_proc(proc):
    with PROC_LOCK:
        LIVE_PROCS.append(proc)


def terminate_all_procs():
    with PROC_LOCK:
        procs = list(LIVE_PROCS)
    for p in procs:
        stop_proc(p)

# syslog 行首：2026-10-27 14:18:33.782713
TS_RE = re.compile(r"^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d+)")
# 归一化高频日志用：0x1234 / 123 / 12.3 → #
NUM_RE = re.compile(r"\b(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)?)\b")


# --------------------------------------------------------------------------
# 输出
# --------------------------------------------------------------------------

class Sink:
    """合并日志的唯写入口；控制台与文件保持同一行。"""

    def __init__(self, path: str, quiet: bool):
        self.path = path
        self.quiet = quiet
        self.lock = threading.Lock()
        self.fp = open(path, "w", encoding="utf-8", buffering=1)
        self.lines = 0

    def line(self, s: str) -> None:
        with self.lock:
            self.fp.write(s + "\n")
            self.lines += 1
            if not self.quiet:
                sys.stdout.write(s + "\n")
                sys.stdout.flush()

    def note(self, s: str) -> None:
        """状态/错误提示，始终打到 stderr，不污染合并日志。"""
        sys.stderr.write(s + "\n")
        sys.stderr.flush()

    def close(self) -> None:
        try:
            self.fp.close()
        except Exception:
            pass


# --------------------------------------------------------------------------
# 电池温度状态（1Hz 更新）
# --------------------------------------------------------------------------

class BatteryState:
    def __init__(self):
        self.lock = threading.Lock()
        self.temp = None          # °C
        self.charging = False
        self.current_ma = None
        self.capacity = None
        self.samples = []         # [(host_epoch, temp_c)]

    def update(self, temp, charging, current_ma, capacity):
        with self.lock:
            if temp is not None:
                self.temp = temp
                self.samples.append((time.time(), temp))
            self.charging = charging
            self.current_ma = current_ma
            self.capacity = capacity

    def snapshot(self):
        with self.lock:
            return self.temp, self.charging, self.current_ma, self.capacity


# --------------------------------------------------------------------------
# 子进程
# --------------------------------------------------------------------------

def spawn(cmd, env):
    return subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
        env=env,
    )


def stop_proc(proc):
    if proc is None or proc.poll() is not None:
        return
    try:
        proc.terminate()
        proc.wait(timeout=2)
    except Exception:
        try:
            proc.kill()
        except Exception:
            pass


# --------------------------------------------------------------------------
# 电池线程
# --------------------------------------------------------------------------

def battery_worker(args, state: BatteryState, stop: threading.Event, sink: Sink,
                   csv_path: str):
    cmd = [PMD, "diagnostics", "battery", "monitor", "--udid", args.udid]
    env = dict(os.environ, PYTHONUNBUFFERED="1", NO_COLOR="1", TERM="dumb")
    proc = None
    fp = open(csv_path, "w", encoding="utf-8", buffering=1)
    fp.write("host_time,epoch,temp_c,charging,current_ma,capacity\n")
    last_note = 0.0
    try:
        proc = spawn(cmd, env)
        register_proc(proc)
        for raw in proc.stdout:
            if stop.is_set():
                break
            line = raw.strip()
            if not line:
                continue
            if not line.startswith("{"):
                # 连接失败等提示，只转 stderr，避免把非 JSON 当样本
                sink.note("[battery] " + line)
                continue
            try:
                obj = json.loads(line)
            except json.JSONDecodeError:
                continue

            temp = obj.get("Temperature")
            temp_c = None
            if isinstance(temp, (int, float)):
                # Apple PMU 的 Temperature 单位是 0.01°C（2869 -> 28.69°C），
                # 可与同一快照里的 AverageTemperature=28 互证。
                temp_c = float(temp) / 100.0

            charging = bool(obj.get("IsCharging", False))
            current_ma = obj.get("InstantAmperage")
            capacity = obj.get("CurrentCapacity")
            state.update(temp_c, charging, current_ma, capacity)

            now = datetime.now()
            fp.write("%s,%.3f,%s,%d,%s,%s\n" % (
                now.strftime("%Y-%m-%d %H:%M:%S.%f")[:-3],
                now.timestamp(),
                "" if temp_c is None else "%.2f" % temp_c,
                1 if charging else 0,
                "" if current_ma is None else current_ma,
                "" if capacity is None else capacity,
            ))

            if temp_c is not None and time.time() - last_note >= 30:
                last_note = time.time()
                sink.note("[battery] %.2f°C  charging=%s  current=%smA  cap=%s%%" % (
                    temp_c, "1" if charging else "0",
                    current_ma if current_ma is not None else "?",
                    capacity if capacity is not None else "?",
                ))
    except Exception as e:
        sink.note("[battery] 异常退出: %r" % (e,))
    finally:
        stop_proc(proc)
        try:
            fp.close()
        except Exception:
            pass


# --------------------------------------------------------------------------
# 日志线程
# --------------------------------------------------------------------------

def parse_device_ts(line: str):
    m = TS_RE.match(line)
    if not m:
        return None
    try:
        return datetime.strptime(m.group(1), "%Y-%m-%d %H:%M:%S.%f")
    except ValueError:
        return None


def syslog_worker(args, state: BatteryState, stop: threading.Event, sink: Sink,
                  records: list):
    cmd = [PMD, "syslog", "live", "--udid", args.udid]
    if args.process_name:
        cmd += ["--process-name", args.process_name]
    else:
        cmd += ["--subsystem", args.subsystem]
    if args.match:
        cmd += ["--match", args.match]

    env = dict(os.environ, PYTHONUNBUFFERED="1", NO_COLOR="1", TERM="dumb")
    proc = None
    try:
        proc = spawn(cmd, env)
        register_proc(proc)
        for raw in proc.stdout:
            if stop.is_set():
                break
            line = raw.rstrip("\n")
            if not line:
                continue
            temp, charging = (state.temp, state.charging)
            tag = "--.--" if temp is None else "%.2f" % temp
            merged = "[T=%sC%s] %s" % (tag, "+" if charging else "", line)
            sink.line(merged)
            if temp is not None:
                ts = parse_device_ts(line)
                if ts is not None:
                    records.append((ts.timestamp(), temp, line))
    except Exception as e:
        sink.note("[syslog] 异常退出: %r" % (e,))
    finally:
        stop_proc(proc)


# --------------------------------------------------------------------------
# 分析
# --------------------------------------------------------------------------

def fmt_hms(epoch: float) -> str:
    return datetime.fromtimestamp(epoch).strftime("%H:%M:%S")


def find_hot_windows(records, min_gap=240, max_gap=360, window=300, threshold=0.3):
    """从合并日志的 (epoch, temp, line) 里找升温窗口。

    只依赖合并日志自身的时间戳，避免宿主机与设备时钟偏差导致回看错位。
    """
    if len(records) < 20:
        return []

    # 5 秒一个桶做平均，压掉 PMU 的量化噪声
    buckets = {}
    for t, v, _ in records:
        b = int(t // 5) * 5
        buckets.setdefault(b, []).append(v)
    series = sorted((b, sum(vs) / len(vs)) for b, vs in buckets.items())
    if len(series) < 3:
        return []

    raw = []
    for i in range(len(series)):
        t_i, v_i = series[i]
        best = None
        for k in range(i - 1, -1, -1):
            gap = t_i - series[k][0]
            if gap < min_gap:
                continue
            if gap > max_gap:
                break
            if best is None or abs(gap - window) < abs(t_i - series[best][0] - window):
                best = k
        if best is None:
            continue
        t_j, v_j = series[best]
        delta = v_i - v_j
        if delta >= threshold:
            raw.append([t_j, t_i, delta, v_j, v_i])

    # 合并重叠窗口：只保留幅度最大的那一个，不再把结束时间往后拖
    # （连续升温时整段都“热”，但我们更想要最陡的那 5 分钟，便于回看日志）
    raw.sort()
    merged = []
    for w in raw:
        if merged and w[0] <= merged[-1][1] + 60:
            if w[2] > merged[-1][2]:
                merged[-1] = w
        else:
            merged.append(w)

    merged.sort(key=lambda x: x[2], reverse=True)
    return merged


def normalize_line(line: str) -> str:
    m = TS_RE.match(line)
    if m:
        line = line[m.end():].lstrip()
    s = NUM_RE.sub("#", line)
    return s[:140]


def top_messages(records, start: float, end: float, top_n: int):
    inside, outside = {}, {}
    for t, _, line in records:
        norm = normalize_line(line)
        if start <= t <= end:
            inside[norm] = inside.get(norm, 0) + 1
        else:
            outside[norm] = outside.get(norm, 0) + 1
    rows = []
    for msg, n in sorted(inside.items(), key=lambda kv: kv[1], reverse=True)[:top_n]:
        rows.append((n, outside.get(msg, 0), msg))
    return rows


def analyze(records, sink_path: str, top_n: int):
    windows = find_hot_windows(records)
    lines = []
    lines.append("")
    lines.append("==== 温度窗口分析（5 分钟升温 >= 0.3°C）====")
    if not windows:
        lines.append("没有找到明显升温窗口。可能原因：")
        lines.append("  · 本次运行太短（< 6 分钟）或温度平稳；")
        lines.append("  · 充电/环境温度干扰；")
        lines.append("  · 电池温度本身有 30~60 秒滞后，短时爆发看不出来。")
    else:
        for idx, (t_j, t_i, delta, v_j, v_i) in enumerate(windows[:5], 1):
            s = fmt_hms(t_j)
            e = fmt_hms(t_i)
            lines.append("")
            lines.append("#%d  %s → %s   +%.2f°C  (%.2f → %.2f)" % (
                idx, s, e, delta, v_j, v_i))
            lines.append("    回看合并日志：")
            lines.append("    sed -n '/%s/,/%s/p' %s" % (s, e, sink_path))
            rows = top_messages(records, t_j, t_i, top_n)
            if rows:
                lines.append("    该窗口高频日志（次数 / 窗口外同款次数）：")
                for n, out_n, msg in rows:
                    lines.append("      %5dx / %5dx  %s" % (n, out_n, msg))
            lines.append("    下一步：把这段窗口的时间戳对到 Instruments 的 Time Profiler /")
            lines.append("    Power Profiler 上，用 Invert Call Tree + Hide System Libraries 看热点符号。")

    text = "\n".join(lines)
    print(text)
    summary_path = sink_path.replace("_merged.log", "_summary.txt")
    with open(summary_path, "w", encoding="utf-8") as fp:
        fp.write(text + "\n")
    return summary_path


# --------------------------------------------------------------------------
# 设备
# --------------------------------------------------------------------------

def list_devices():
    try:
        out = subprocess.check_output([PMD, "usbmux", "list"], text=True)
        devices = json.loads(out)
    except Exception as e:
        print("读取设备列表失败: %r" % (e,), file=sys.stderr)
        sys.exit(1)
    for d in devices:
        print("%s  %-20s  iOS %-8s  %s  (%s)" % (
            d.get("Identifier", "?"),
            d.get("DeviceName", "?"),
            d.get("ProductVersion", "?"),
            d.get("ProductType", "?"),
            d.get("ConnectionType", "?"),
        ))


def pick_udid(args):
    if args.udid:
        return args.udid
    try:
        out = subprocess.check_output([PMD, "usbmux", "list"], text=True)
        devices = json.loads(out)
    except Exception as e:
        print("读取设备列表失败: %r" % (e,), file=sys.stderr)
        sys.exit(1)
    if len(devices) == 1:
        udid = devices[0]["Identifier"]
        print("[thermal] 自动选择唯一设备: %s" % udid, file=sys.stderr)
        return udid
    print("有多台设备，请用 --udid 指定：", file=sys.stderr)
    for d in devices:
        print("  %s  %s" % (d.get("Identifier"), d.get("DeviceName")), file=sys.stderr)
    sys.exit(2)


# --------------------------------------------------------------------------
# main
# --------------------------------------------------------------------------

def main():
    ap = argparse.ArgumentParser(description="把 iPhone 电池温度实时合流进 App 日志")
    ap.add_argument("--udid", help="设备 UDID；只有一台时可省略")
    ap.add_argument("--process-name", "-pn", default=None,
                    help="只抓某个进程（如 蜜语-Dev）；默认按 subsystem 过滤")
    ap.add_argument("--subsystem", "-s", default="com.suishoubo.ppmain3",
                    help="os_log subsystem（默认 PPLog 的 com.suishoubo.ppmain3）")
    ap.add_argument("--match", "-m", default=None, help="只保留包含该子串的日志")
    ap.add_argument("--out-dir", default="evidence/thermal", help="输出目录")
    ap.add_argument("--duration", type=float, default=0,
                    help="运行秒数，0 = 直到 Ctrl-C")
    ap.add_argument("--quiet", action="store_true", help="不在控制台回显合并日志")
    ap.add_argument("--top", type=int, default=8, help="每个窗口列多少条高频日志")
    ap.add_argument("--list-devices", action="store_true", help="列出设备后退出")
    args = ap.parse_args()

    if args.list_devices:
        list_devices()
        return

    args.udid = pick_udid(args)
    os.makedirs(args.out_dir, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    merged_path = os.path.join(args.out_dir, "%s_merged.log" % stamp)
    csv_path = os.path.join(args.out_dir, "%s_battery.csv" % stamp)

    sink = Sink(merged_path, args.quiet)
    state = BatteryState()
    records = []
    stop = threading.Event()

    print("[thermal] 设备: %s" % args.udid, file=sys.stderr)
    print("[thermal] 合并日志: %s" % merged_path, file=sys.stderr)
    print("[thermal] 电池 CSV: %s" % csv_path, file=sys.stderr)
    print("[thermal] 过滤: %s" % (
        "process=%s" % args.process_name if args.process_name
        else "subsystem=%s" % args.subsystem), file=sys.stderr)
    print("[thermal] Ctrl-C 结束并输出升温窗口…", file=sys.stderr)

    tb = threading.Thread(target=battery_worker,
                          args=(args, state, stop, sink, csv_path), daemon=True)
    ts = threading.Thread(target=syslog_worker,
                          args=(args, state, stop, sink, records), daemon=True)
    tb.start()
    ts.start()

    start = time.time()
    try:
        while not stop.is_set():
            if args.duration and time.time() - start >= args.duration:
                break
            # 两个子进程都挂了（设备断开 / 参数错误）就没必要继续等
            if not tb.is_alive() and not ts.is_alive():
                break
            time.sleep(0.2)
    except KeyboardInterrupt:
        print("\n[thermal] 停止采集…", file=sys.stderr)
    finally:
        stop.set()
        # 先终止子进程，读管道才会返回，线程才能退出
        terminate_all_procs()
        tb.join(timeout=3)
        ts.join(timeout=3)
        sink.close()

    t, charging, current, cap = state.snapshot()
    print("[thermal] 共 %d 行合并日志，最后温度 %s" % (
        sink.lines,
        "--" if t is None else "%.2f°C" % t), file=sys.stderr)

    summary = analyze(records, merged_path, args.top)
    print("[thermal] 分析摘要: %s" % summary, file=sys.stderr)


if __name__ == "__main__":
    # 让 Ctrl-C 后仍能走 finally
    signal.signal(signal.SIGINT, signal.default_int_handler)
    main()
