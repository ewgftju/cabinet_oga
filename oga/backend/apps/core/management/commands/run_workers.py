"""Фоновые циклы модуля в одном процессе: каждая команда manage.py — в своём потоке, Django в памяти один раз
(вместо отдельного контейнера с полным Django на каждый цикл).

    python manage.py run_workers "deliver_notifications" "oga_sync --interval 60"

Упавшая или завершившаяся команда перезапускается через RESTART_DELAY секунд. Пустые строки пропускаются:
так compose включает цикл по переменной — "${SUR_API_URL:+sync_sur --watch}".
"""

import logging
import shlex
import threading
import time

from django.core.management import BaseCommand, CommandError, call_command, get_commands
from django.db import connections

logger = logging.getLogger(__name__)
RESTART_DELAY = 30


class Command(BaseCommand):
    help = "Запускает фоновые циклы модуля в потоках одного процесса"

    def add_arguments(self, parser):
        parser.add_argument("commands", nargs="+", help='Команда с аргументами одной строкой: "oga_sync --interval 60"')

    def handle(self, *args, **options):
        lines = [line for line in options["commands"] if line.strip()]
        if not lines:
            raise CommandError("Не задано ни одного цикла.")
        unknown = [line.split()[0] for line in lines if line.split()[0] not in get_commands()]
        if unknown:
            raise CommandError(f"Нет таких команд: {', '.join(unknown)}")
        threads = [
            threading.Thread(target=supervise, args=(line,), name=line.split()[0], daemon=True) for line in lines
        ]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()


def supervise(line: str) -> None:
    name, *argv = shlex.split(line)
    while True:
        try:
            call_command(name, *argv)
            logger.warning("Цикл %s завершился, перезапуск через %s с", name, RESTART_DELAY)
        except (Exception, SystemExit):  # noqa: BLE001  остальные циклы и этот после паузы должны работать дальше
            logger.exception("Цикл %s упал, перезапуск через %s с", name, RESTART_DELAY)
        finally:
            connections.close_all()  # соединения этого потока: база могла перезапуститься
        time.sleep(RESTART_DELAY)
