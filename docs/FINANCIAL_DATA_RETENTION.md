# Financial and fiscal data retention

## Status

**Policy decision required from the repository owner and qualified Brazilian tax/legal counsel.** This document does not choose a statutory retention period or provide legal advice.

The application stores financial and fiscal artifacts, including Stripe-derived invoices, invoice items, credit transactions, NFSe records, and associated XML/PDF references. Deleting a user currently cascades through several of these records. That is not an acceptable default until an approved retention and anonymization policy exists.

## Current technical guardrail

The account-deletion procedure now checks for invoice, NFSe, or credit-ledger rows before it cancels the subscription or deletes the Better Auth user. When any such record exists, deletion is rejected with `PRECONDITION_FAILED`. The user's authentication sessions and financial/fiscal records remain intact.

This is deliberately fail-closed. It is not the final retention solution and can require support intervention for users with legitimate deletion requests.

## Decisions required

The owner must approve a written policy covering:

- the records that must be retained, the legal basis, and the retention period for each record class;
- whether user identity can be anonymized while invoice/NFSe records remain immutable;
- what happens to Stripe customer/subscription references and payment evidence;
- access controls, audit history, export, deletion requests, backups, and post-retention disposal;
- the operational owner and approval workflow for exceptional requests.

Do not invent a retention duration. Obtain advice from counsel familiar with the applicable Brazilian tax and privacy requirements before implementing a retention schedule.

## Follow-up implementation

After the policy is accepted, add a dedicated anonymization workflow that preserves legally required records, severs unnecessary identifiers, records the operator and reason, and has tests for both retained and eligible-for-erasure records. Until then, keep the deletion guard enabled.
