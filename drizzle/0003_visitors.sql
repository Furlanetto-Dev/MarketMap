CREATE TABLE "visitors" (
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"ip" "inet",
	"user_agent" text,
	"discord_username" text,
	"discord_global_name" text,
	"discord_guild_nick" text,
	"discord_guild_id" text,
	"visits" integer DEFAULT 1 NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "visitors_kind_key_pk" PRIMARY KEY("kind","key")
);
