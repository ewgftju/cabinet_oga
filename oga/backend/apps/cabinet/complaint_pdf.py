"""Подписанный оригинал жалобы в PDF: печатная форма по макетам постановки (рисунки 1 и 2) на языке жалобы."""
from datetime import datetime
from io import BytesIO
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table

FONTS = Path(__file__).parent / "fonts"


def _code(point: dict) -> str:
    return f" · {point['code']}" if point["code"] else ""


TEXT = {
    "ru": {
        "to": "Жалоба Апелляционной комиссии при уполномоченном органе по внутреннему государственному аудиту "
              "и финансовому контролю",
        "title": lambda number, day: f"Жалоба № {number} от {day}",
        "ref": lambda number, day: f"№ {number} от {day}",
        "subject": {"result-act": "На акт о результатах профилактического контроля",
                    "prescription": "На предписание об устранении нарушений"},
        "subject_first": True,
        "related": "Связанный акт о результатах профилактического контроля",
        "applicant": "Фамилия, имя, отчество (если оно указано в документе, удостоверяющем личность), "
                     "индивидуальный идентификационный номер (при его наличии), почтовый адрес физического лица "
                     "либо наименование, почтовый адрес, бизнес-идентификационный номер юридического лица "
                     "(при его наличии).",
        "id": {"bin": "БИН", "iin": "ИИН"},
        "address": "Почтовый адрес",
        "recipient": "Наименование административного органа, должностного лица, которым подаётся обращение",
        "commission": "Апелляционная комиссия при уполномоченном органе по внутреннему государственному аудиту "
                      "и финансовому контролю",
        "issuer": "Наименование органа, проводившего профилактический контроль",
        "grounds": "Суть обращения",
        "point": {"violation": lambda p: f"Нарушение № {p['number']} · п. 6 акта" + _code(p),
                  "act-point": lambda p: f"Пункт {p['number']} акта",
                  "prescription-point": lambda p: f"Пункт {p['number']} предписания"},
        "files": "Документы, подтверждающие суть обращения",
        "other": "Иные сведения",
        "signed": lambda who, when: f"Подписано ЭЦП: {who}, {when}",
    },
    "kk": {
        "to": "Ішкі мемлекеттік аудит және қаржылық бақылау жөніндегі уәкілетті органның жанындағы "
              "апелляциялық комиссияға",
        "title": lambda number, day: f"{day} № {number} шағым",
        "ref": lambda number, day: f"{day} № {number}",
        "subject": {"result-act": "Профилактикалық бақылау нәтижелері туралы актіге",
                    "prescription": "Бұзушылықтарды жою туралы нұсқамаға"},
        "subject_first": False,
        "related": "Профилактикалық бақылау нәтижелері туралы байланысты акт",
        "applicant": "Жеке тұлғаның тегі, аты, әкесінің аты (егер ол жеке басты куәландыратын құжатта көрсетілсе), "
                     "жеке сәйкестендіру нөмірі (ол болған кезде), пошталық мекенжайы не заңды тұлғаның атауы, "
                     "пошталық мекенжайы, бизнес-сәйкестендіру нөмірі (ол болған кезде).",
        "id": {"bin": "БСН", "iin": "ЖСН"},
        "address": "Пошталық мекенжайы",
        "recipient": "Өтініш берілетін әкімшілік органның, лауазымды адамның атауы",
        "commission": "Ішкі мемлекеттік аудит және қаржылық бақылау жөніндегі уәкілетті органның жанындағы "
                      "апелляциялық комиссия",
        "issuer": "Профилактикалық бақылауды жүргізген органның атауы",
        "grounds": "Өтініштің мәні",
        "point": {"violation": lambda p: f"№ {p['number']} бұзушылық · актінің 6-тармағы" + _code(p),
                  "act-point": lambda p: f"Актінің {p['number']}-тармағы",
                  "prescription-point": lambda p: f"Нұсқаманың {p['number']}-тармағы"},
        "files": "Өтініштің мәнін растайтын құжаттар",
        "other": "Өзге де мәліметтер",
        "signed": lambda who, when: f"ЭЦҚ қойылды: {who}, {when}",
    },
}


def _fonts() -> None:
    if "SaqSerif" not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(TTFont("SaqSerif", FONTS / "LiberationSerif-Regular.ttf"))
        pdfmetrics.registerFont(TTFont("SaqSerif-Bold", FONTS / "LiberationSerif-Bold.ttf"))


def _dmy(value: str | None) -> str:
    return datetime.fromisoformat(value).strftime("%d.%m.%Y") if value else "________"


def _para(text: str, style) -> Paragraph:
    return Paragraph(escape(text).replace("\n", "<br/>"), style)


def build(content: dict, *, signer: str, signed_at: datetime, number: str = "", filed_on: str | None = None) -> bytes:
    """PDF жалобы по снимку content. Номер и дата до присвоения — незаполненные реквизиты."""
    _fonts()
    t = TEXT[content["lang"]]
    base = ParagraphStyle("base", fontName="SaqSerif", fontSize=12, leading=16, alignment=TA_JUSTIFY)
    bold = ParagraphStyle("bold", parent=base, fontName="SaqSerif-Bold")
    center = ParagraphStyle("center", parent=bold, alignment=TA_CENTER)
    head = ParagraphStyle("head", parent=center, fontSize=14, leading=18)
    target, applicant = content["target"], content["applicant"]
    ref = t["ref"](target["number"], _dmy(target["issuedOn"]))
    subject = t["subject"][target["kind"]]
    flow = [
        _para(t["to"], center), Spacer(1, 8),
        _para(t["title"](number or "________", _dmy(filed_on)), head),
        _para(f"{subject} {ref}" if t["subject_first"] else f"{ref} {subject}", center),
    ]
    related = target.get("relatedAct")
    if related:
        flow.append(_para(f"{t['related']} {t['ref'](related['number'], _dmy(related.get('issuedOn')))}", center))
    flow += [
        Spacer(1, 10), _para(f"1. {t['applicant']}", bold),
        _para(f"{applicant['name']}, {t['id'][applicant['idType']]}: {applicant['id']}, "
              f"{t['address']}: {content['postalAddress'] or '—'}", base),
        Spacer(1, 6), _para(f"2. {t['recipient']}", bold), _para(t["commission"], base),
        Spacer(1, 6), _para(f"3. {t['issuer']}", bold), _para(target["issuer"], base),
        Spacer(1, 6), _para(f"4. {t['grounds']}", bold),
    ]
    for ground in content["grounds"]:
        point = ground["point"]
        label = t["point"][point["kind"]](point) + (f" — {point['title']}" if point["title"] else "")
        flow += [Spacer(1, 4), _para(label, bold), _para(ground["circumstances"] or "—", base),
                 _para(f"{t['files']}:", bold)]
        flow += [_para(f"– {a['filename']}", base) for a in ground["attachments"]] or [_para("—", base)]
    if content["other"].strip():
        flow += [Spacer(1, 6), _para(f"5. {t['other']}", bold), _para(content["other"], base)]
    signature = Table([[_para(content["leaderPosition"], bold), _para(content["leader"], bold)]],
                      colWidths=[85 * mm, 85 * mm])
    flow += [Spacer(1, 18), signature, Spacer(1, 6),
             _para(t["signed"](signer, signed_at.strftime("%d.%m.%Y %H:%M")), base)]
    buffer = BytesIO()
    SimpleDocTemplate(buffer, pagesize=A4, leftMargin=25 * mm, rightMargin=15 * mm, topMargin=20 * mm,
                      bottomMargin=20 * mm, title=t["title"](number or "", _dmy(filed_on))).build(flow)
    return buffer.getvalue()
