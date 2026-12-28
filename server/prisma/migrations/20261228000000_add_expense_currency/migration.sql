-- An expense paid in another currency keeps what was actually paid next to
-- the dollar amount. `amount` stays the figure every balance is worked out
-- from; these three columns only say where it came from. All null means the
-- expense was entered in dollars, which is every existing row.
ALTER TABLE "expenses" ADD COLUMN "original_amount" INTEGER,
ADD COLUMN "original_currency" TEXT,
ADD COLUMN "exchange_rate_micros" INTEGER;

-- Not something Prisma can express: either all three are set or none is, so
-- there is never an amount without a currency to read it in.
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_original_all_or_none" CHECK (
    ("original_amount" IS NULL AND "original_currency" IS NULL AND "exchange_rate_micros" IS NULL)
    OR (
        "original_amount" IS NOT NULL AND "original_currency" IS NOT NULL AND "exchange_rate_micros" IS NOT NULL
        AND "original_amount" > 0 AND "exchange_rate_micros" > 0 AND "original_currency" <> 'USD'
    )
);

-- The latest known rate for each currency, so the app keeps working when the
-- rates service doesn't.
CREATE TABLE "exchange_rates" (
    "currency" TEXT NOT NULL,
    "rate_micros" INTEGER NOT NULL,
    "rate_date" TEXT NOT NULL,
    "fetched_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "exchange_rates_pkey" PRIMARY KEY ("currency")
);
