from urllib.parse import quote

from django.http import FileResponse


def file_response(field, filename: str, content_type: str, *, download: bool) -> FileResponse:
    """Отдаёт сохранённые байты как есть: в просмотре и при скачивании — один и тот же файл."""
    response = FileResponse(field.open("rb"), content_type=content_type)
    disposition = "attachment" if download else "inline"
    response["Content-Disposition"] = f"{disposition}; filename*=UTF-8''{quote(filename, safe='')}"
    response["Cache-Control"] = "private, no-store"
    response["X-Content-Type-Options"] = "nosniff"
    return response
