import json
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from apps.directory.services import DirectoryError, import_objects


class Command(BaseCommand):
    help = 'Загружает карточки объектов из JSON {"objects": [{"id","idType","sector","category","name","region"}]}'

    def add_arguments(self, parser):
        parser.add_argument("path", type=Path)

    def handle(self, *args, path: Path, **options):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            created, updated = import_objects(data.get("objects", []) if isinstance(data, dict) else data)
        except (OSError, json.JSONDecodeError, DirectoryError) as exc:
            raise CommandError(str(exc)) from exc
        self.stdout.write(f"Справочник объектов: создано {created}, обновлено {updated}")
