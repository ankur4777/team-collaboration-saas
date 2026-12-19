import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,render,screen,within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {BillingActivity} from './AdvancedBilling';
import type {BillingInvoice} from './api';

afterEach(cleanup);
const invoice:BillingInvoice={id:'invoice',number:'TW-001',company_name:'Example',issuer_name:'Provider',contact_email:'',description:'Subscription',currency:'CAD',amount:'79999.86',issued_on:'2026-12-14',due_on:'2028-01-14',status:'unpaid',overdue:false,created_at:'2026-12-14T00:00:00Z',payment:null,received_amount:'55000.00',balance_due:'24999.86',credit_amount:'0.00',refund_amount:'0.00',display_status:'partial',entries:[
{id:'one',number:'PM-001',kind:'payment',status:'approved',amount:'5000.00',occurred_on:'2026-12-19',method:'bank_transfer',reference:'REF-1',note:''},
{id:'two',number:'PM-002',kind:'payment',status:'approved',amount:'50000.00',occurred_on:'2026-12-19',method:'upi',reference:'REF-2',note:''}
]};
it('shows the financial summary, compact payment rows and the record-payment action',async()=>{
 render(<BillingActivity row={invoice} companyId="company" serverDate="2026-12-19" busy={false} run={vi.fn()}/>);
 const summary=screen.getByLabelText('Invoice balance summary');
 expect(within(summary).getByText('CAD 79,999.86')).toBeTruthy();
 expect(within(summary).getByText('CAD 55,000.00')).toBeTruthy();
 expect(within(summary).getByText('CAD 24,999.86')).toBeTruthy();
 expect(screen.getAllByRole('row')).toHaveLength(3);
 expect(screen.getAllByText('Approved')).toHaveLength(2);
 await userEvent.setup().click(screen.getByRole('button',{name:/Record payment/}));
 expect(screen.getByText('Submit payment for verification')).toBeTruthy();
});
it('keeps pending payment proof and review actions visible',()=>{
 const entry={...invoice.entries![0],status:'pending' as const,has_proof:true};
 render(<BillingActivity row={{...invoice,entries:[entry]}} companyId="company" serverDate="2026-12-19" busy={false} run={vi.fn()}/>);
 expect(screen.getByRole('button',{name:'Approve'})).toBeTruthy();
 expect(screen.getByRole('button',{name:'Reject'})).toBeTruthy();
 expect(screen.getByRole('link',{name:'View proof'})).toBeTruthy();
});
