#!/usr/bin/env python3
"""Configure Homebrew mirrors for mainland China and support rollback."""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

MIRRORS = {
    "aliyun": {
        "HOMEBREW_BREW_GIT_REMOTE": "https://mirrors.aliyun.com/homebrew/brew.git",
        "HOMEBREW_CORE_GIT_REMOTE": "https://mirrors.aliyun.com/homebrew/homebrew-core.git",
        "HOMEBREW_CASK_GIT_REMOTE": "https://mirrors.aliyun.com/homebrew/homebrew-cask.git",
        "HOMEBREW_API_DOMAIN": "https://mirrors.aliyun.com/homebrew/homebrew-bottles/api",
        "HOMEBREW_BOTTLE_DOMAIN": "https://mirrors.aliyun.com/homebrew/homebrew-bottles",
    },
    "bfsu": {
        "HOMEBREW_BREW_GIT_REMOTE": "https://mirrors.bfsu.edu.cn/git/homebrew/brew.git",
        "HOMEBREW_CORE_GIT_REMOTE": "https://mirrors.bfsu.edu.cn/git/homebrew/homebrew-core.git",
        "HOMEBREW_CASK_GIT_REMOTE": "https://mirrors.bfsu.edu.cn/git/homebrew/homebrew-cask.git",
        "HOMEBREW_API_DOMAIN": "https://mirrors.bfsu.edu.cn/homebrew-bottles/api",
        "HOMEBREW_BOTTLE_DOMAIN": "https://mirrors.bfsu.edu.cn/homebrew-bottles",
    },
    "tuna": {
        "HOMEBREW_BREW_GIT_REMOTE": "https://mirrors.tuna.tsinghua.edu.cn/git/homebrew/brew.git",
        "HOMEBREW_CORE_GIT_REMOTE": "https://mirrors.tuna.tsinghua.edu.cn/git/homebrew/homebrew-core.git",
        "HOMEBREW_CASK_GIT_REMOTE": "https://mirrors.tuna.tsinghua.edu.cn/git/homebrew/homebrew-cask.git",
        "HOMEBREW_API_DOMAIN": "https://mirrors.tuna.tsinghua.edu.cn/homebrew-bottles/api",
        "HOMEBREW_BOTTLE_DOMAIN": "https://mirrors.tuna.tsinghua.edu.cn/homebrew-bottles",
    },
}

MARKER_START = "# >>> HOMEBREW-CN-SETUP >>>"
MARKER_END = "# <<< HOMEBREW-CN-SETUP <<<"
STATE_DIR = Path.home() / ".homebrew-cn-setup"
STATE_PATH = STATE_DIR / "state.json"
ZSHRC = Path.home() / ".zshrc"


def run(cmd: list[str], *, dry_run: bool = False, capture: bool = False) -> str:
    print("+", " ".join(cmd))
    if dry_run:
        return ""
    result = subprocess.run(
        cmd,
        check=True,
        text=True,
        capture_output=capture,
        env=os.environ.copy(),
    )
    return result.stdout.strip() if capture else ""


def run_optional_capture(cmd: list[str]) -> str | None:
    try:
        return run(cmd, capture=True)
    except subprocess.CalledProcessError:
        return None


def ensure_env() -> None:
    if sys.platform != "darwin":
        raise RuntimeError("Only macOS is supported.")
    if shutil.which("brew") is None:
        raise RuntimeError("Homebrew not found in PATH.")


def get_repo_paths() -> dict[str, str]:
    paths: dict[str, str] = {}
    brew_repo = run_optional_capture(["brew", "--repo"])
    if brew_repo:
        paths["brew"] = brew_repo
    core_repo = run_optional_capture(["brew", "--repo", "homebrew/core"])
    if core_repo:
        paths["core"] = core_repo
    cask_repo = run_optional_capture(["brew", "--repo", "homebrew/cask"])
    if cask_repo:
        paths["cask"] = cask_repo
    return paths


def get_origin_remote(path: str) -> str | None:
    if not Path(path, ".git").exists():
        return None
    return run_optional_capture(["git", "-C", path, "remote", "get-url", "origin"])


def remove_marker_block(text: str) -> str:
    pattern = re.compile(
        rf"\n?{re.escape(MARKER_START)}.*?{re.escape(MARKER_END)}\n?",
        flags=re.DOTALL,
    )
    return re.sub(pattern, "\n", text).rstrip() + "\n"


def build_marker_block(mirror_env: dict[str, str]) -> str:
    lines = [MARKER_START, "# Managed by homebrew-cn-setup script"]
    lines.extend(f'export {key}="{value}"' for key, value in mirror_env.items())
    lines.append(MARKER_END)
    return "\n".join(lines) + "\n"


def write_zshrc_with_marker(mirror_env: dict[str, str], *, dry_run: bool) -> None:
    existing = ZSHRC.read_text() if ZSHRC.exists() else ""
    cleaned = remove_marker_block(existing) if existing else ""
    block = build_marker_block(mirror_env)
    new_content = f"{cleaned.rstrip()}\n\n{block}" if cleaned.strip() else block
    print(f"+ update {ZSHRC}")
    if not dry_run:
        ZSHRC.write_text(new_content)


def save_state(state: dict, *, dry_run: bool) -> None:
    print(f"+ write {STATE_PATH}")
    if dry_run:
        return
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    STATE_PATH.write_text(json.dumps(state, indent=2, ensure_ascii=False))


def create_backup_and_state(mirror: str, cask: str, *, dry_run: bool) -> dict:
    timestamp = dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    backup_dir = STATE_DIR / "backups" / timestamp
    zshrc_backup = backup_dir / "zshrc.bak"
    repo_paths = get_repo_paths()
    remotes = {name: get_origin_remote(path) for name, path in repo_paths.items()}

    state = {
        "timestamp": timestamp,
        "mirror": mirror,
        "cask": cask,
        "zshrc_path": str(ZSHRC),
        "zshrc_existed": ZSHRC.exists(),
        "zshrc_backup": str(zshrc_backup),
        "repo_paths": repo_paths,
        "origin_remotes": remotes,
    }

    print(f"+ create backup dir {backup_dir}")
    if not dry_run:
        backup_dir.mkdir(parents=True, exist_ok=True)
        if ZSHRC.exists():
            shutil.copy2(ZSHRC, zshrc_backup)
    return state


def apply_mirror_env(mirror_env: dict[str, str]) -> None:
    os.environ.update(mirror_env)


def set_remotes(state: dict, mirror_env: dict[str, str], *, dry_run: bool) -> None:
    mapping = {
        "brew": mirror_env["HOMEBREW_BREW_GIT_REMOTE"],
        "core": mirror_env["HOMEBREW_CORE_GIT_REMOTE"],
        "cask": mirror_env["HOMEBREW_CASK_GIT_REMOTE"],
    }
    for name, repo_path in state["repo_paths"].items():
        target = mapping.get(name)
        if target:
            run(["git", "-C", repo_path, "remote", "set-url", "origin", target], dry_run=dry_run)


def apply(args: argparse.Namespace) -> None:
    ensure_env()
    mirror_env = MIRRORS[args.mirror]
    apply_mirror_env(mirror_env)
    state = create_backup_and_state(args.mirror, args.cask, dry_run=args.dry_run)
    save_state(state, dry_run=args.dry_run)
    write_zshrc_with_marker(mirror_env, dry_run=args.dry_run)
    set_remotes(state, mirror_env, dry_run=args.dry_run)
    if not args.skip_update:
        run(["brew", "update-reset"], dry_run=args.dry_run)
        run(["brew", "update"], dry_run=args.dry_run)
    run(["brew", "install", "--cask", args.cask], dry_run=args.dry_run)
    print("Done.")


def rollback(args: argparse.Namespace) -> None:
    ensure_env()
    if not STATE_PATH.exists():
        raise RuntimeError(f"State file not found: {STATE_PATH}")
    state = json.loads(STATE_PATH.read_text())
    zshrc_existed = bool(state.get("zshrc_existed"))
    zshrc_backup = Path(state.get("zshrc_backup", ""))

    if zshrc_existed and zshrc_backup.exists():
        print(f"+ restore {ZSHRC} from {zshrc_backup}")
        if not args.dry_run:
            shutil.copy2(zshrc_backup, ZSHRC)
    else:
        existing = ZSHRC.read_text() if ZSHRC.exists() else ""
        cleaned = remove_marker_block(existing) if existing else ""
        print(f"+ remove marker block from {ZSHRC}")
        if not args.dry_run:
            ZSHRC.write_text(cleaned)

    repo_paths = state.get("repo_paths", {})
    remotes = state.get("origin_remotes", {})
    for name, repo_path in repo_paths.items():
        origin = remotes.get(name)
        if origin:
            run(["git", "-C", repo_path, "remote", "set-url", "origin", origin], dry_run=args.dry_run)
    print("Rollback done.")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Configure Homebrew CN mirrors with backup/rollback")
    parser.add_argument("--mirror", choices=sorted(MIRRORS), default="aliyun")
    parser.add_argument("--cask", default="steipete/tap/codexbar")
    parser.add_argument("--skip-update", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--rollback", action="store_true")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    try:
        if args.rollback:
            rollback(args)
        else:
            apply(args)
    except (RuntimeError, subprocess.CalledProcessError, OSError, json.JSONDecodeError, ValueError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
