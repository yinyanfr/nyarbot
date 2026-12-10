import hashlib
import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location(
    "install_kohaku", Path(__file__).with_name("install-kohaku.py")
)
installer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(installer)


class InstallKohakuTests(unittest.TestCase):
    def test_verified_manual_install_and_idempotence(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / "manual.aivmx"
            source.write_bytes(b"model")
            with patch.object(installer, "SHA256", hashlib.sha256(b"model").hexdigest()):
                target = installer.install(root / "Models", source)
                self.assertEqual(target.read_bytes(), b"model")
                self.assertEqual(installer.install(root / "Models", source), target)
                self.assertEqual(list((root / "Models").glob("*.partial")), [])

    def test_mismatch_cleanup_and_no_overwrite(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / "manual.aivmx"
            source.write_bytes(b"wrong")
            with self.assertRaises(ValueError):
                installer.install(root / "Models", source)
            self.assertEqual(list((root / "Models").iterdir()), [])
            target = root / "Models" / f"{installer.MODEL_UUID}.aivmx"
            target.write_bytes(b"keep")
            with self.assertRaises(ValueError):
                installer.install(root / "Models", source)
            self.assertEqual(target.read_bytes(), b"keep")

    def test_download_and_size_limit(self):
        import io

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            with patch.object(installer.urllib.request, "urlopen", return_value=io.BytesIO(b"model")) as download:
                with patch.object(installer, "SHA256", hashlib.sha256(b"model").hexdigest()):
                    self.assertEqual(installer.install(root).read_bytes(), b"model")
                download.assert_called_once_with(installer.URL, timeout=60)
            other = root / "too-big"
            with patch.object(installer, "MAX_BYTES", 1):
                with patch.object(installer.urllib.request, "urlopen", return_value=io.BytesIO(b"model")):
                    with self.assertRaises(ValueError):
                        installer.install(other)
            self.assertEqual(list(other.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
