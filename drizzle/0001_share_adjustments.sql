CREATE TABLE "b3_share_events" (
	"ticker" text NOT NULL,
	"last_date_with" date NOT NULL,
	"kind" text NOT NULL,
	"shares_multiplier" numeric(30, 12) NOT NULL,
	CONSTRAINT "b3_share_events_ticker_last_date_with_kind_pk" PRIMARY KEY("ticker","last_date_with","kind")
);
--> statement-breakpoint
CREATE TABLE "share_adjustments" (
	"ticker" text NOT NULL,
	"last_date_with" date NOT NULL,
	"shares_multiplier" numeric(30, 12) NOT NULL,
	"source" text NOT NULL,
	CONSTRAINT "share_adjustments_ticker_last_date_with_pk" PRIMARY KEY("ticker","last_date_with")
);
--> statement-breakpoint
ALTER TABLE "daily_closes" ALTER COLUMN "adjusted_close" SET DATA TYPE numeric(30, 12);--> statement-breakpoint
ALTER TABLE "daily_closes" ADD COLUMN "financial_volume" numeric(24, 2);