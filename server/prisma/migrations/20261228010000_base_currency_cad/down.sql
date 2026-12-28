-- Down migration for: base_currency_cad
--
-- LOSSY, slightly: balances go back to US dollars. Plain "$" expenses keep
-- their number, as they did on the way up. Ones in another currency are
-- converted back at the same 1.4356, so they can land a cent off, and ones in
-- US dollars become plain "$" expenses. Any that were entered in Canadian
-- dollars before the up migration stay plain "$" ones.
ALTER TABLE "expenses" DROP CONSTRAINT "expenses_original_all_or_none";

-- One paid in US dollars simply is what was paid. LEAST and GREATEST
-- keep every result a valid amount, so no row can stop the server starting.
CREATE TEMP TABLE "rebased" AS
SELECT "id", "amount" AS "old_amount",
    CASE WHEN "original_currency" = 'USD' THEN "original_amount"
         ELSE LEAST(2147483647, GREATEST(1, ROUND("original_amount"::numeric * "rate" / 1000000)))::int
    END AS "new_amount",
    "rate"::int AS "new_rate"
FROM (
    SELECT *, LEAST(2147483647, GREATEST(1, ROUND("exchange_rate_micros" / 1.4356))) AS "rate"
    FROM "expenses" WHERE "original_currency" IS NOT NULL
) AS "foreign_expenses";

-- Splits keep their proportions and still add up exactly: each is rounded
-- down, then the leftover cents go to whoever lost the most to rounding.
WITH "scaled" AS (
    SELECT s."id", s."expense_id", r."new_amount",
        s."amount_owed"::numeric * r."new_amount" AS "product", r."old_amount"
    FROM "expense_splits" s JOIN "rebased" r ON r."id" = s."expense_id"
), "shares" AS (
    SELECT "id", DIV("product", "old_amount") AS "share",
        "new_amount" - SUM(DIV("product", "old_amount")) OVER (PARTITION BY "expense_id") AS "left_over",
        ROW_NUMBER() OVER (PARTITION BY "expense_id" ORDER BY MOD("product", "old_amount") DESC, "id") AS "place"
    FROM "scaled"
)
UPDATE "expense_splits" s
SET "amount_owed" = "shares"."share" + CASE WHEN "shares"."place" <= "shares"."left_over" THEN 1 ELSE 0 END
FROM "shares" WHERE "shares"."id" = s."id";

UPDATE "expenses" e
SET "amount" = r."new_amount",
    "exchange_rate_micros" = CASE WHEN e."original_currency" = 'USD' THEN NULL ELSE r."new_rate" END,
    "original_amount" = CASE WHEN e."original_currency" = 'USD' THEN NULL ELSE e."original_amount" END,
    "original_currency" = NULLIF(e."original_currency", 'USD')
FROM "rebased" r WHERE r."id" = e."id";

DROP TABLE "rebased";

ALTER TABLE "expenses" ADD CONSTRAINT "expenses_original_all_or_none" CHECK (
    ("original_amount" IS NULL AND "original_currency" IS NULL AND "exchange_rate_micros" IS NULL)
    OR (
        "original_amount" IS NOT NULL AND "original_currency" IS NOT NULL AND "exchange_rate_micros" IS NOT NULL
        AND "original_amount" > 0 AND "exchange_rate_micros" > 0 AND "original_currency" <> 'USD'
    )
);

-- Saved rates are Canadian dollars per unit; emptied so they're fetched again.
DELETE FROM "exchange_rates";
