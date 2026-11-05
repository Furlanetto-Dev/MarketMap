CREATE TABLE "us_daily_closes" (
	"ticker" text NOT NULL,
	"date" date NOT NULL,
	"close" numeric(18, 6) NOT NULL,
	CONSTRAINT "us_daily_closes_ticker_date_pk" PRIMARY KEY("ticker","date")
);
--> statement-breakpoint
CREATE TABLE "us_history_syncs" (
	"ticker" text PRIMARY KEY NOT NULL,
	"synced_on" date NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
