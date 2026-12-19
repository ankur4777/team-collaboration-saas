"""Shared, snapshot-based commercial invoice and receipt layout."""
from decimal import Decimal
from io import BytesIO
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, KeepTogether


def build_document(row, today, document):
    receipt = document == 'receipt'
    paid = row.status == 'paid'
    void = row.status == 'void'
    overdue = row.status == 'unpaid' and row.due_on and row.due_on < today
    status = 'VOID' if void else 'PAID' if paid else 'OVERDUE' if overdue else 'PARTIALLY PAID' if row.received_amount > 0 else 'UNPAID'
    number = ('RC-' if receipt else '') + row.number
    title = 'PAYMENT RECEIPT' if receipt else 'INVOICE'
    navy, red, muted, border, pale = map(colors.HexColor, ('#172033', '#BD1728', '#526174', '#DFE4EB', '#F5F7FA'))
    tone = colors.HexColor('#08752F') if paid else red if overdue or void else colors.HexColor('#925508')
    output = BytesIO()
    doc = SimpleDocTemplate(output, pagesize=A4, leftMargin=42, rightMargin=42,
                            topMargin=48, bottomMargin=54, title=title + ' ' + number, author=row.issuer_name)
    width = doc.width - 12  # Platypus frame has 6pt padding on each side.
    def style(name, size=10, color=navy, bold=False, align=0, leading=None):
        return ParagraphStyle(name, fontName='Helvetica-Bold' if bold else 'Helvetica',
                              fontSize=size, leading=leading or size*1.4, textColor=color,
                              alignment=align, splitLongWords=True)
    body = style('body')
    small = style('small', 9, muted)
    label = style('label', 9, muted, True)
    head = style('head', 22, navy, True, TA_RIGHT)
    brand = style('brand', 17, red, True)
    right = style('right', 10, navy, True, TA_RIGHT)
    white = style('white', 10, colors.white, True)
    white_right = style('white_right', 10, colors.white, True, TA_RIGHT)
    def p(value, st=body):
        return Paragraph(escape(str(value)).replace('\n', '<br/>'), st)
    def money(value):
        return f'{row.currency} {value:,.2f}'
    def date(value):
        return value.strftime('%d %b %Y') if value else 'Not specified'
    def table(data, cols, extra=(), padding=9, repeat=0):
        t = Table(data, colWidths=cols, repeatRows=repeat, hAlign='LEFT')
        t.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'TOP'),
            ('LEFTPADDING',(0,0),(-1,-1),padding), ('RIGHTPADDING',(0,0),(-1,-1),padding),
            ('TOPPADDING',(0,0),(-1,-1),padding), ('BOTTOMPADDING',(0,0),(-1,-1),padding), *extra]))
        return t
    elements = [table([[[p('TeamWorkspace', brand), p('Issued by', small), p(row.issuer_name)],
                        [p(title, head), p(status, style('status', 11, tone, True, TA_RIGHT))]]],
                      [width*.48,width*.52], padding=0), Spacer(1,20)]
    billing = row.billing_details
    # Contact information is taken exclusively from the invoice snapshot, never
    # from current company profiles or current provider settings.
    def field(label_text, value):
        return p(label_text + ': ' + str(value), small)
    def contact_block(heading, name, prefix, email, phone):
        lines = [p(heading, label), Spacer(1,4), p(name, style(prefix+'_name',12,navy,True))]
        for caption, value in (
            ('Contact person', billing.get(prefix+'_contact_name')),
            ('Email', email), ('Phone', phone),
            ('Billing address', billing.get(prefix+'_address')),
            ('Country', billing.get(prefix+'_country')),
            ('Website', billing.get(prefix+'_website')),
            ('Tax ID', billing.get(prefix+'_tax_id')),
        ):
            if value:
                lines.append(field(caption,value))
            elif caption in ('Email','Phone'):
                lines.append(field(caption,'Not recorded'))
        return lines
    seller = contact_block('BILL FROM',row.issuer_name,'issuer',billing.get('issuer_email'),billing.get('issuer_phone'))
    buyer = contact_block('BILL TO',row.company_name,'customer',row.contact_email,row.contact_phone)
    elements += [table([[seller,buyer]],[width*.5,width*.5],
                       [('BACKGROUND',(0,0),(-1,-1),pale),('BOX',(0,0),(-1,-1),.6,border),
                        ('LINEAFTER',(0,0),(0,0),.6,border)],padding=10),Spacer(1,12)]
    details = [p('DOCUMENT DETAILS',label),Spacer(1,4),p(('Receipt no.: ' if receipt else 'Invoice no.: ')+number)]
    if receipt:
        details.append(p('Invoice no.: '+row.number))
    dates = [field('Issue date',date(row.issued_on)),field('Due date',date(row.due_on)),field('Currency',row.currency)]
    if row.transaction_id:
        dates.append(field('Transaction reference',row.transaction_id))
    elements += [table([[details,dates]],[width*.58,width*.42],
                       [('BOX',(0,0),(-1,-1),.6,border)],padding=9),Spacer(1,16)]

    elements += [p('BILLING DETAILS', label), Spacer(1,7)]
    if row.line_items:
        elements += [p(row.description), Spacer(1,6)]
    item_rows = [[p('Service / Description',white),p('Qty',white_right),
                  p('Unit price',white_right),p('Amount',white_right)]]
    number_style = style('item_number',9,navy,False,TA_RIGHT)
    for item in row.billing_items:
        item_rows.append([p(item['description']),p(item['quantity'],number_style),
                          p(money(Decimal(item['unit_price'])),number_style),
                          p(money(Decimal(item['amount'])),number_style)])
    elements += [table(item_rows,[width*.43,width*.10,width*.235,width*.235],
                      [('BACKGROUND',(0,0),(-1,0),navy),
                       ('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.white,pale]),
                       ('LINEBELOW',(0,1),(-1,-1),.4,border)],padding=7,repeat=1),Spacer(1,12)]
    totals = []
    if 'subtotal' in billing:
        totals += [[p('Subtotal',label),p(money(Decimal(billing['subtotal'])),right)],
                   [p('Discount',label),p(money(Decimal(billing['discount_amount'])),right)],
                   [p('Taxable amount',label),p(money(Decimal(billing['taxable_amount'])),right)],
                   [p((billing.get('tax_label') or 'Tax')+' ('+billing['tax_rate']+'%)',label),p(money(Decimal(billing['tax_amount'])),right)]]
    totals += [[p('Invoice total',label),p(money(row.amount),right)],
               [p('Credit notes',label),p(money(row.credit_amount),right)],
               [p('Payment received',label),p(money(row.received_amount),right)],
               [p('Refunds recorded',label),p(money(row.refund_amount),right)]]
    if void:
        totals.append([p('Voided amount',label),p(money(row.amount),right)])
    if row.refundable_amount:
        totals.append([p('Refundable credit balance',label),p(money(row.refundable_amount),right)])
    totals.append([p('BALANCE DUE',white),p(money(row.balance_due),white_right)])
    elements += [KeepTogether([table(totals,[width*.69,width*.31],
                         [('BACKGROUND',(0,0),(-1,-2),pale),('BACKGROUND',(0,-1),(-1,-1),red)],padding=7),Spacer(1,16)])]
    history = []
    payment = getattr(row,'payment',None)
    if payment:
        history.append([p('Payment: '+payment.reference+' / '+payment.method.replace('_',' ')+(' / '+payment.note if payment.note else '')),p(date(payment.paid_on),small),
                        p(money(row.amount),right)])
    for entry in row.entries.filter(status='approved'):
        history.append([p(entry.kind.title()+': '+(entry.reference or entry.number)+(' / '+entry.method.replace('_',' ') if entry.method else '')+(' / '+entry.note if entry.note else '')),p(date(entry.occurred_on),small),p(money(entry.amount),right)])
    if history:
        elements += [p('CONFIRMED BILLING ACTIVITY',label),Spacer(1,6),
                     table([[p('Type / reference',white),p('Date',white),p('Amount',white_right)],*history],
                           [width*.50,width*.22,width*.28],[('BACKGROUND',(0,0),(-1,0),navy),
                           ('LINEBELOW',(0,1),(-1,-1),.5,border)],padding=6,repeat=1),Spacer(1,12)]
    if billing.get('payment_terms') and not void:
        elements += [p('PAYMENT TERMS / NOTES',label),Spacer(1,4),p(billing['payment_terms'],small),Spacer(1,8)]
    if void:
        elements.append(p('This invoice is void. No payment is due against this document.',style('void',10,tone,True)))
    elif row.balance_due:
        elements.append(p('Outstanding balance is payable to the provider. Contact the provider for payment instructions.',small))
    else:
        elements.append(p('No outstanding invoice balance. Thank you.',small))
    elements += [Spacer(1,10),p('Commercial billing record. Tax rates are entered by the provider; this document does not certify tax compliance.',small)]
    def page(canvas, doc):
        w,h = A4
        canvas.setFillColor(red); canvas.rect(0,h-8,w,8,fill=1,stroke=0)
        canvas.setStrokeColor(border); canvas.line(42,42,w-42,42)
        canvas.setFont('Helvetica',8); canvas.setFillColor(muted)
        canvas.drawString(42,28,'TeamWorkspace | Billing & Invoices')
        canvas.drawRightString(w-42,28,f'Page {doc.page}')
    doc.build(elements,onFirstPage=page,onLaterPages=page)
    output.seek(0)
    return output, number + '.pdf'


def build_credit_note(row, entry):
    output = BytesIO()
    doc = SimpleDocTemplate(output,pagesize=A4,leftMargin=42,rightMargin=42,topMargin=48,bottomMargin=48,
                            title=entry.number,author=row.issuer_name)
    navy=colors.HexColor('#172033')
    red=colors.HexColor('#BD1728')
    body=ParagraphStyle('credit_body',fontName='Helvetica',fontSize=11,leading=16,textColor=navy,splitLongWords=True)
    heading=ParagraphStyle('credit_title',fontName='Helvetica-Bold',fontSize=21,leading=25,textColor=red)
    def p(value,style=body):
        return Paragraph(escape(str(value)).replace('\n','<br/>'),style)
    rows=[('Credit note',entry.number),('Original invoice',row.number),('Issued on',entry.occurred_on.strftime('%d %b %Y')),
          ('Issuer',row.issuer_name),('Billed to',row.company_name),('Customer tax ID',row.billing_details.get('customer_tax_id') or 'Not recorded'),
          ('Issuer tax ID',row.billing_details.get('issuer_tax_id') or 'Not recorded'),
          ('Reason',entry.note),('Credit amount',f'{row.currency} {entry.amount:,.2f}')]
    table=Table([[p(k),p(v)] for k,v in rows],colWidths=[142,doc.width-154],hAlign='LEFT')
    table.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'TOP'),('BACKGROUND',(0,0),(0,-1),colors.HexColor('#F5F7FA')),
                               ('LINEBELOW',(0,0),(-1,-1),.4,colors.HexColor('#DFE4EB')),('TOPPADDING',(0,0),(-1,-1),9),
                               ('BOTTOMPADDING',(0,0),(-1,-1),9)]))
    doc.build([p('TeamWorkspace',heading),Spacer(1,12),p('CREDIT NOTE',heading),Spacer(1,18),table,Spacer(1,18),
               p('This credit reduces the original invoice balance. Any cash refund is recorded separately. Tax treatment must be reviewed by the provider.')])
    output.seek(0)
    return output,entry.number+'.pdf'
