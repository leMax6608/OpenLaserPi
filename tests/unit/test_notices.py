"""Keep the legal bundle complete and unrelated developer files private."""

import importlib
from pathlib import Path

import pytest


@pytest.fixture
def notices(tmp_path, monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[2] / "scripts"))
    library = importlib.import_module("setup_sources")
    monkeypatch.setattr(library, "LICENSES", tmp_path.resolve())
    for name in library.NOTICES:
        (tmp_path / name).write_text(name, encoding="utf-8")
    return library


def test_only_project_approved_files(notices, tmp_path):
    (tmp_path / ".DS_Store").write_text("extra")
    (tmp_path / "private.txt").write_text("extra")
    assert {p.name for p in notices.notice_files()} == {
        "GPL-3.0-only.txt",
        "LGPL-3.0-only.txt",
        "README.md",
        "sources.json",
    }


def test_missing_or_symlinked_notice_rejected(notices, tmp_path):
    file = tmp_path / "README.md"
    file.unlink()
    with pytest.raises(ValueError, match="README"):
        notices.notice_files()
    file.symlink_to(tmp_path / "sources.json")
    with pytest.raises(ValueError, match="README"):
        notices.notice_files()
