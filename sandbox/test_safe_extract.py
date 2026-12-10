"""Regression tests for bounded archive extraction."""
import importlib.util
import io
from pathlib import Path
import stat
import tarfile
import tempfile
import unittest
import zipfile

spec = importlib.util.spec_from_file_location(
    "safe_extract", Path(__file__).with_name("safe-extract.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ExtractionTests(unittest.TestCase):
    def test_zip_and_tar(self):
        with tempfile.TemporaryDirectory() as directory:
            for extension in ("zip", "tar"):
                path = Path(directory, "input." + extension)
                if extension == "zip":
                    with zipfile.ZipFile(path, "w") as archive:
                        archive.writestr("folder/data.txt", b"hello")
                else:
                    with tarfile.open(path, "w") as archive:
                        info = tarfile.TarInfo("folder/data.txt")
                        info.size = 5
                        archive.addfile(info, io.BytesIO(b"hello"))
                output = module.extract(path, directory)
                self.assertEqual((output / "folder/data.txt").read_bytes(), b"hello")

    def test_tar_root_directory_markers(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory, "input.tar.gz")
            for name in (".", "./"):
                with self.subTest(name=name):
                    with tarfile.open(path, "w:gz") as archive:
                        root = tarfile.TarInfo(name)
                        root.type = tarfile.DIRTYPE
                        archive.addfile(root)
                        info = tarfile.TarInfo("./folder/data.txt")
                        info.size = 5
                        archive.addfile(info, io.BytesIO(b"hello"))
                    output = module.extract(path, directory)
                    self.assertEqual((output / "folder/data.txt").read_bytes(), b"hello")
            for name in (".", "./", ""):
                with self.subTest(invalid_file=name):
                    with tarfile.open(path, "w:gz") as archive:
                        archive.addfile(tarfile.TarInfo(name))
                    with self.assertRaises(ValueError):
                        module.extract(path, directory)

    def test_rejects_dangerous_paths_and_symlinks_and_cleans_output(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory, "input.zip")
            for name in ("../escape", "/absolute", "a/../../escape", "C:/file", "a\\b", "a\x01b"):
                with zipfile.ZipFile(path, "w") as archive:
                    archive.writestr(name, "bad")
                with self.assertRaises(ValueError):
                    module.extract(path, directory)
                self.assertEqual(list(Path(directory).glob("extracted-*")), [])
            with zipfile.ZipFile(path, "w") as archive:
                link = zipfile.ZipInfo("link")
                link.external_attr = (stat.S_IFLNK | 0o777) << 16
                archive.writestr(link, "/outside")
            with self.assertRaises(ValueError):
                module.extract(path, directory)
            path = Path(directory, "input.tar")
            for kind in (tarfile.SYMTYPE, tarfile.LNKTYPE, tarfile.FIFOTYPE):
                with tarfile.open(path, "w") as archive:
                    info = tarfile.TarInfo("link")
                    info.type = kind
                    info.linkname = "/outside"
                    archive.addfile(info)
                with self.assertRaises(ValueError):
                    module.extract(path, directory)

    def test_size_count_and_duplicate_limits(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory, "input.zip")
            original = module.MAX_FILE_BYTES, module.MAX_TOTAL_BYTES, module.MAX_FILES
            module.MAX_FILE_BYTES, module.MAX_TOTAL_BYTES, module.MAX_FILES = 4, 6, 2
            try:
                for entries in (
                    [("large", "12345")],
                    [("one", "1234"), ("two", "1234")],
                    [("one", ""), ("two", ""), ("three", "")],
                    [("same", "1"), ("same", "2")],
                ):
                    with zipfile.ZipFile(path, "w") as archive:
                        for name, value in entries:
                            archive.writestr(name, value)
                    with self.assertRaises((ValueError, FileExistsError)):
                        module.extract(path, directory)
                    self.assertEqual(list(Path(directory).glob("extracted-*")), [])
            finally:
                module.MAX_FILE_BYTES, module.MAX_TOTAL_BYTES, module.MAX_FILES = original


if __name__ == "__main__":
    unittest.main()
