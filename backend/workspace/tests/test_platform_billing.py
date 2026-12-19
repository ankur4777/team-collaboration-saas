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

    def test_advanced_tax_discount_partial_payment_credit_and_refund(self):
        from workspace.models import BillingEntry
        data={'request_id':str(uuid.uuid4()),'currency':'CAD',
              'line_items':[{'description':'Subscription','quantity':2,'unit_price':'50.00'}],
              'billing_details':{'discount_type':'percent','discount_value':'10.00','tax_label':'GST','tax_rate':'5.00',
                                 'customer_address':'123 Test Street','customer_tax_id':'TEST-TAX'}}
        result=self.post(self.url,data)
        self.assertEqual(result.status_code,201,result.content)
        row=result.json()
        self.assertEqual(row['amount'],'94.50')
        self.assertEqual(row['billing_details']['tax_amount'],'4.50')
        self.assertEqual(self.post(self.url,data).status_code,200)
        path=self.url+row['id']+'/'
        def entry(kind,amount,reference='',note=''):
            payload={'request_id':str(uuid.uuid4()),'kind':kind,'amount':amount,'occurred_on':self.today.isoformat(),
                     'method':'bank_transfer','reference':reference,'note':note}
            result=self.post(path+'entries/',payload)
            self.assertEqual(result.status_code,201,result.content)
            return result.json()
        rejected=entry('payment','10.00','REJECT-001')
        key=rejected['entries'][-1]['id']
        self.assertEqual(self.post(path+'entries/'+key+'/decision/',{'decision':'reject','reason':'Not received'}).status_code,200)
        self.assertEqual(self.client.get(self.url).json()['items'][0]['balance_due'],'94.50')
        pending=entry('payment','40.00','PART-001')
        self.assertEqual(pending['received_amount'],'0.00')
        key=pending['entries'][-1]['id']
        verified=self.post(path+'entries/'+key+'/decision/',{'decision':'approve'})
        self.assertEqual(verified.status_code,200,verified.content)
        self.assertEqual(verified.json()['balance_due'],'54.50')
        self.assertEqual(verified.json()['display_status'],'partial')
        self.assertEqual(self.post(path+'entries/'+key+'/decision/',{'decision':'approve'}).json()['received_amount'],'40.00')
        receipt=self.client.get(path+'pdf/?document=receipt')
        self.assertEqual(receipt.status_code,200)
        self.assertTrue(b''.join(receipt.streaming_content).startswith(b'%PDF'))
        self.assertEqual(self.post(path+'void/',{}).status_code,400)
        credited=entry('credit','64.50',note='Service cancellation')
        credit_key=credited['entries'][-1]['id']
        self.assertEqual(credited['balance_due'],'0.00')
        self.assertEqual(credited['refundable_amount'],'10.00')
        pdf=self.client.get(path+'entries/'+credit_key+'/credit-note/')
        self.assertEqual(pdf.status_code,200)
        self.assertTrue(b''.join(pdf.streaming_content).startswith(b'%PDF'))
        refunded=entry('refund','10.00','REFUND-001','External refund confirmed')
        self.assertEqual(refunded['refund_amount'],'10.00')
        self.assertEqual(refunded['refundable_amount'],'0.00')
        self.assertEqual(self.client.get(self.url).json()['totals'][0]['paid'],'30.00')
        self.assertEqual(self.client.get(self.url).json()['totals'][0]['unpaid'],'0.00')
        self.assertEqual(self.client.get(self.url+'export/').status_code,200)
        excel=self.client.get(self.url+'export/?export_format=xlsx')
        self.assertEqual(excel.status_code,200)
        self.assertTrue(excel.content.startswith(b'PK'))
        self.assertEqual(BillingEntry.objects.filter(invoice_id=row['id']).count(),4)

    def test_schedule_and_reminder_idempotence(self):
        from django.test import override_settings
        from django.core import mail
        from workspace.billing_scheduler import run_tick
        source=self.issue(contact_email='accounts@example.test').json()
        path=f'/api/platform/companies/{self.org.pk}/billing-schedule/'
        form={'enabled':True,'source_invoice':source['id'],'cycle':'monthly','next_on':self.today.isoformat(),
              'due_days':3,'reminders_enabled':True,'reminder_days':3}
        response=self.post(path,form)
        self.assertEqual(response.status_code,200,response.content)
        with override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend'):
            first=run_tick(self.today)
            self.assertEqual(first,{'issued':1,'sent':1})
            self.assertEqual(run_tick(self.today),{'issued':0,'sent':0})
            self.assertEqual(len(mail.outbox),1)
        self.assertEqual(BillingInvoice.objects.filter(organization=self.org).count(),2)
        self.assertGreater(self.client.get(path).json()['next_on'],self.today.isoformat())

    def test_workspace_subscription_contact_proof_and_zip(self):
        import zipfile
        from io import BytesIO
        from PIL import Image
        from django.core.files.uploadedfile import SimpleUploadedFile
        from workspace.models import CompanyLicense, SubscriptionPlan, BillingEntry
        CompanyLicense.objects.create(organization=self.org,seat_limit=10)
        plan=SubscriptionPlan.objects.create(name='Plus',currency='CAD',monthly_price='30.00',yearly_price='300.00',seat_limit=20)
        SubscriptionPlan.objects.create(name='Inactive',currency='CAD',monthly_price='20.00',yearly_price='200.00',is_active=False)
        invoice=self.issue(due_on=self.today.isoformat()).json()
        self.client.force_login(self.owner)
        session=self.client.session
        session['active_organization_id']=str(self.org.pk);session.save()
        self.assertEqual(self.client.get('/api/workspace/billing/plans/').json()['items'][0]['name'],'Plus')
        contact={'contact_email':'billing@example.test','phone':'1234567890','address':'Test address','tax_number':'TEST-ID'}
        self.assertEqual(self.post('/api/workspace/billing/contact/',contact).status_code,200)
        self.assertEqual(CompanyLicense.objects.get(organization=self.org).seat_limit,10)
        req={'request_id':str(uuid.uuid4()),'kind':'upgrade','plan_id':str(plan.pk),'billing_cycle':'monthly'}
        result=self.post('/api/workspace/billing/requests/',req)
        self.assertEqual(result.status_code,201,result.content)
        request_id=result.json()['id']
        self.assertEqual(self.post('/api/workspace/billing/requests/',req).status_code,200)
        self.assertEqual(self.client.get('/api/workspace/billing/alerts/').json()['total'],1)
        self.assertEqual(self.client.get('/api/workspace/invoices/',{'q':invoice['number'],'start':self.today.isoformat()}).json()['total'],1)
        image=BytesIO();Image.new('RGB',(12,12),'white').save(image,format='PNG')
        path='/api/workspace/invoices/'+invoice['id']+'/'
        proof=self.client.post(path+'payment-proof/',{'request_id':str(uuid.uuid4()),'amount':'25.00','occurred_on':self.today.isoformat(),
             'method':'upi','reference':'WORKSPACE-PROOF-001','proof':SimpleUploadedFile('proof.png',image.getvalue(),content_type='image/png')})
        self.assertEqual(proof.status_code,201,proof.content)
        self.assertEqual(proof.json()['received_amount'],'0.00')
        self.assertEqual(proof.json()['entries'][0]['status'],'pending')
        entry=proof.json()['entries'][0]['id']
        archive=self.client.get('/api/workspace/invoices/archive/')
        self.assertEqual(archive.status_code,200)
        with zipfile.ZipFile(BytesIO(b''.join(archive.streaming_content))) as bundle:
            self.assertIn(invoice['number']+'.pdf',bundle.namelist())
        self.client.force_login(self.admin)
        provider=f'/api/platform/companies/{self.org.pk}/'
        self.assertEqual(self.post(provider+'subscription-requests/'+request_id+'/decision/',{'decision':'approve','reason':'Review completed'}).status_code,200)
        self.assertEqual(CompanyLicense.objects.get(organization=self.org).seat_limit,10)
        evidence=self.client.get(self.url+invoice['id']+'/entries/'+entry+'/proof/')
        self.assertEqual(evidence.status_code,200)
        self.assertTrue(b''.join(evidence.streaming_content).startswith(b'\xff\xd8'))
        self.assertEqual(self.post(self.url+invoice['id']+'/entries/'+entry+'/decision/',{'decision':'approve'}).status_code,200)
        self.assertEqual(BillingEntry.objects.get(pk=entry).status,'approved')
        self.client.force_login(self.owner)
        session=self.client.session;session['active_organization_id']=str(self.org.pk);session.save()
        self.assertEqual(self.client.get('/api/workspace/invoices/').json()['items'][0]['received_amount'],'25.00')
        self.assertEqual(self.client.get('/api/workspace/billing/requests/').json()['items'][0]['status'],'approved')
        OrganizationMember.objects.filter(organization=self.org,user=self.owner).update(role='member')
        for route in ('/api/workspace/billing/plans/','/api/workspace/billing/contact/','/api/workspace/invoices/archive/',path+'entries/'+entry+'/proof/'):
            self.assertEqual(self.client.get(route).status_code,403)

    def test_recurring_local_time_and_dst(self):
        from datetime import datetime, timezone as utc
        from workspace.billing_scheduler import run_tick
        from workspace.billing_time import local_instant
        from zoneinfo import ZoneInfo
        source=self.issue(contact_email='accounts@example.test').json()
        path=f'/api/platform/companies/{self.org.pk}/billing-schedule/'
        before=datetime(2030,1,20,13,59,tzinfo=utc.utc)
        response=self.post(path,{'enabled':True,'source_invoice':source['id'],'cycle':'monthly','next_on':'2030-01-20',
                'next_time':'09:00','time_zone':'America/Toronto','due_days':3,'reminders_enabled':False,'reminder_days':3})
        self.assertEqual(response.status_code,200,response.content)
        self.assertEqual(run_tick(now=before)['issued'],0)
        self.assertEqual(run_tick(now=datetime(2030,1,20,14,0,tzinfo=utc.utc))['issued'],1)
        self.assertEqual(run_tick(now=datetime(2030,1,20,14,5,tzinfo=utc.utc))['issued'],0)
        data=self.client.get(path).json()
        self.assertEqual(data['next_on'],'2030-02-20')
        self.assertEqual(data['next_time'],'09:00:00')
        self.assertEqual(data['time_zone'],'America/Toronto')
        self.assertEqual(local_instant(datetime(2030,7,20).date(),datetime(2030,7,20,9).time(),ZoneInfo('America/Toronto')).hour,13)
        self.assertEqual(local_instant(datetime(2030,7,20).date(),datetime(2030,7,20,9).time(),ZoneInfo('Asia/Kolkata')).hour,3)

    def test_new_schedule_defaults_to_company_timezone(self):
        from workspace.models import CompanyLicense
        CompanyLicense.objects.create(organization=self.org,time_zone='Europe/Paris')
        path=f'/api/platform/companies/{self.org.pk}/billing-schedule/'
        self.assertEqual(self.client.get(path).json()['time_zone'],'Europe/Paris')
        form={'enabled':False,'source_invoice':None,'cycle':'monthly','next_on':None,
              'next_time':'09:30','time_zone':'Europe/Paris','due_days':3,'reminders_enabled':False,'reminder_days':3}
        self.assertEqual(self.post(path,form).status_code,200)
        self.assertEqual(self.client.get(path).json()['time_zone'],'Europe/Paris')
        self.assertEqual(self.post(path,{**form,'time_zone':'Invalid/Zone'}).status_code,400)

    def test_invoice_pdf_contact_details_snapshot(self):
        from unittest.mock import patch
        from reportlab.platypus import Paragraph
        from workspace.invoice_documents import build_document
        snapshot={
            'customer_contact_name':'Jordan Customer',
            'customer_address':'123 Billing Avenue',
            'customer_country':'Canada',
            'customer_website':'https://customer.example.test',
            'customer_tax_id':'CUSTOMER-TAX-01',
            'issuer_contact_name':'Morgan Accounts',
            'issuer_email':'billing@provider.example.test',
            'issuer_phone':'+44 20 7946 0100',
            'issuer_website':'https://provider.example.test',
            'issuer_address':'456 Provider Street',
            'issuer_country':'United Kingdom',
            'issuer_tax_id':'PROVIDER-TAX-01',
            'payment_terms':'Pay against invoice reference.',
        }
        data={'request_id':str(uuid.uuid4()),'currency':'CAD',
              'line_items':[{'description':'Subscription service','quantity':1,'unit_price':'100.00'}],
              'contact_email':'customer@example.test','contact_phone':'+1 403 555 0100',
              'billing_details':snapshot,'transaction_id':'TX-CONTACT-01'}
        response=self.post(self.url,data)
        self.assertEqual(response.status_code,201,response.content)
        record=response.json()
        self.assertEqual(record['amount'],'100.00')
        self.assertEqual(self.post(self.url,data).status_code,200)
        for key,value in snapshot.items():
            self.assertEqual(record['billing_details'][key],value)
        row=BillingInvoice.objects.get(pk=record['id'])
        self.org.name='Changed later'
        self.org.save(update_fields=['name'])
        for document in ('invoice','receipt'):
            with patch('workspace.invoice_documents.Paragraph',wraps=Paragraph) as paragraph:
                output,_=build_document(row,self.today,document)
                self.assertTrue(output.read().startswith(b'%PDF'))
                text=' '.join(str(call.args[0]) for call in paragraph.call_args_list)
                for value in [*snapshot.values(),data['contact_email'],data['contact_phone'],
                              data['transaction_id'],record['company_name'],record['issuer_name']]:
                    self.assertIn(value,text)
                self.assertNotIn('Changed later',text)
        for bad in ({'issuer_email':'invalid'}, {'issuer_phone':'invalid'}, {'customer_website':'invalid'}):
            response=self.post(self.url,{**data,'request_id':str(uuid.uuid4()),'billing_details':{**snapshot,**bad}})
            self.assertEqual(response.status_code,400,response.content)
