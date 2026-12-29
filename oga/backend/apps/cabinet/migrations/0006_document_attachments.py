import uuid

import django.db.models.deletion
from django.db import migrations, models

import apps.cabinet.models


class Migration(migrations.Migration):

    dependencies = [
        ('cabinet', '0005_complaints'),
    ]

    operations = [
        migrations.CreateModel(
            name='DocumentAttachment',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('source_id', models.CharField(max_length=160)),
                ('filename', models.CharField(max_length=255)),
                ('file', models.FileField(max_length=255, upload_to=apps.cabinet.models._document_attachment_path)),
                ('sha256', models.CharField(max_length=64)),
                ('size', models.PositiveIntegerField()),
                ('received_at', models.DateTimeField(auto_now_add=True)),
                ('document', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='attachments', to='cabinet.document')),
            ],
            options={
                'verbose_name': 'приложение к документу',
                'verbose_name_plural': 'приложения к документам',
                'ordering': ['document', 'received_at', 'filename'],
            },
        ),
        migrations.AddConstraint(
            model_name='documentattachment',
            constraint=models.UniqueConstraint(fields=('document', 'source_id'), name='unique_document_attachment'),
        ),
    ]
