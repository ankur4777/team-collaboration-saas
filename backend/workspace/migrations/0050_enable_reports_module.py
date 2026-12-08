from django.db import migrations


def enable_reports_for_existing_subscriptions(apps, schema_editor):
    database = schema_editor.connection.alias
    for model_name in ("SubscriptionPlan", "CompanyLicense"):
        model = apps.get_model("workspace", model_name)
        rows = model.objects.using(database).only("pk", "modules")
        for row in rows.iterator(chunk_size=500):
            modules = row.modules if isinstance(row.modules, list) else []
            if "reports" not in modules:
                row.modules = [*modules, "reports"]
                row.save(using=database, update_fields=["modules"])


class Migration(migrations.Migration):
    dependencies = [("workspace", "0049_direct_chat_delete_for_me")]

    operations = [
        migrations.RunPython(enable_reports_for_existing_subscriptions, migrations.RunPython.noop),
    ]
