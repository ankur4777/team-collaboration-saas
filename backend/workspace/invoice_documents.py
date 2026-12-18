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
    status = 'VOID' if void else 'PAID' if paid else 'OVERDUE' if overdue else 'UNPAID'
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
    left = [p('BILLED TO', label), Spacer(1,5), p(row.company_name, style('customer',13,navy,True)),
            p('Email: ' + (row.contact_email or 'Not recorded on invoice'), small),
            p('Phone: ' + (row.contact_phone or 'Not recorded on invoice'), small)]
    details = [p('DOCUMENT DETAILS', label), Spacer(1,5), p(('Receipt no.: ' if receipt else 'Invoice no.: ') + number)]
    if receipt:
        details.append(p('Invoice no.: ' + row.number))
    details += [p('Issued: ' + date(row.issued_on), small), p('Due: ' + date(row.due_on), small),
                p('Currency: ' + row.currency, small)]
    if row.transaction_id:
        details.append(p('Invoice reference: ' + row.transaction_id, small))
    elements += [table([[left, details]], [width*.49,width*.51],
                       [('BACKGROUND',(0,0),(-1,-1),pale),('BOX',(0,0),(-1,-1),.6,border)],padding=12), Spacer(1,22)]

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
    zero = Decimal('0.00')
    totals = [[p('Subtotal / Invoice total',label),p(money(row.amount),right)],
              [p('Payment received',label),p(money(row.amount if paid else zero),right)]]
    if void:
        totals.append([p('Voided amount',label),p(money(row.amount),right)])
    totals.append([p('BALANCE DUE',white),p(money(zero if paid or void else row.amount),white_right)])
    elements += [KeepTogether([table(totals,[width*.69,width*.31],
                         [('BACKGROUND',(0,0),(-1,-2),pale),('BACKGROUND',(0,-1),(-1,-1),red)],padding=9),Spacer(1,16)])]
    if paid:
        payment = row.payment
        payment_rows = [[p('Payment date',label),p(date(payment.paid_on))],
                        [p('Method',label),p(payment.method.replace('_',' ').title())],
                        [p('Transaction reference',label),p(payment.reference)]]
        elements += [p('PAYMENT CONFIRMATION',label),Spacer(1,6),
                     table(payment_rows,[width*.35,width*.65],[('LINEBELOW',(0,0),(-1,-1),.5,border)],padding=6),Spacer(1,12)]
        if payment.note:
            elements += [p('Payment note',label),p(payment.note),Spacer(1,10)]
        elements.append(p('Payment recorded by the provider. Thank you for your payment.',small))
    elif void:
        elements.append(p('This invoice is void. No payment is due against this document.',style('void',10,tone,True)))
    else:
        elements.append(p('Payment has not been recorded. Contact the provider for payment instructions.',small))
    elements += [Spacer(1,10),p('Commercial billing record. Taxes are not separately calculated by TeamWorkspace; this is not a certified tax invoice.',small)]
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
