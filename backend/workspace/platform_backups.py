from rest_framework import serializers
from rest_framework.response import Response
from .backup_storage import backup_records
from .platform_admin import PlatformView, PAGE_SIZE


class BackupDirectoryView(PlatformView):
    def get(self,request):
        page=serializers.IntegerField(min_value=1,max_value=100000).run_validation(request.query_params.get('page','1'))
        rows=backup_records()
        offset=(page-1)*PAGE_SIZE
        return Response({'items':rows[offset:offset+PAGE_SIZE],'total':len(rows),'page':page,'page_size':PAGE_SIZE})
