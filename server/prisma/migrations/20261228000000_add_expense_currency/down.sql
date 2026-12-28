-- Down migration for: add_expense_currency
--
-- LOSSY: expenses paid in another currency forget the original amount, the
-- currency and the rate. Their dollar amounts and splits are untouched, so
-- every balance stays exactly as it was. The saved exchange rates are a
-- cache and are simply fetched again.
DROP TABLE IF EXISTS "exchange_rates";
ALTER TABLE "expenses" DROP CONSTRAINT IF EXISTS "expenses_original_all_or_none";
ALTER TABLE "expenses" DROP COLUMN IF EXISTS "exchange_rate_micros",
DROP COLUMN IF EXISTS "original_currency",
DROP COLUMN IF EXISTS "original_amount";
