"""Справочники кабинета на русском и казахском: модули-источники SAQ, секторы, категории профконтроля,
виды направляемых документов, действия объекта и статусы."""

SECTORS = {
    "state": {"ru": "Государственный сектор", "kk": "Мемлекеттік сектор"},
    "quasi": {"ru": "Квазигосударственный сектор", "kk": "Квазимемлекеттік сектор"},
    "private": {"ru": "Частный сектор", "kk": "Жеке сектор"},
}

# Коды категорий — как в справочнике профконтроля
PROFESSIONS = {
    "АО": {"ru": "Аудиторская организация", "kk": "Аудиторлық ұйым"},
    "ПАО": {"ru": "Профессиональная аудиторская организация", "kk": "Кәсіби аудиторлық ұйым"},
    "ОПИ": {"ru": "Организация публичного интереса", "kk": "Қоғамдық мүдделі ұйым"},
    "ПОБ": {"ru": "Профессиональная организация бухгалтеров", "kk": "Бухгалтерлердің кәсіби ұйымы"},
    "ОПСБ": {
        "ru": "Организация по профессиональной сертификации бухгалтеров",
        "kk": "Бухгалтерлерді кәсіби сертификаттау жөніндегі ұйым",
    },
    "ПО": {"ru": "Палата оценщиков", "kk": "Бағалаушылар палатасы"},
    "ОЦ": {"ru": "Оценщик", "kk": "Бағалаушы"},
}

# Любой модуль может направить документ, вид которого не входит в матрицу: название передаёт источник
OTHER = "other"
OTHER_TITLE = {"ru": "Иной документ", "kk": "Өзге құжат"}

# ЭВГА и СВА: таблица 3 постановки кабинета и итоговые документы ЭВГА
AUDIT_KINDS = {
    "instruction": {"ru": "Поручение", "kk": "Тапсырма"},
    "additional": {"ru": "Дополнительное поручение", "kk": "Қосымша тапсырма"},
    "request": {"ru": "Требование", "kk": "Талап"},
    "report": {"ru": "Аудиторский отчёт", "kk": "Аудиторлық есеп"},
    "conclusion": {"ru": "Аудиторское заключение", "kk": "Аудиторлық қорытынды"},
    "prescription": {"ru": "Предписание", "kk": "Нұсқама"},
    "measurement-act": {"ru": "Акт контрольного обмера", "kk": "Бақылау өлшеу актісі"},
    "objection-result": {"ru": "Результат рассмотрения возражения", "kk": "Қарсылықты қарау нәтижесі"},
}

# Профконтроль: таблица 4 постановки кабинета
PROF_KINDS = {
    "notice": {
        "ru": "Уведомление о начале профилактического контроля",
        "kk": "Профилактикалық бақылаудың басталғаны туралы хабарлама",
    },
    "appointment-act": {
        "ru": "Акт о назначении профилактического контроля",
        "kk": "Профилактикалық бақылауды тағайындау туралы акт",
    },
    "checklist": {"ru": "Проверочный лист", "kk": "Тексеру парағы"},
    "article-155": {
        "ru": "Права и обязанности субъекта контроля (статья 155)",
        "kk": "Бақылау субъектісінің құқықтары мен міндеттері (155-бап)",
    },
    "additional-act": {"ru": "Дополнительный акт о продлении срока", "kk": "Мерзімді ұзарту туралы қосымша акт"},
    "refusal-protocol": {
        "ru": "Протокол об отказе в принятии акта",
        "kk": "Актіні қабылдаудан бас тарту туралы хаттама",
    },
    "result-act": {
        "ru": "Акт о результатах профилактического контроля",
        "kk": "Профилактикалық бақылау нәтижелері туралы акт",
    },
    "objection-result": {"ru": "Результаты рассмотрения возражения", "kk": "Қарсылықты қарау нәтижелері"},
    "prescription": {
        "ru": "Предписание об устранении выявленных нарушений",
        "kk": "Анықталған бұзушылықтарды жою туралы нұсқама",
    },
}

# СУР: превентивная мера реагирования по среднему уровню риска — уведомление объекту без аудита
SUR_KINDS = {
    "preventive-notice": {
        "ru": "Уведомление о превентивной мере реагирования",
        "kk": "Ден қоюдың превентивтік шарасы туралы хабарлама",
    },
}

# Возражения: запросы рабочего органа в кабинет объекта и результаты рассмотрения обращения
OBJECTION_KINDS = {
    "request": {"ru": "Запрос рабочего органа", "kk": "Жұмыс органының сұрау салуы"},
    "suspension-notice": {
        "ru": "Уведомление о приостановлении срока рассмотрения",
        "kk": "Қарау мерзімін тоқтата тұру туралы хабарлама",
    },
    "refusal": {"ru": "Отказ в рассмотрении возражения", "kk": "Қарсылықты қараудан бас тарту"},
    "commission-decision": {"ru": "Решение Апелляционной комиссии", "kk": "Апелляциялық комиссияның шешімі"},
    "conclusion": {"ru": "Заключение по возражению", "kk": "Қарсылық бойынша қорытынды"},
    "recommendation": {"ru": "Рекомендации", "kk": "Ұсынымдар"},
}

ALL_SECTORS = ("state", "quasi", "private")

# Модули SAQ, направляющие документы объекту. sectors — для каких карточек модуль может открыть новое дело;
# prof_category — частному объекту нужна категория профконтроля.
SOURCES = {
    "vga": {
        "short": {"ru": "ЭВГА", "kk": "ЭІМА"},
        "name": {"ru": "Электронный внутренний государственный аудит", "kk": "Электрондық ішкі мемлекеттік аудит"},
        "sectors": ("state", "quasi"),
        "kinds": AUDIT_KINDS,
    },
    "sva": {
        "short": {"ru": "СВА", "kk": "ІАҚ"},
        "name": {"ru": "Служба внутреннего аудита", "kk": "Ішкі аудит қызметі"},
        "sectors": ("state", "quasi"),
        "kinds": AUDIT_KINDS,
    },
    "prof": {
        "short": {"ru": "ПК", "kk": "ПБ"},
        "name": {"ru": "Профилактический контроль", "kk": "Профилактикалық бақылау"},
        "sectors": ("private",),
        "prof_category": True,
        "kinds": PROF_KINDS,
    },
    "sur": {
        "short": {"ru": "СУР", "kk": "ТБЖ"},
        "name": {"ru": "Система управления рисками", "kk": "Тәуекелдерді басқару жүйесі"},
        "sectors": ALL_SECTORS,
        "kinds": SUR_KINDS,
    },
    "objections": {
        "short": {"ru": "Возр.", "kk": "Қарс."},
        "name": {"ru": "Возражения", "kk": "Қарсылықтар"},
        "sectors": ALL_SECTORS,
        "kinds": OBJECTION_KINDS,
    },
}

# Совместимость: прежнее имя справочника направлений
DIRECTIONS = SOURCES

# В СВА поручение и требование имеют собственные коды матрицы форм.
# В ЭВГА «assignment» — внутреннее аудиторское задание, объекту не направляется.
SOURCE_ALIASES = {"sva": {"assignment": "instruction", "requirement": "request"}}

CASE_STATUSES = {
    "active": {"ru": "В работе", "kk": "Жұмыста"},
    "execution": {"ru": "На исполнении", "kk": "Орындалуда"},
    "closed": {"ru": "Завершена", "kk": "Аяқталды"},
}

# Действие, которого источник ждёт от объекта по документу (кроме ознакомления, которое есть всегда)
ACTIONS = {
    "points": {"ru": "Ответ по пунктам", "kk": "Тармақтар бойынша жауап"},
    "reply": {"ru": "Ответ на запрос", "kk": "Сұрау салуға жауап"},
    "decision": {"ru": "Решение по документу", "kk": "Құжат бойынша шешім"},
}

# Ответ на запрос: по существу или отказ с основанием (если источник его допускает)
REPLY_DECISIONS = {
    "answer": {"ru": "Ответ", "kk": "Жауап"},
    "refusal": {"ru": "Отказ с основанием", "kk": "Негізделген бас тарту"},
}

# Решение по документу (например, по аудиторскому отчёту ЭВГА); набор вариантов задаёт источник
DECISIONS = {
    "sign": {"ru": "Подписать без возражений", "kk": "Қарсылықсыз қол қою"},
    "sign-with-objections": {"ru": "Подписать с возражениями", "kk": "Қарсылықпен қол қою"},
    "refuse": {"ru": "Отказ от подписания с основанием", "kk": "Қол қоюдан негізделген бас тарту"},
}
# Для этих решений объект обязан изложить доводы
DECISIONS_WITH_TEXT = {"sign-with-objections", "refuse"}

REPLY_STATUSES = {
    "submitted": {"ru": "Направлен", "kk": "Жіберілді"},
    "accepted": {"ru": "Принят", "kk": "Қабылданды"},
    "returned": {"ru": "Возвращён на доработку", "kk": "Пысықтауға қайтарылды"},
}


def ru(table: dict) -> list[tuple[str, str]]:
    """choices для моделей и админки."""
    return [(key, value["ru"] if "ru" in value else value["name"]["ru"]) for key, value in table.items()]


def source_choices() -> list[tuple[str, str]]:
    return [(key, value["name"]["ru"]) for key, value in SOURCES.items()]


def eligible_directions(sector: str, category: str) -> list[str]:
    """Модули, которые могут открыть новое дело объекту с такой карточкой."""
    result = []
    for key, source in SOURCES.items():
        if sector not in source["sectors"]:
            continue
        if source.get("prof_category") and category not in PROFESSIONS:
            continue
        result.append(key)
    return result


def kinds_for(source: str) -> dict:
    return SOURCES[source]["kinds"] if source in SOURCES else {}


def document_title(source: str, kind: str, lang: str = "ru") -> str | None:
    if kind == OTHER and source in SOURCES:
        return OTHER_TITLE[lang]
    entry = kinds_for(source).get(kind)
    return entry[lang] if entry else None


def _pick(table: dict, lang: str) -> dict:
    return {key: value[lang] for key, value in table.items()}


def as_json(lang: str = "ru") -> dict:
    return {
        "directions": {
            key: {"short": value["short"][lang], "name": value["name"][lang]} for key, value in SOURCES.items()
        },
        "sectors": _pick(SECTORS, lang),
        "professions": _pick(PROFESSIONS, lang),
        "kinds": {key: _pick(value["kinds"], lang) for key, value in SOURCES.items()},
        "caseStatuses": _pick(CASE_STATUSES, lang),
        "actions": _pick(ACTIONS, lang),
        "replyDecisions": _pick(REPLY_DECISIONS, lang),
        "decisions": _pick(DECISIONS, lang),
        "replyStatuses": _pick(REPLY_STATUSES, lang),
    }
