CREATE TABLE "sub_mt5_accounts" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"broker" text NOT NULL,
	"mt5_login" text NOT NULL,
	"mt5_server" text NOT NULL,
	"mt5_password_enc" text NOT NULL,
	"lot_size" text NOT NULL,
	"consent_accepted" boolean DEFAULT false NOT NULL,
	"consent_accepted_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"admin_note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sub_mt5_accounts_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "sub_sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sub_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"mtn_number" text DEFAULT '' NOT NULL,
	"mtn_name" text DEFAULT '' NOT NULL,
	"airtel_number" text DEFAULT '' NOT NULL,
	"airtel_name" text DEFAULT '' NOT NULL,
	"zamtel_number" text DEFAULT '' NOT NULL,
	"zamtel_name" text DEFAULT '' NOT NULL,
	"binance_uid" text DEFAULT '' NOT NULL,
	"binance_usdt_address" text DEFAULT '' NOT NULL,
	"binance_usdt_network" text DEFAULT 'TRC20' NOT NULL,
	"admin_whatsapp_number" text DEFAULT '' NOT NULL,
	"payment_instructions" text DEFAULT '' NOT NULL,
	"telegram_channel_link" text DEFAULT '' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sub_trial_registry" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"phone" text NOT NULL,
	"used_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sub_trial_registry_email_unique" UNIQUE("email"),
	CONSTRAINT "sub_trial_registry_phone_unique" UNIQUE("phone")
);
--> statement-breakpoint
CREATE TABLE "sub_users" (
	"id" serial PRIMARY KEY NOT NULL,
	"full_name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" text DEFAULT 'user' NOT NULL,
	"plan" text DEFAULT 'FREE_TRIAL' NOT NULL,
	"trial_used" boolean DEFAULT true NOT NULL,
	"subscription_expires_at" timestamp with time zone NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sub_users_email_unique" UNIQUE("email"),
	CONSTRAINT "sub_users_phone_unique" UNIQUE("phone")
);
--> statement-breakpoint
ALTER TABLE "sub_mt5_accounts" ADD CONSTRAINT "sub_mt5_accounts_user_id_sub_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."sub_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sub_sessions" ADD CONSTRAINT "sub_sessions_user_id_sub_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."sub_users"("id") ON DELETE cascade ON UPDATE no action;