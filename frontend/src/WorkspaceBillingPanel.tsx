import type {SubscriptionAccess} from './api';
import {SubscriptionSummary} from './SubscriptionSummary';
import CompanyInvoiceHistory from './CompanyInvoiceHistory';
import {WorkspaceSubscriptionRequests,WorkspaceBillingContact,WorkspaceBillingAlerts} from './WorkspaceBillingTools';

export default function WorkspaceBillingPanel({workspaceName,subscription}:{workspaceName:string;subscription?:SubscriptionAccess}){
  return <div className="settings-page workspace-billing-page">
    <div className="settings-title"><div className="eyebrow">WORKSPACE / BILLING</div><h1>Billing &amp; invoices</h1>
      <p>Review the subscription and invoice history for {workspaceName}.</p></div>
    {subscription&&<SubscriptionSummary subscription={subscription} hideRenewal/>}
    <WorkspaceSubscriptionRequests subscription={subscription}/>
    <WorkspaceBillingContact/>
    <WorkspaceBillingAlerts/>
    <CompanyInvoiceHistory/>
  </div>;
}
