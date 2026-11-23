from django.db import migrations

SOURCES = ("vga", "sva", "prof", "sur", "objections")


def create_streams(apps, schema_editor):
    EventStream = apps.get_model("cabinet", "EventStream")
    for source in SOURCES:
        EventStream.objects.get_or_create(source=source)


class Migration(migrations.Migration):
    dependencies = [("cabinet", "0001_initial")]

    operations = [migrations.RunPython(create_streams, migrations.RunPython.noop)]
