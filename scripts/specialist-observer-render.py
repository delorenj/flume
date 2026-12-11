#!/usr/bin/env python3
"""Run the maintained specialist renderer with the BB-43 config guard.

The guard wraps its canonical expected_config call directly inside project(), so
it checks the very value the renderer will publish while that renderer holds its
profile lock. No second implementation of config merging is used.
"""
import argparse
import contextlib
import fcntl
import importlib.util
import json
import os
from pathlib import Path
import stat
import sys
import time


def validate(config):
    plugins = config.get("plugins") if isinstance(config, dict) else None
    if not isinstance(plugins, dict):
        raise ValueError("Bloodbank observer config invalid: plugins must be a mapping")
    enabled, disabled = plugins.get("enabled", []), plugins.get("disabled", [])
    if not isinstance(enabled, list) or not isinstance(disabled, list):
        raise ValueError("Bloodbank observer config invalid: plugins.enabled/disabled must be lists")
    if "bloodbank-platform" not in enabled or "bloodbank-platform" in disabled:
        raise ValueError("Bloodbank observer not enabled in proposed profile config")


@contextlib.contextmanager
def read_only_lock(profile, timeout, state):
    """Use the existing canonical lock, or report a provisional unlocked snapshot."""
    lock = profile.parent / f".{profile.name}.config.lock"
    if lock.is_symlink():
        raise ValueError(f"refusing profile config lock symlink: {lock}")
    fd_flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_CLOEXEC", 0) | getattr(os, "O_NONBLOCK", 0)
    try:
        fd = os.open(lock, fd_flags)
    except FileNotFoundError:
        # This snapshot cannot serialize with a concurrent writer. The apply
        # path repeats all checks under the canonical lock before publication.
        state["missing"] = True
        yield
        return
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise ValueError(f"profile config lock is not a regular file: {lock}")
        deadline = time.monotonic() + timeout
        while True:
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                if time.monotonic() >= deadline:
                    raise ValueError(f"timed out waiting for profile config lock: {lock}")
                time.sleep(min(.05, max(0, deadline - time.monotonic())))
        yield
    finally:
        os.close(fd)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--renderer", required=True, type=Path)
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--no-observer-guard", action="store_true")
    args = parser.parse_args()
    spec = importlib.util.spec_from_file_location("flume_specialist_renderer", args.renderer)
    if spec is None or spec.loader is None:
        raise ValueError("specialist renderer unavailable")
    renderer = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(renderer)
    expected = renderer.r.expected_config
    guarded = False

    def expected_config(*values, **kwargs):
        nonlocal guarded
        result = expected(*values, **kwargs)
        # project() calls expected_config directly only for its final publication
        # render; ownership/drift helper calls must not reject stale prior config.
        if sys._getframe(1).f_code is renderer.project.__code__:
            validate(result)
            guarded = True
        return result

    renderer.r.expected_config = expected_config
    lock_state = {"missing": not renderer.r.PROFILES.exists()}
    if args.check:
        timeout = renderer.r.PROFILE_LOCK._timeout_seconds()
        renderer.r.PROFILE_LOCK.ProfileConfigLock = lambda profile: read_only_lock(profile, timeout, lock_state)
    if args.no_observer_guard:
        if not args.check:
            raise ValueError("observer guard can only be bypassed for read-only audit")
        renderer.r.expected_config = expected
    result = renderer.project(json.load(sys.stdin), args.check)
    if args.check:
        result["profile_lock"] = "absent_unlocked_preview" if lock_state["missing"] else "held"
    if not guarded and not args.no_observer_guard:
        raise ValueError("specialist renderer did not expose its proposed config")
    print(json.dumps(result))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, RuntimeError) as exc:
        sys.exit(f"specialist projection refused: {exc}")
