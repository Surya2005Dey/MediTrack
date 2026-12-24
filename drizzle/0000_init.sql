CREATE TYPE "public"."adjustment_reason" AS ENUM('supplier_return', 'expired', 'damaged', 'count_correction');--> statement-breakpoint
CREATE TYPE "public"."notification_type" AS ENUM('expired', 'expiring', 'at_risk', 'low_stock', 'return_window');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('owner', 'staff');--> statement-breakpoint
CREATE TABLE "adjustments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pharmacy_id" uuid NOT NULL,
	"medicine_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"medicine_name" text NOT NULL,
	"batch_no" text NOT NULL,
	"reason" "adjustment_reason" NOT NULL,
	"quantity" integer NOT NULL,
	"value" bigint NOT NULL,
	"note" text,
	"created_by" uuid NOT NULL,
	"created_by_name" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "adjustments_quantity_positive" CHECK ("adjustments"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pharmacy_id" uuid NOT NULL,
	"medicine_id" uuid NOT NULL,
	"supplier_id" uuid,
	"batch_no" text NOT NULL,
	"expiry_date" date NOT NULL,
	"quantity" integer NOT NULL,
	"cost_price" integer NOT NULL,
	"sell_price" integer NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "batches_tenant_id_key" UNIQUE("pharmacy_id","id"),
	CONSTRAINT "batches_number_key" UNIQUE("pharmacy_id","medicine_id","batch_no"),
	CONSTRAINT "batches_quantity_positive" CHECK ("batches"."quantity" >= 0),
	CONSTRAINT "batches_price_positive" CHECK ("batches"."cost_price" >= 0 and "batches"."sell_price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "medicines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pharmacy_id" uuid NOT NULL,
	"name" text NOT NULL,
	"generic_name" text,
	"form" text DEFAULT 'Tablet' NOT NULL,
	"unit" text DEFAULT 'tablet' NOT NULL,
	"shelf" text,
	"reorder_level" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "medicines_tenant_id_key" UNIQUE("pharmacy_id","id"),
	CONSTRAINT "medicines_reorder_positive" CHECK ("medicines"."reorder_level" >= 0)
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pharmacy_id" uuid NOT NULL,
	"key" text NOT NULL,
	"type" "notification_type" NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"medicine_id" uuid,
	"read" boolean DEFAULT false NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "notifications_condition_key" UNIQUE("pharmacy_id","key")
);
--> statement-breakpoint
CREATE TABLE "pharmacies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"address" text,
	"currency" text DEFAULT 'INR' NOT NULL,
	"timezone" text DEFAULT 'Asia/Kolkata' NOT NULL,
	"expiry_alert_days" integer DEFAULT 90 NOT NULL,
	"cover_days" integer DEFAULT 30 NOT NULL,
	"bill_seq" integer DEFAULT 0 NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_lines" (
	"purchase_id" uuid NOT NULL,
	"pharmacy_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"medicine_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"medicine_name" text NOT NULL,
	"batch_no" text NOT NULL,
	"expiry_date" date NOT NULL,
	"quantity" integer NOT NULL,
	"cost_price" integer NOT NULL,
	"sell_price" integer NOT NULL,
	CONSTRAINT "purchase_lines_purchase_id_line_no_pk" PRIMARY KEY("purchase_id","line_no"),
	CONSTRAINT "purchase_lines_quantity_positive" CHECK ("purchase_lines"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "purchases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pharmacy_id" uuid NOT NULL,
	"supplier_id" uuid,
	"supplier_name" text,
	"invoice_no" text,
	"total_cost" bigint NOT NULL,
	"created_by" uuid NOT NULL,
	"created_by_name" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "purchases_tenant_id_key" UNIQUE("pharmacy_id","id")
);
--> statement-breakpoint
CREATE TABLE "sale_lines" (
	"sale_id" uuid NOT NULL,
	"pharmacy_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"medicine_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"medicine_name" text NOT NULL,
	"batch_no" text NOT NULL,
	"expiry_date" date NOT NULL,
	"quantity" integer NOT NULL,
	"cost_price" integer NOT NULL,
	"sell_price" integer NOT NULL,
	CONSTRAINT "sale_lines_sale_id_line_no_pk" PRIMARY KEY("sale_id","line_no"),
	CONSTRAINT "sale_lines_quantity_positive" CHECK ("sale_lines"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "sales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pharmacy_id" uuid NOT NULL,
	"bill_no" integer NOT NULL,
	"customer_name" text,
	"total_amount" bigint NOT NULL,
	"total_cost" bigint NOT NULL,
	"created_by" uuid NOT NULL,
	"created_by_name" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "sales_tenant_id_key" UNIQUE("pharmacy_id","id"),
	CONSTRAINT "sales_bill_key" UNIQUE("pharmacy_id","bill_no")
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pharmacy_id" uuid NOT NULL,
	"name" text NOT NULL,
	"contact_person" text,
	"phone" text,
	"email" text,
	"lead_time_days" integer DEFAULT 3 NOT NULL,
	"return_window_days" integer DEFAULT 60 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "suppliers_tenant_id_key" UNIQUE("pharmacy_id","id"),
	CONSTRAINT "suppliers_days_positive" CHECK ("suppliers"."lead_time_days" >= 0 and "suppliers"."return_window_days" >= 0)
);
--> statement-breakpoint
CREATE TABLE "throttles" (
	"id" text PRIMARY KEY NOT NULL,
	"count" integer NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pharmacy_id" uuid NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" "user_role" NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"session_version" integer DEFAULT 0 NOT NULL,
	"reset_token_hash" text,
	"reset_expires" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "users_email_key" UNIQUE("email"),
	CONSTRAINT "users_email_lowercase" CHECK ("users"."email" = lower("users"."email"))
);
--> statement-breakpoint
ALTER TABLE "adjustments" ADD CONSTRAINT "adjustments_pharmacy_id_pharmacies_id_fk" FOREIGN KEY ("pharmacy_id") REFERENCES "public"."pharmacies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "adjustments" ADD CONSTRAINT "adjustments_medicine_fk" FOREIGN KEY ("pharmacy_id","medicine_id") REFERENCES "public"."medicines"("pharmacy_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "adjustments" ADD CONSTRAINT "adjustments_batch_fk" FOREIGN KEY ("pharmacy_id","batch_id") REFERENCES "public"."batches"("pharmacy_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batches" ADD CONSTRAINT "batches_pharmacy_id_pharmacies_id_fk" FOREIGN KEY ("pharmacy_id") REFERENCES "public"."pharmacies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batches" ADD CONSTRAINT "batches_medicine_fk" FOREIGN KEY ("pharmacy_id","medicine_id") REFERENCES "public"."medicines"("pharmacy_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batches" ADD CONSTRAINT "batches_supplier_fk" FOREIGN KEY ("pharmacy_id","supplier_id") REFERENCES "public"."suppliers"("pharmacy_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "medicines" ADD CONSTRAINT "medicines_pharmacy_id_pharmacies_id_fk" FOREIGN KEY ("pharmacy_id") REFERENCES "public"."pharmacies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_pharmacy_id_pharmacies_id_fk" FOREIGN KEY ("pharmacy_id") REFERENCES "public"."pharmacies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_medicine_fk" FOREIGN KEY ("pharmacy_id","medicine_id") REFERENCES "public"."medicines"("pharmacy_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_lines" ADD CONSTRAINT "purchase_lines_pharmacy_id_pharmacies_id_fk" FOREIGN KEY ("pharmacy_id") REFERENCES "public"."pharmacies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_lines" ADD CONSTRAINT "purchase_lines_purchase_fk" FOREIGN KEY ("pharmacy_id","purchase_id") REFERENCES "public"."purchases"("pharmacy_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_lines" ADD CONSTRAINT "purchase_lines_medicine_fk" FOREIGN KEY ("pharmacy_id","medicine_id") REFERENCES "public"."medicines"("pharmacy_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_lines" ADD CONSTRAINT "purchase_lines_batch_fk" FOREIGN KEY ("pharmacy_id","batch_id") REFERENCES "public"."batches"("pharmacy_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_pharmacy_id_pharmacies_id_fk" FOREIGN KEY ("pharmacy_id") REFERENCES "public"."pharmacies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_supplier_fk" FOREIGN KEY ("pharmacy_id","supplier_id") REFERENCES "public"."suppliers"("pharmacy_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_pharmacy_id_pharmacies_id_fk" FOREIGN KEY ("pharmacy_id") REFERENCES "public"."pharmacies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_sale_fk" FOREIGN KEY ("pharmacy_id","sale_id") REFERENCES "public"."sales"("pharmacy_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_medicine_fk" FOREIGN KEY ("pharmacy_id","medicine_id") REFERENCES "public"."medicines"("pharmacy_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_batch_fk" FOREIGN KEY ("pharmacy_id","batch_id") REFERENCES "public"."batches"("pharmacy_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_pharmacy_id_pharmacies_id_fk" FOREIGN KEY ("pharmacy_id") REFERENCES "public"."pharmacies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_pharmacy_id_pharmacies_id_fk" FOREIGN KEY ("pharmacy_id") REFERENCES "public"."pharmacies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_pharmacy_id_pharmacies_id_fk" FOREIGN KEY ("pharmacy_id") REFERENCES "public"."pharmacies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "adjustments_date_idx" ON "adjustments" USING btree ("pharmacy_id","created_at");--> statement-breakpoint
CREATE INDEX "batches_expiry_idx" ON "batches" USING btree ("pharmacy_id","medicine_id","expiry_date");--> statement-breakpoint
CREATE UNIQUE INDEX "medicines_name_key" ON "medicines" USING btree ("pharmacy_id",lower("name"));--> statement-breakpoint
CREATE INDEX "purchase_lines_medicine_idx" ON "purchase_lines" USING btree ("pharmacy_id","medicine_id");--> statement-breakpoint
CREATE INDEX "purchase_lines_batch_idx" ON "purchase_lines" USING btree ("pharmacy_id","batch_no");--> statement-breakpoint
CREATE INDEX "purchases_date_idx" ON "purchases" USING btree ("pharmacy_id","created_at");--> statement-breakpoint
CREATE INDEX "sale_lines_medicine_idx" ON "sale_lines" USING btree ("pharmacy_id","medicine_id");--> statement-breakpoint
CREATE INDEX "sale_lines_batch_idx" ON "sale_lines" USING btree ("pharmacy_id","batch_no");--> statement-breakpoint
CREATE INDEX "sales_date_idx" ON "sales" USING btree ("pharmacy_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "suppliers_name_key" ON "suppliers" USING btree ("pharmacy_id",lower("name"));--> statement-breakpoint
CREATE INDEX "throttles_expiry_idx" ON "throttles" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "users_pharmacy_idx" ON "users" USING btree ("pharmacy_id");--> statement-breakpoint
CREATE INDEX "users_reset_token_idx" ON "users" USING btree ("reset_token_hash");