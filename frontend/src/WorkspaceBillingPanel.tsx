import type {SubscriptionAccess} from './api';
import {WalletCards} from 'lucide-react';
import './WorkspaceBillingPage.css';
import {SubscriptionSummary} from './SubscriptionSummary';
import CompanyInvoiceHistory from './CompanyInvoiceHistory';
import {WorkspaceSubscriptionRequests,WorkspaceBillingContact,WorkspaceBillingAlerts} from './WorkspaceBillingTools';

export default function WorkspaceBillingPanel({workspaceName,subscription}:{workspaceName:string;subscription?:SubscriptionAccess}){
  return <div className="settings-page workspace-billing-page">
    <div className="settings-title billing-page-heading"><span className="billing-heading-icon" aria-hidden="true"><WalletCards size={25}/></span><div><div className="eyebrow">WORKSPACE / BILLING</div><h1>Billing &amp; invoices</h1>
      <p>Review the subscription and invoice history for {workspaceName}.</p></div></div>
    {subscription&&<SubscriptionSummary subscription={subscription} hideRenewal/>}
    <div className="billing-management-grid">
      <WorkspaceSubscriptionRequests subscription={subscription}/>
      <div className="billing-management-side">
        <WorkspaceBillingContact/>
        <WorkspaceBillingAlerts/>
      </div>
    </div>
    <CompanyInvoiceHistory/>
  </div>;
}
