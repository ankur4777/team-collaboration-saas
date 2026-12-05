import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0043_organizationmember_department')]

    operations = [
        migrations.AddField(
            model_name='invitation',
            name='full_name',
            field=models.CharField(blank=True, max_length=150),
        ),
        migrations.AddField(
            model_name='invitation',
            name='department',
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name='invitations',
                to='workspace.department',
            ),
        ),
        migrations.AddField(
            model_name='invitation',
            name='team',
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name='invitations',
                to='workspace.team',
            ),
        ),
    ]
