#!/usr/bin/env python3
"""Fixed root installer for XYZW only. Install manually; never execute a uploaded copy."""
import fcntl
import hashlib
import gzip
import io
import json
import os
import pwd
import grp
from pathlib import Path, PurePosixPath
import re
import shutil
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.request
import uuid

MAX_ARCHIVE = 64 * 1024 * 1024
MAX_CONTENT = 64 * 1024 * 1024
MAX_TAR = 64 * 1024 * 1024
REQUIRED = (
    "package.json", "package-lock.json", "apps/api/package.json",
    "apps/api/dist/index.js", "apps/api/src/db/migrations/meta/_journal.json",
    "apps/web/dist/index.html", "apps/web/dist/game/index.html",
    "packages/shared/dist/index.js", "packages/contracts/dist/index.js",
    "packages/protocol/dist/index.js", "deploy/h5-scripts/manifest.json",
)
TOP_FILES = {"README.md", "LICENSE", "package.json", "package-lock.json",
             "tsconfig.base.json", ".node-version", ".gitignore", ".gitattributes", ".editorconfig"}


def safe_path(name):
    parts = PurePosixPath(name).parts
    if not parts or name != "/".join(parts) or any(p in (".", "..") for p in parts):
        raise ValueError("noncanonical archive path")
    if any(ord(c) < 32 or ord(c) == 127 for c in name) or "\\" in name:
        raise ValueError("invalid archive path")
    if any(p.lower() in {".git", "node_modules", "data", "backup", "backups", "logs", "build"} for p in parts):
        raise ValueError("private/runtime path")
    if any(p.startswith(".env") for p in parts) and name != "apps/api/.env.example":
        raise ValueError("environment file")
    if name in TOP_FILES or name == "release.json":
        return
    if len(parts) >= 3 and parts[:2] in (("apps", "api"), ("apps", "web"),
            ("packages", "shared"), ("packages", "contracts"), ("packages", "protocol")):
        return
    if name.startswith(("deploy/h5-client/", "deploy/h5-scripts/", "deploy/nginx/", ".github/")):
        return
    if len(parts) == 2 and parts[0] in {"scripts", "deploy"}:
        return
    raise ValueError("unapproved archive root")


def extract_release(payload, target, max_bytes=MAX_CONTENT, max_tar_bytes=MAX_TAR):
    """Validate every member before creating any output. Never tar.extractall()."""
    if not payload or len(payload) > MAX_ARCHIVE:
        raise ValueError("archive size")
    # Bound decompression BEFORE tarfile can read longname/PAX extension records.
    with gzip.GzipFile(fileobj=io.BytesIO(payload)) as compressed:
        raw = compressed.read(max_tar_bytes + 1)
    if len(raw) > max_tar_bytes:
        raise ValueError("total decompressed tar budget")
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:") as archive:
        records = {}
        total = 0
        for entry in archive:
            safe_path(entry.name)
            if not entry.isfile() or entry.name in records or entry.size > 32 * 1024 * 1024:
                raise ValueError("nonregular/duplicate/oversize member")
            total += entry.size
            if total > max_bytes or len(records) >= 12000:
                raise ValueError("extraction budget")
            records[entry.name] = entry
        if not set(REQUIRED).issubset(records) or "release.json" not in records:
            raise ValueError("incomplete release")
        if records["release.json"].size > 1024:
            raise ValueError("manifest size")
        manifest = json.load(archive.extractfile(records["release.json"]))
        if not isinstance(manifest, dict) or set(manifest) != {"sha"} or not isinstance(manifest["sha"], str) or not re.fullmatch(r"(?:[a-f0-9]{40}|[a-f0-9]{64})", manifest["sha"]):
            raise ValueError("manifest SHA")
        if target.exists() and any(target.iterdir()):
            raise ValueError("nonempty staging directory")
        target.mkdir(parents=True, exist_ok=True)
        for name, entry in records.items():
            path = target / name
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("xb") as output, archive.extractfile(entry) as source:
                shutil.copyfileobj(source, output)
            path.chmod(0o644)
        return manifest["sha"]


def migration_digest(root):
    folder = root / "apps/api/src/db/migrations"
    return {str(path.relative_to(folder)): hashlib.sha256(path.read_bytes()).hexdigest()
            for path in sorted(folder.rglob("*")) if path.is_file()}


def atomic_link(target, link):
    pending = link.with_name(".next-" + uuid.uuid4().hex)
    pending.symlink_to(target, target_is_directory=True)
    os.replace(pending, link)


def run(args, log=None, timeout=600):
    subprocess.run(args, check=True, timeout=timeout,
                   stdout=log, stderr=subprocess.STDOUT if log else None)


def healthy():
    try:
        with urllib.request.urlopen("http://127.0.0.1:3001/api/v1/system/health", timeout=3) as response:
            return response.status == 200 and json.load(response)["data"]["status"] == "ok"
    except (OSError, ValueError, KeyError):
        return False


def await_health():
    # Bounded startup readiness, not a background watch or unattended agent loop.
    for _ in range(30):
        if healthy():
            return
        time.sleep(1)
    raise RuntimeError("new API health check failed")


def validate_installed_tree(root):
    """npm scripts run unprivileged, but root must never follow their new links."""
    for directory, folders, files in os.walk(root, followlinks=False):
        for name in list(folders):
            path = Path(directory) / name
            if path.is_symlink():
                raise ValueError("postinstall directory symlink outside dependencies")
            if name == "node_modules":
                relative = str(path.relative_to(root))
                if relative not in {"node_modules", "apps/api/node_modules", "apps/web/node_modules",
                        "packages/shared/node_modules", "packages/contracts/node_modules", "packages/protocol/node_modules"}:
                    raise ValueError("dependencies directory inside source/static output")
                folders.remove(name)  # Only explicit workspace dependencies may contain npm links.
        for name in files:
            path = Path(directory) / name
            if path.is_symlink() or not path.is_file():
                raise ValueError("postinstall nonregular source/public file")
            safe_path(str(path.relative_to(root)))


def copy_static_tree(source, target, max_bytes=MAX_CONTENT):
    """Never follow a npm-created link when copying as root, even after validation."""
    total = 0
    paths = []
    for directory, folders, files in os.walk(source, followlinks=False):
        for name in folders:
            path = Path(directory) / name
            if path.is_symlink() or name == "node_modules":
                raise ValueError("unsafe static directory")
        for name in files:
            path = Path(directory) / name
            if path.is_symlink() or not path.is_file():
                raise ValueError("unsafe static file")
            total += path.stat().st_size
            if total > max_bytes:
                raise ValueError("static copy budget")
            paths.append(path)
    if source.is_symlink():
        raise ValueError("static root symlink")
    target.mkdir(mode=0o755)
    for path in paths:
        destination = target / path.relative_to(source)
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, destination, follow_symlinks=False)
        destination.chmod(0o644)


def install_dependencies(staging, log):
    unit = "xyzw-build-" + uuid.uuid4().hex[:12] + ".service"
    try:
        run(["systemd-run", "--unit=" + unit,
             "--wait", "--pipe", "--collect", "-p", "User=xyzw-build", "-p", "Group=xyzw-build",
             "-p", "WorkingDirectory=" + str(staging), "-p", "CPUQuota=25%",
             "-p", "MemoryMax=384M", "-p", "TasksMax=128", "-p", "Nice=15",
             "-p", "RuntimeMaxSec=540", "-p", "TimeoutStopSec=15", "-p", "KillMode=control-group",
             "-p", "ProtectHome=true", "-p", "PrivateTmp=true", "-p", "NoNewPrivileges=true",
             "-p", "Environment=PATH=/opt/xyzw-node/bin:/usr/bin:/bin",
             "-p", "Environment=npm_config_cache=/var/lib/xyzw-build/npm",
             "/opt/xyzw-node/bin/npm", "ci", "--omit=dev", "--no-audit", "--no-fund",
             "--fetch-retries=1", "--fetch-timeout=30000"], log=log)
    finally:
        subprocess.run(["systemctl", "stop", unit], check=False, timeout=30,
                       stdout=log, stderr=subprocess.STDOUT if log else None)
        state = subprocess.run(["systemctl", "is-active", unit], check=False, timeout=10,
                               stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        if state.stdout.strip() in {"active", "activating", "deactivating", "reloading"}:
            raise RuntimeError("build unit did not terminate; staging will not be published")


def require_recovered(operations):
    marker = operations / "recovery-required.json"
    if marker.exists():
        raise RuntimeError("manual recovery required before any retry; inspect " + str(marker))


def ownership(root, user, group):
    uid, gid = pwd.getpwnam(user).pw_uid, grp.getgrnam(group).gr_gid
    os.chown(root, uid, gid, follow_symlinks=False)
    root.chmod(0o755)
    for directory, folders, files in os.walk(root, followlinks=False):
        for name in folders + files:
            path = Path(directory) / name
            os.chown(path, uid, gid, follow_symlinks=False)
            if not path.is_symlink():
                path.chmod(0o755 if path.is_dir() or path.stat().st_mode & 0o111 else 0o644)


def publish(payload):
    base = Path("/srv/xyzw")
    operations = base / "operations"
    operations.mkdir(mode=0o700, exist_ok=True)
    with (operations / "deploy.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        require_recovered(operations)
        if not healthy():
            raise RuntimeError("existing API must be healthy before automatic deployment")
        staging = Path(tempfile.mkdtemp(prefix=".incoming-", dir=base / "app/releases"))
        installed = False
        try:
            sha = extract_release(payload, staging)
            if (Path("/etc/xyzw/release.json").exists()
                    and json.loads(Path("/etc/xyzw/release.json").read_text())["sha"] == sha
                    and healthy()):
                print(json.dumps({"status": "already-deployed", "sha": sha}))
                return
            identifier = sha[:12] + "-" + time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())
            app_release = base / "app/releases" / identifier
            web_release = base / "web/releases" / identifier
            if app_release.exists() or web_release.exists():
                raise RuntimeError("release already exists")
            staging.chmod(0o755)
            ownership(staging, "xyzw-build", "xyzw-build")
            with (operations / (identifier + "-install.log")).open("x") as log:
                install_dependencies(staging, log)
            validate_installed_tree(staging)
            ownership(staging, "root", "root")
            os.rename(staging, app_release)
            installed = True
            copy_static_tree(app_release / "apps/web/dist", web_release)
            old_app = (base / "app/current").resolve(strict=True)
            old_web = (base / "web/current").resolve(strict=True)
            migrations_changed = migration_digest(old_app) != migration_digest(app_release)
            # Keep prior hashed assets available to still-open old clients.
            old_assets = old_web / "assets"
            if old_assets.is_dir():
                for file in old_assets.iterdir():
                    if file.is_file() and re.fullmatch(r"[^/]+-[A-Za-z0-9_-]{8}\.(?:js|css)", file.name):
                        destination = web_release / "assets" / file.name
                        if not destination.exists():
                            shutil.copy2(file, destination)
            backup = base / "backups" / (identifier + ".sqlite")
            backup.parent.mkdir(mode=0o700, exist_ok=True)
            run(["systemctl", "stop", "xyzw-api.service"], timeout=60)
            switched = False
            try:
                if (base / "data/xyzw.sqlite").exists():
                    with sqlite3.connect(base / "data/xyzw.sqlite") as source, sqlite3.connect(backup) as destination:
                        source.backup(destination)
                    backup.chmod(0o600)
                if migrations_changed:
                    marker = {"failedApp": str(app_release), "lastGoodApp": str(old_app),
                              "lastGoodWeb": str(old_web), "databaseBackup": str(backup), "sha": sha}
                    marker_path = operations / "recovery-required.json"
                    marker_path.write_text(json.dumps(marker, indent=2) + "\n")
                    marker_path.chmod(0o600)
                atomic_link(app_release, base / "app/current")
                switched = True
                run(["systemctl", "start", "xyzw-api.service"], timeout=60)
                await_health()
                atomic_link(web_release, base / "web/current")
                record = {"sha": sha, "release": identifier, "previousApp": str(old_app),
                          "previousWeb": str(old_web), "databaseBackup": str(backup),
                          "migrationsChanged": migrations_changed}
                record_path = Path("/etc/xyzw/release.json")
                next_record = record_path.with_suffix(".next")
                next_record.write_text(json.dumps(record, indent=2) + "\n")
                next_record.chmod(0o644)
                os.replace(next_record, record_path)
                (operations / "recovery-required.json").unlink(missing_ok=True)
                print(json.dumps({"status": "deployed", **record}))
            except Exception:
                run(["systemctl", "stop", "xyzw-api.service"], timeout=60)
                if not switched or not migrations_changed:
                    atomic_link(old_app, base / "app/current")
                    atomic_link(old_web, base / "web/current")
                    run(["systemctl", "start", "xyzw-api.service"], timeout=60)
                    if not switched:
                        (operations / "recovery-required.json").unlink(missing_ok=True)
                    print("ROLLED BACK application; migration files were unchanged", file=sys.stderr)
                else:
                    print("API STOPPED: migration changed; preserve backup for manual DB recovery: " + str(backup), file=sys.stderr)
                raise
        finally:
            if not installed and staging.exists():
                shutil.rmtree(staging)


if __name__ == "__main__":
    os.umask(0o022)
    if os.geteuid() != 0 or len(sys.argv) != 1:
        sys.exit("Only the installed fixed root command may receive a deployment")
    try:
        publish(sys.stdin.buffer.read(MAX_ARCHIVE + 1))
    except Exception as error:
        print("DEPLOY FAILED: " + str(error), file=sys.stderr)
        sys.exit(1)
