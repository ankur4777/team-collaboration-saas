from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0062_department_file_scope')]
    operations = [
        migrations.AddField(model_name='invitation', name='issued_by_hod', field=models.BooleanField(default=False)),
    ]
