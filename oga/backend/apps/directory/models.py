from django.core.validators import RegexValidator
from django.db import models

from apps.cabinet import catalog

twelve_digits = RegexValidator(r"^\d{12}$", "БИН или ИИН — 12 цифр.")


class IdType(models.TextChoices):
    BIN = "bin", "БИН"
    IIN = "iin", "ИИН"


class SaqObject(models.Model):
    """Карточка объекта из справочника SAQ: по ней определяются получатель и доступные направления.

    Доступ решают сектор и профессиональная категория карточки, а не организационно-правовая форма
    в наименовании."""

    id = models.CharField("БИН/ИИН", primary_key=True, max_length=12, validators=[twelve_digits])
    id_type = models.CharField("Тип идентификатора", max_length=3, choices=IdType.choices, default=IdType.BIN)
    sector = models.CharField("Сектор", max_length=16, choices=catalog.ru(catalog.SECTORS))
    category = models.CharField(
        "Категория профконтроля", max_length=8, blank=True, choices=catalog.ru(catalog.PROFESSIONS)
    )
    name = models.CharField("Наименование", max_length=500)
    region = models.CharField("Регион", max_length=255, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "объект"
        verbose_name_plural = "объекты"
        ordering = ["name"]
        constraints = [
            models.CheckConstraint(
                name="private_object_has_category",
                condition=~models.Q(sector="private") | ~models.Q(category=""),
            ),
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.id})"

    @property
    def directions(self) -> list[str]:
        return catalog.eligible_directions(self.sector, self.category)
