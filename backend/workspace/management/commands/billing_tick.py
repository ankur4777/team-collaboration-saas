from django.core.management.base import BaseCommand
from workspace.billing_scheduler import run_tick


class Command(BaseCommand):
    help='Process opted-in recurring invoices and payment reminders.'

    def handle(self,*args,**options):
        result=run_tick()
        self.stdout.write(f"Issued {result['issued']} invoices; sent {result['sent']} reminders.")
