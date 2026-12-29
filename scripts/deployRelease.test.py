"""Safety tests for the fixed server-side XYZW installer; no SSH/root required."""
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest
import gzip
import subprocess
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("deployRelease", Path(__file__).with_name("deployRelease.py"))
deploy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deploy)
SHA = "a" * 40

def bundle(extra=None, manifest=None):
    files = {"release.json": json.dumps(manifest or {"sha": SHA}).encode()}
    for path in deploy.REQUIRED:
        files[path] = b"{}" if path.endswith(".json") else b"compiled"
    files.update(extra or {})
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode="w:gz") as archive:
        for name, value in files.items():
            entry = tarfile.TarInfo(name)
            if isinstance(value, tarfile.TarInfo):
                archive.addfile(value)
            else:
                entry.size = len(value)
                archive.addfile(entry, io.BytesIO(value))
    return out.getvalue()

class ArchiveTests(unittest.TestCase):
    def test_valid_release_extracts_only_regular_files(self):
        payload = bundle({"apps/api/src/db/migrations/0000_auth.sql": b"sql"})
        with tempfile.TemporaryDirectory() as tmp:
            sha = deploy.extract_release(payload, Path(tmp))
            self.assertEqual(sha, SHA)
            self.assertEqual((Path(tmp)/"apps/api/dist/index.js").read_bytes(), b"compiled")

    def test_private_and_traversal_paths_rejected(self):
        for path in ["../escape", "/etc/passwd", "apps/../../escape", "./package.json", "apps/api/.env", "apps/api/data/xyzw.sqlite", "node_modules/x", "data/x", "deploy/build/key", "random/key", "apps/web/dist/.env", "apps/api/dist/../secret"]:
            with self.subTest(path=path), tempfile.TemporaryDirectory() as tmp:
                with self.assertRaises(ValueError):
                    deploy.extract_release(bundle({path:b"bad"}), Path(tmp))
                self.assertEqual(list(Path(tmp).iterdir()), [])

    def test_links_devices_and_duplicate_paths_rejected(self):
        for kind in [tarfile.SYMTYPE, tarfile.LNKTYPE, tarfile.CHRTYPE, tarfile.FIFOTYPE]:
            entry = tarfile.TarInfo("apps/api/dist/link")
            entry.type = kind
            entry.linkname = "/etc/xyzw/api.env"
            with self.subTest(kind=kind), tempfile.TemporaryDirectory() as tmp:
                with self.assertRaises(ValueError):
                    deploy.extract_release(bundle({entry.name:entry}),Path(tmp))
        out = io.BytesIO()
        with tarfile.open(fileobj=out, mode="w:gz") as archive:
            for _ in range(2):
                entry=tarfile.TarInfo("release.json"); entry.size=2
                archive.addfile(entry,io.BytesIO(b"{}"))
        with tempfile.TemporaryDirectory() as tmp, self.assertRaises(ValueError):
            deploy.extract_release(out.getvalue(),Path(tmp))

    def test_manifest_sha_required_files_and_budget_rejected(self):
        for manifest in [{"sha":"../../x"},{"sha":"A"*40},{"sha":SHA,"extra":1}]:
            with self.subTest(manifest=manifest), tempfile.TemporaryDirectory() as tmp, self.assertRaises(ValueError):
                deploy.extract_release(bundle(manifest=manifest),Path(tmp))
        with tempfile.TemporaryDirectory() as tmp, self.assertRaises(ValueError):
            deploy.extract_release(bundle(),Path(tmp),max_bytes=10)
        out=io.BytesIO()
        with tarfile.open(fileobj=out,mode="w:gz") as archive:
            entry=tarfile.TarInfo("release.json"); data=json.dumps({"sha":SHA}).encode(); entry.size=len(data)
            archive.addfile(entry,io.BytesIO(data))
        with tempfile.TemporaryDirectory() as tmp,self.assertRaises(ValueError):
            deploy.extract_release(out.getvalue(),Path(tmp))

    def test_migration_digest_detects_changes_and_deletions(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); path=root/"apps/api/src/db/migrations/0000_auth.sql"
            path.parent.mkdir(parents=True); path.write_bytes(b"old")
            old=deploy.migration_digest(root)
            self.assertEqual(old,deploy.migration_digest(root))
            path.write_bytes(b"new"); self.assertNotEqual(old,deploy.migration_digest(root))
            path.unlink(); self.assertNotEqual(old,deploy.migration_digest(root))

    def test_postinstall_rejects_symlinks_before_root_copies_public_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); public=root/"apps/web/dist"; public.mkdir(parents=True)
            (public/"leak").symlink_to("/etc/xyzw/api.env")
            with self.assertRaises(ValueError): deploy.validate_installed_tree(root)
            (public/"leak").unlink()
            modules=root/"node_modules"; modules.mkdir()
            (modules/"workspace").symlink_to("../packages/shared")
            deploy.validate_installed_tree(root)
            modules.rename(root/"safe_modules")
            (root/"node_modules").symlink_to("/etc")
            with self.assertRaises(ValueError): deploy.validate_installed_tree(root)

    def test_static_node_modules_cannot_hide_a_link_or_device(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); hidden=root/"apps/web/dist/assets/node_modules"; hidden.mkdir(parents=True)
            (hidden/"leak").symlink_to("/dev/zero")
            with self.assertRaises(ValueError): deploy.validate_installed_tree(root)
            with self.assertRaises(ValueError): deploy.copy_static_tree(root/"apps/web/dist",root/"site")

    def test_gzip_budget_applies_before_tar_extended_headers_are_parsed(self):
        payload=gzip.compress(b"x"*65536)
        with tempfile.TemporaryDirectory() as tmp, patch.object(deploy.tarfile,"open") as parser:
            with self.assertRaises(ValueError): deploy.extract_release(payload,Path(tmp),max_tar_bytes=4096)
            parser.assert_not_called()

    def test_build_timeout_stops_its_entire_systemd_unit(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(deploy,"run",side_effect=subprocess.TimeoutExpired("systemd-run",600)) as invoke, patch.object(deploy.subprocess,"run") as cleanup:
            cleanup.return_value=subprocess.CompletedProcess([],3,stdout="inactive\n")
            with self.assertRaises(subprocess.TimeoutExpired): deploy.install_dependencies(Path(tmp),None)
            args=invoke.call_args.args[0]
            self.assertIn("RuntimeMaxSec=540",args)
            self.assertIn("KillMode=control-group",args)
            self.assertTrue(any(call.args[0][:2]==["systemctl","stop"] for call in cleanup.call_args_list))

    def test_migration_failure_marker_blocks_every_subsequent_retry(self):
        with tempfile.TemporaryDirectory() as tmp:
            operations=Path(tmp)
            original={"lastGoodApp":"old", "databaseBackup":"backup"}
            (operations/"recovery-required.json").write_text(json.dumps(original))
            for _ in range(2):
                with self.assertRaises(RuntimeError): deploy.require_recovered(operations)
            self.assertEqual(json.loads((operations/"recovery-required.json").read_text()),original)

    def test_atomic_link_does_not_touch_other_service_paths(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); (root/"old").mkdir(); (root/"new").mkdir()
            current=root/"current"; current.symlink_to(root/"old",target_is_directory=True)
            deploy.atomic_link(root/"new",current)
            self.assertEqual(current.resolve(),(root/"new").resolve())
            self.assertEqual(sorted(p.name for p in root.iterdir()),["current","new","old"])

if __name__ == "__main__":
    unittest.main()
