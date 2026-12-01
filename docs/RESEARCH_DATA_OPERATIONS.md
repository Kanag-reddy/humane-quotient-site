# HuQ research data operations

This application records consent and operational events, but it does not itself configure MongoDB Atlas backups or establish legal compliance. The university's legal and IT offices must review the privacy notice, retention periods, access controls, and applicable DPDP obligations before collecting research data.

## Owner access

Add `OWNER_EMAILS` to the Vercel Production environment as a comma-separated list of existing administrator account emails. Identified exports and participant anonymisation/deletion are denied until the allowlist is configured. Do not put credentials in this variable. Redeploy after changing Vercel environment variables.

## Atlas backup and restore runbook

Backups must be configured and verified in the MongoDB Atlas project that hosts the HuQ database:

1. In Atlas, open the production cluster's **Backup** settings and enable Cloud Backup. Recommended starting point: daily snapshots retained for 30 days, subject to Atlas tier availability and university approval; use point-in-time recovery when the Atlas tier and research risk require it.
2. Limit backup and restore permissions to the university's designated database operators. Keep Atlas credentials outside this repository and Vercel source files.
3. Confirm that a recent snapshot completed successfully before relying on it. Atlas backup configuration is not reported automatically by this application.
4. At least monthly and after material database changes, restore a snapshot to a separate, access-restricted test cluster. Never restore over production for a routine test.
5. Verify the restored database name, user and submission counts, representative answer arrays and score records, consent metadata, indexes, and that the application can read the restored data using a test deployment.
6. Record the snapshot date, restore date, operator, verification results, and any corrective action in the university's approved operations record. Remove the isolated test cluster and any temporary credentials after the test.

Set the schedule and restore-test cadence with university IT; this repository cannot confirm that either is active.

## Failed submissions

The browser retries a save three times with the same submission ID. If the API remains unreachable, it holds the response in that browser session and retries saving it when connectivity returns. If the browser is closed before it can reach MongoDB, the response may not be recorded; a separate durable queue would be needed to guarantee recovery.

## Consent and privacy actions

`huq-privacy-v1-provisional` is a provisional English consent notice, not legal advice or a compliance determination. The site currently tells participants that the notice is in English. Do not begin a study until the university approves the exact notice, translations, purposes, retention and deletion rules. The recorded consent version and timestamp are stored with each submission.

Anonymisation removes identity, demographic details, account links, raw answers, and reported failed-save copies while retaining the score record and a persistent participant ID for research. Because that ID supports linking records over time, the "anonymized" exports are pseudonymized and must not be assumed to meet a legal standard of irreversible anonymisation without university review. Deletion removes the participant's submissions, reported failed saves, and (where applicable) their non-admin account. Both actions are restricted to `OWNER_EMAILS` and logged in the audit collection.

