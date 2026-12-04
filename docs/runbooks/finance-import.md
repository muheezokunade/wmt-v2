# Import legacy Money records

Run the live cutover only after Muheez approves it. Use synthetic records for staging and keep the old project read-only. The target's approved identity mapping must supply the old `public.users.id` and the new active WMT membership's `user_id`. Do not map by email in this step or include more than one source member in a bundle.

For each member, use the approved read-only export process to collect rows from `fin_accounts`, `fin_categories`, `fin_transactions`, `fin_budgets`, `fin_budget_allocations`, `fin_savings_goals`, `fin_savings_contributions`, `fin_debts`, `fin_debt_payments`, `fin_financial_goals`, `fin_reviews` and `fin_reminder_preferences`. Restrict every query to the mapped old `user_id`. Build one JSON array of items shaped like `{"table":"fin_transactions","row":{…}}` with original columns and IDs. Keep the bundle inside the migration environment and avoid logging the request or the member's data.

Call the destination RPC `import_legacy_money` with `p_space`, `p_member`, `p_legacy_user`, and `p_rows` using the approved migration runner's service-role credential. It validates the source member, inserts the bundle in one transaction, and safely accepts a retry. The response contains counts only.

Verify the source and destination record counts on synthetic data before cutover. Check the entry count and month totals, including savings transfers, linked contributions and non-NGN accounts. Legacy records are preserved in the member's data export. Money shows only NGN transactions. Legacy records in another currency or with an unresolved account link stay in the export with their original amounts. Do not convert them at a guessed rate.
