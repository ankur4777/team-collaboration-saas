import uuid
from datetime import timedelta
from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.utils import timezone
from workspace.models import Organization, OrganizationMember, BillingInvoice, BillingPayment, PlatformAuditEntry


class BillingTests(TestCase):
    def setUp(self):
        self.admin=get_user_model().objects.create_superuser('billing-admin@example.test','StrongProvider123!',full_name='Billing Admin')
        self.owner=get_user_model().objects.create_user('billing-owner@example.test','StrongOwner123!',full_name='Owner')
        self.org=Organization.objects.create(name='Billing company',slug='billing-company',created_by=self.owner)
        self.other=Organization.objects.create(name='Other customer',slug='billing-other',created_by=self.owner)
        OrganizationMember.objects.create(organization=self.org,user=self.owner,role='admin')
        self.client=Client()
        self.client.force_login(self.admin)
        self.url=f'/api/platform/companies/{self.org.pk}/invoices/'
        self.today=timezone.localdate()

    def post(self,url,data):
        return self.client.post(url,data,content_type='application/json')

    def issue(self,**extra):
        return self.post(self.url,{'request_id':str(uuid.uuid4()),'description':'TeamWorkspace subscription','amount':'125.50','currency':'CAD',**extra})

    def test_issue_pdf_and_record_full_payment(self):
        key=str(uuid.uuid4())
        response=self.issue(request_id=key)
        self.assertEqual(response.status_code,201,response.content)
        row=response.json()
        self.assertEqual(row['status'],'unpaid')
        self.assertEqual(self.issue(request_id=key).status_code,200)
        self.assertEqual(self.issue(request_id=key,amount='12.00').status_code,400)
        self.assertEqual(BillingInvoice.objects.count(),1)
        path=self.url+row['id']+'/'
        pdf=self.client.get(path+'pdf/')
        self.assertEqual(pdf.status_code,200)
        self.assertEqual(pdf['Content-Type'],'application/pdf')
        self.assertTrue(b''.join(pdf.streaming_content).startswith(b'%PDF'))
        data={'paid_on':self.today.isoformat(),'method':'bank_transfer','reference':'TX-001'}
        paid=self.post(path+'payment/',data)
        self.assertEqual(paid.status_code,201,paid.content)
        self.assertEqual(paid.json()['payment']['reference'],'TX-001')
        self.assertEqual(self.post(path+'payment/',data).status_code,200)
        self.assertEqual(self.post(path+'payment/',{**data,'reference':'TX-002'}).status_code,400)
        self.assertEqual(self.post(path+'void/',{}).status_code,400)
        self.assertEqual(BillingPayment.objects.count(),1)
        self.assertEqual(self.client.get(self.url).json()['totals'][0]['paid'],'125.50')
        self.assertEqual(PlatformAuditEntry.objects.filter(organization=self.org).count(),2)

    def test_invoice_filters_and_company_wide_counts(self):
        unpaid=self.issue(description='Annual renewal',due_on=self.today.isoformat()).json()
        overdue=self.issue(description='Old service').json()
        BillingInvoice.objects.filter(pk=overdue['id']).update(due_on=self.today-timedelta(days=1))
        paid=self.issue(currency='INR').json()
        self.assertEqual(self.post(self.url+paid['id']+'/payment/',{
            'paid_on':self.today.isoformat(),'method':'bank_transfer','reference':'REF-SEARCH'}).status_code,201)
        void=self.issue(currency='USD').json()
        self.assertEqual(self.post(self.url+void['id']+'/void/',{}).status_code,200)
        response=self.client.get(self.url,{'status':'overdue'})
        self.assertEqual(response.status_code,200,response.content)
        data=response.json()
        self.assertEqual([r['id'] for r in data['items']],[overdue['id']])
        self.assertEqual(data['counts'],{'all':4,'unpaid':2,'paid':1,'void':1,'overdue':1})
        self.assertEqual(data['today'],self.today.isoformat())
        for params,expected in [({'status':'unpaid'},2),({'currency':'INR','status':'paid'},1),
                                ({'q':'REF-SEARCH'},1),({'q':'Annual renewal'},1),
                                ({'q':unpaid['number']},1),({'q':unpaid['number'].lower()},1),
                                ({'q':unpaid['number'][:15]},1),
                                ({'status':'void','currency':'CAD'},0)]:
            self.assertEqual(self.client.get(self.url,params).json()['total'],expected)
        self.assertEqual(self.client.get(self.url,{'status':'unknown'}).status_code,400)
        self.assertEqual(self.client.get(self.url,{'currency':'BAD'}).status_code,400)

    def test_validation_void_and_isolation(self):
        self.assertEqual(self.issue(amount='0').status_code,400)
        self.assertEqual(self.issue(currency='BAD').status_code,400)
        self.assertEqual(self.issue(due_on=(self.today-timedelta(days=1)).isoformat()).status_code,400)
        row=self.issue(currency='INR').json()
        path=self.url+row['id']+'/'
        other=f'/api/platform/companies/{self.other.pk}/invoices/{row["id"]}/'
        self.assertEqual(self.client.get(other+'pdf/').status_code,404)
        self.assertEqual(self.post(path+'void/',{}).status_code,200)
        self.assertEqual(self.client.get(self.url).json()['totals'],[])
        self.client.force_login(self.owner)
        self.assertEqual(self.client.get(self.url).status_code,403)
        self.assertEqual(self.client.get(path+'pdf/').status_code,403)
        self.assertEqual(self.issue().status_code,403)

    def test_invoice_contact_snapshot_and_transaction_reference(self):
        key=str(uuid.uuid4())
        details={'request_id':key,'contact_email':'accounts@example.test',
                 'contact_phone':'+1 403 555 0100','transaction_id':'TX-REFERENCE-123'}
        response=self.issue(**details)
        self.assertEqual(response.status_code,201,response.content)
        row=response.json()
        self.assertEqual(row['company_name'],self.org.name)
        self.assertEqual(row['contact_email'],details['contact_email'])
        self.assertEqual(row['contact_phone'],details['contact_phone'])
        self.assertEqual(row['transaction_id'],details['transaction_id'])
        self.assertEqual(row['status'],'unpaid')
        self.assertIsNone(row['payment'])
        self.assertEqual(BillingPayment.objects.count(),0)
        self.assertEqual(self.issue(**details).status_code,200)
        self.assertEqual(self.issue(**{**details,'transaction_id':'OTHER'}).status_code,400)
        self.assertEqual(self.issue(contact_email='invalid').status_code,400)
        self.assertEqual(self.issue(contact_phone='not a number').status_code,400)
        self.assertEqual(self.client.get(self.url,{'q':'TX-REFERENCE-123'}).json()['total'],1)
        self.org.name='Renamed company'
        self.org.save(update_fields=['name'])
        self.client.force_login(self.owner)
        session=self.client.session
        session['active_organization_id']=str(self.org.pk)
        session.save()
        history=self.client.get('/api/workspace/invoices/')
        self.assertEqual(history.status_code,200,history.content)
        saved=history.json()['items'][0]
        for field in ('company_name','contact_email','contact_phone','transaction_id','status'):
            self.assertEqual(saved[field],row[field])
        self.assertEqual(self.client.get('/api/workspace/invoices/'+row['id']+'/pdf/').status_code,200)
        OrganizationMember.objects.filter(organization=self.org,user=self.owner).update(role='member')
        self.assertEqual(self.client.get('/api/workspace/invoices/').status_code,403)

    def test_invoice_and_receipt_pdf_document_types(self):
        row = self.issue(description='Consulting < & > services', amount='79999.86').json()
        path = self.url + row['id'] + '/'
        self.assertEqual(self.client.get(path+'pdf/?document=receipt').status_code, 400)
        self.assertEqual(self.client.get(path+'pdf/?document=invalid').status_code, 400)
        invoice = self.client.get(path+'pdf/?document=invoice')
        self.assertEqual(invoice.status_code, 200)
        self.assertIn(row['number']+'.pdf', invoice['Content-Disposition'])
        self.assertTrue(b''.join(invoice.streaming_content).startswith(b'%PDF'))
        paid = self.post(path+'payment/', {'paid_on':self.today.isoformat(),
                         'method':'bank_transfer','reference':'BANK-123','note':'Verified externally'})
        self.assertEqual(paid.status_code, 201)
        for suffix, filename in [('?document=invoice', row['number']+'.pdf'),
                                 ('?document=receipt', 'RC-'+row['number']+'.pdf'),
                                 ('', 'RC-'+row['number']+'.pdf')]:
            pdf = self.client.get(path+'pdf/'+suffix)
            self.assertEqual(pdf.status_code, 200)
            self.assertIn('filename="'+filename+'"', pdf['Content-Disposition'])
            self.assertTrue(b''.join(pdf.streaming_content).startswith(b'%PDF'))
        self.client.force_login(self.owner)
        session = self.client.session
        session['active_organization_id'] = str(self.org.pk)
        session.save()
        for document in ('invoice','receipt'):
            pdf = self.client.get('/api/workspace/invoices/'+row['id']+'/pdf/?document='+document)
            self.assertEqual(pdf.status_code, 200)
            self.assertTrue(b''.join(pdf.streaming_content).startswith(b'%PDF'))

    def test_multi_item_invoice_snapshot_and_total(self):
        items = [{'description':'Annual subscription','quantity':1,'unit_price':'5000.00'},
                 {'description':'Additional seats','quantity':10,'unit_price':'200.00'},
                 {'description':'Setup','quantity':1,'unit_price':'1500.00'}]
        key = str(uuid.uuid4())
        data = {'request_id':key,'currency':'CAD','line_items':items}
        response = self.post(self.url,data)
        self.assertEqual(response.status_code,201,response.content)
        row = response.json()
        self.assertEqual(row['amount'],'8500.00')
        self.assertEqual(row['description'],'Annual subscription')
        self.assertEqual([item['amount'] for item in row['line_items']],['5000.00','2000.00','1500.00'])
        self.assertEqual(BillingInvoice.objects.get(pk=row['id']).line_items,row['line_items'])
        self.assertEqual(self.post(self.url,data).status_code,200)
        self.assertEqual(self.post(self.url,{**data,'line_items':items[:1]}).status_code,400)
        self.assertEqual(self.client.get(self.url,{'q':'Additional seats'}).json()['total'],1)
        path = self.url+row['id']+'/'
        pdf = self.client.get(path+'pdf/?document=invoice')
        self.assertEqual(pdf.status_code,200)
        self.assertTrue(b''.join(pdf.streaming_content).startswith(b'%PDF'))
        self.assertEqual(self.post(path+'payment/',{'paid_on':self.today.isoformat(),
                         'method':'bank_transfer','reference':'MULTI-001'}).status_code,201)
        receipt = self.client.get(path+'pdf/?document=receipt')
        self.assertEqual(receipt.status_code,200)
        self.assertTrue(b''.join(receipt.streaming_content).startswith(b'%PDF'))
        self.client.force_login(self.owner)
        session=self.client.session
        session['active_organization_id']=str(self.org.pk)
        session.save()
        self.assertEqual(self.client.get('/api/workspace/invoices/').json()['items'][0]['line_items'],row['line_items'])

    def test_multi_item_validation_and_legacy_compatibility(self):
        item={'description':'Service','quantity':3,'unit_price':'0.10'}
        def create(items, **extra):
            return self.post(self.url,{'request_id':str(uuid.uuid4()),'currency':'INR','line_items':items,**extra})
        self.assertEqual(create([item],amount='0.31').status_code,400)
        self.assertEqual(create([]).status_code,400)
        self.assertEqual(create([item]*51).status_code,400)
        for invalid in ({'quantity':0},{'quantity':1.5},{'quantity':1000001},{'unit_price':'0.00'},
                        {'unit_price':'0.001'},{'unit_price':'9999999999.99'},{'description':' '}):
            self.assertEqual(create([{**item,**invalid}]).status_code,400)
        self.assertEqual(BillingInvoice.objects.count(),0)
        self.assertEqual(create([item]).json()['amount'],'0.30')
        legacy=self.issue().json()
        self.assertEqual(legacy['line_items'],[{'description':legacy['description'],'quantity':1,
                          'unit_price':'125.50','amount':'125.50'}])
        self.assertEqual(BillingInvoice.objects.get(pk=legacy['id']).line_items,[])

    def test_multi_item_long_pdf(self):
        items=[{'description':f'Service {i+1} '+('Long description & details. '*10),
                'quantity':1,'unit_price':'10.00'} for i in range(50)]
        row=self.post(self.url,{'request_id':str(uuid.uuid4()),'currency':'CAD','line_items':items})
        self.assertEqual(row.status_code,201,row.content)
        pdf=self.client.get(self.url+row.json()['id']+'/pdf/')
        self.assertEqual(pdf.status_code,200)
        self.assertTrue(b''.join(pdf.streaming_content).startswith(b'%PDF'))
