from django.db import transaction

from apps.cabinet import catalog

from .models import IdType, SaqObject


class DirectoryError(ValueError):
    pass


def clean_entry(entry: dict) -> dict:
    """Проверяет одну запись справочника в формате {"id","idType","sector","category","name","region"}."""
    if not isinstance(entry, dict):
        raise DirectoryError("Запись справочника должна быть объектом.")
    object_id = str(entry.get("id", ""))
    sector = entry.get("sector")
    category = entry.get("category") or ""
    name = (entry.get("name") or "").strip()
    id_type = entry.get("idType", IdType.BIN)
    if not (len(object_id) == 12 and object_id.isdigit()):
        raise DirectoryError(f"{object_id!r}: БИН или ИИН — 12 цифр.")
    if sector not in catalog.SECTORS or id_type not in IdType.values or not name:
        raise DirectoryError(f"{object_id}: проверьте сектор, тип идентификатора и наименование.")
    if sector == "private" and category not in catalog.PROFESSIONS:
        raise DirectoryError(f"{object_id}: для частного сектора нужна категория из справочника профконтроля.")
    if sector != "private" and category:
        raise DirectoryError(f"{object_id}: категория профконтроля задаётся только частному сектору.")
    return {
        "id": object_id,
        "id_type": id_type,
        "sector": sector,
        "category": category,
        "name": name[:500],
        "region": (entry.get("region") or "")[:255],
    }


def import_objects(entries: list[dict]) -> tuple[int, int]:
    """Создаёт и обновляет карточки. Существующие дела сохраняют направление и категорию поступления."""
    cleaned = [clean_entry(entry) for entry in entries]
    ids = [entry["id"] for entry in cleaned]
    if len(set(ids)) != len(ids):
        raise DirectoryError("В справочнике повторяется БИН/ИИН.")
    created = updated = 0
    with transaction.atomic():
        for entry in cleaned:
            _, was_created = SaqObject.objects.update_or_create(id=entry.pop("id"), defaults=entry)
            created += was_created
            updated += not was_created
    return created, updated
