"""run_workers: циклы модуля в потоках одного процесса; упавший цикл перезапускается,
неизвестная команда — ошибка запуска."""

import pytest
from django.core.management import CommandError, call_command

from apps.core.management.commands import run_workers


class Stop(Exception):
    pass


def test_failed_loop_restarts_with_its_arguments(monkeypatch):
    calls, sleeps = [], []

    def fake_call(name, *argv):
        calls.append((name, argv))
        if len(calls) == 1:
            raise RuntimeError("boom")

    def fake_sleep(seconds):
        sleeps.append(seconds)
        if len(sleeps) == 2:
            raise Stop

    monkeypatch.setattr(run_workers, "call_command", fake_call)
    monkeypatch.setattr(run_workers.time, "sleep", fake_sleep)
    with pytest.raises(Stop):
        run_workers.supervise("oga_sync --interval 60")
    assert calls == [("oga_sync", ("--interval", "60"))] * 2
    assert sleeps == [run_workers.RESTART_DELAY] * 2


def test_unknown_or_empty_command_fails_at_start():
    with pytest.raises(CommandError, match="no_such_loop"):
        call_command("run_workers", "deliver_notifications", "no_such_loop --watch")
    with pytest.raises(CommandError):
        call_command("run_workers", "", " ")
