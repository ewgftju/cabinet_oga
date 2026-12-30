"""Assemble an unsigned demonstration letter from the public XML template."""
import io
import re
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

TEMPLATE = Path(__file__).resolve().parent / "assets" / "execution"
MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
ADDRESSEE = "Қазақстан Республикасының Қаржы министрлігінің Ішкі мемлекеттік аудит жөніндегі апелляция департаменті"
BLANK = "________"
NOT_XML = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]")  # такие знаки Word не открывает


def _run(value: str) -> str:
    lines = escape(NOT_XML.sub("", value.replace("\r\n", "\n"))).split("\n")
    return '</w:t><w:br/><w:t xml:space="preserve">'.join(lines)


def execution(*, body: str, position: str, leader: str, organization: str, executor: str) -> bytes:
    """Неподписанный ответ: вместо номера и даты — «________»; телефона представителя у кабинета нет — «—»."""
    values = {
        "date": BLANK, "number": BLANK, "recipient": ADDRESSEE, "body": body,
        "position": ", ".join(filter(None, (position, organization))), "signer": leader,
        "executor": executor or "—", "phone": "—",
    }
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as target:
        target.write(TEMPLATE / "content-types.xml", "[Content_Types].xml")
        target.write(TEMPLATE / "rels.xml", "_rels/.rels")
        template = (TEMPLATE / "document.xml").read_text(encoding="utf-8")
        text = re.sub(r"\{(\w+)\}", lambda m: _run(values[m[1]]) if m[1] in values else m[0], template)
        target.writestr("word/document.xml", text.encode("utf-8"))
    return out.getvalue()
