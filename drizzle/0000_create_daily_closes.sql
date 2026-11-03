CREATE TABLE "daily_closes" (
	"ticker" text NOT NULL,
	"date" date NOT NULL,
	"close" numeric(18, 6) NOT NULL,
	"adjusted_close" numeric(18, 6) NOT NULL,
	"source" text NOT NULL,
	CONSTRAINT "daily_closes_ticker_date_pk" PRIMARY KEY("ticker","date")
);
