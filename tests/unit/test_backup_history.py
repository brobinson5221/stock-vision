# ruff: noqa: INP001, S101 -- Offline checks for the owner's backup script.
"""Check the backup file and the restore statement without a database."""

import gzip
import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import backup_history


def fake(sql):
    if "pg_class" in sql:
        return [{"name": "news", "columns": "symbol, items", "by_day": False}]
    return [{"count": 1, "data": '[{"symbol":"AAA","items":[]}]'}]


def test_save_writes_every_table_to_a_new_file(tmp_path):
    path, counts = backup_history.save(fake, tmp_path / "backups")

    assert counts == {"news": 1}
    with gzip.open(path, "rt", encoding="utf-8") as saved:
        assert json.loads(saved.readline())["table"] == "news"
    assert not list(path.parent.glob("*.partial"))


def test_save_refuses_a_folder_in_a_git_checkout(tmp_path):
    (tmp_path / ".git").mkdir()

    with pytest.raises(ValueError, match="outside any Git checkout"):
        backup_history.save(fake, tmp_path / "backups")
    assert not (tmp_path / "backups").exists()


def test_a_failed_read_leaves_no_backup(tmp_path):
    def broken(sql):
        if "pg_class" in sql:
            return fake(sql)
        raise RuntimeError

    with pytest.raises(RuntimeError):
        backup_history.save(broken, tmp_path)
    assert not list(tmp_path.glob("*.gz"))


def test_restore_statement_only_adds_and_escapes_text():
    statement = backup_history.insert_missing(
        {"table": "news", "columns": "symbol, items", "data": '["it\'s"]'},
    )

    assert "it''s" in statement
    assert "on conflict do nothing" in statement
    assert " update " not in statement.lower()
    assert "delete " not in statement.lower()


def test_restore_refuses_names_that_are_not_names():
    with pytest.raises(ValueError, match="not a history backup"):
        backup_history.insert_missing({"table": "news; drop", "columns": "a", "data": "[]"})


def test_save_tries_again_while_the_network_comes_back(tmp_path):
    calls = []

    def flaky(sql):
        calls.append(sql)
        if len(calls) == 1:
            raise RuntimeError
        return fake(sql)

    _, counts = backup_history.save_with_retry(flaky, tmp_path, wait=0)

    assert counts == {"news": 1}
