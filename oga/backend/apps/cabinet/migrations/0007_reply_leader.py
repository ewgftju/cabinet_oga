from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("cabinet", "0006_document_attachments"),
    ]

    operations = [
        migrations.AddField(
            model_name="reply",
            name="leader",
            field=models.CharField(blank=True, max_length=200),
        ),
        migrations.AddField(
            model_name="reply",
            name="leader_position",
            field=models.CharField(blank=True, max_length=200),
        ),
    ]
