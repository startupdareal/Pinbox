-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "GoogleAccountStatus" AS ENUM ('ACTIVE', 'NEEDS_RECONNECT', 'DISCONNECTED');

-- CreateEnum
CREATE TYPE "SyncState" AS ENUM ('IDLE', 'FIRST_SYNC', 'SYNCING', 'ERROR');

-- CreateEnum
CREATE TYPE "SyncFrequency" AS ENUM ('EVERY_15_MIN', 'HOURLY', 'TWICE_DAILY');

-- CreateEnum
CREATE TYPE "AiLanguage" AS ENUM ('PT_BR', 'EN', 'ES');

-- CreateEnum
CREATE TYPE "LlmProvider" AS ENUM ('ANTHROPIC', 'OPENAI', 'GEMINI', 'AZURE_OPENAI', 'OLLAMA', 'OPENAI_COMPATIBLE');

-- CreateEnum
CREATE TYPE "LlmConnectionStatus" AS ENUM ('NOT_CONFIGURED', 'CONNECTED', 'ERROR');

-- CreateEnum
CREATE TYPE "LlmErrorKind" AS ENUM ('AUTH', 'MODEL_NOT_FOUND', 'UNREACHABLE', 'RATE_LIMITED', 'INVALID_OUTPUT', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "AnalysisState" AS ENUM ('PENDING', 'DONE', 'FAILED', 'NOT_NEEDED');

-- CreateEnum
CREATE TYPE "NoteCategory" AS ENUM ('NEEDS_REPLY', 'NEEDS_ACTION', 'DEADLINE', 'GOOD_TO_KNOW', 'SKIPPED');

-- CreateEnum
CREATE TYPE "SkipReason" AS ENUM ('NEWSLETTER', 'NOTIFICATION', 'RECEIPT', 'PROMOTION', 'OTHER');

-- CreateEnum
CREATE TYPE "ActionKind" AS ENUM ('FORM', 'DOWNLOAD', 'SIGN', 'PAY', 'BOOK', 'OTHER');

-- CreateEnum
CREATE TYPE "NoteStatus" AS ENUM ('OPEN', 'DONE', 'EXPIRED');

-- CreateEnum
CREATE TYPE "NoteOverride" AS ENUM ('NONE', 'NOT_IMPORTANT', 'SHOULD_BE_ON_BOARD');

-- CreateEnum
CREATE TYPE "CompanySource" AS ENUM ('DOMAIN', 'LLM');

-- CreateEnum
CREATE TYPE "BoardBuildState" AS ENUM ('BUILDING', 'READY', 'FAILED');

-- CreateEnum
CREATE TYPE "FeedbackKind" AS ENUM ('NOT_IMPORTANT', 'DONE', 'SHOULD_BE_ON_BOARD');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "name" TEXT,
    "email" TEXT NOT NULL,
    "email_verified" TIMESTAMPTZ(3),
    "image" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "session_token" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "expires" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "google_accounts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "google_sub" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "refresh_token_enc" TEXT,
    "access_token_enc" TEXT,
    "access_token_expires_at" TIMESTAMPTZ(3),
    "scope" TEXT NOT NULL,
    "status" "GoogleAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "history_id" BIGINT,
    "sync_state" "SyncState" NOT NULL DEFAULT 'IDLE',
    "first_sync_started_at" TIMESTAMPTZ(3),
    "first_sync_completed_at" TIMESTAMPTZ(3),
    "last_synced_at" TIMESTAMPTZ(3),
    "last_sync_error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "google_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings" (
    "user_id" UUID NOT NULL,
    "show_needs_reply" BOOLEAN NOT NULL DEFAULT true,
    "show_needs_action" BOOLEAN NOT NULL DEFAULT true,
    "show_deadlines" BOOLEAN NOT NULL DEFAULT true,
    "show_good_to_know" BOOLEAN NOT NULL DEFAULT true,
    "show_newsletters" BOOLEAN NOT NULL DEFAULT false,
    "sync_frequency" "SyncFrequency" NOT NULL DEFAULT 'HOURLY',
    "daily_summary_time" TEXT NOT NULL DEFAULT '08:00',
    "ai_language" "AiLanguage" NOT NULL DEFAULT 'PT_BR',
    "time_zone" TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
    "tilt_notes" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "llm_connections" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" "LlmProvider" NOT NULL,
    "model" TEXT,
    "base_url" TEXT,
    "deployment" TEXT,
    "api_key_enc" TEXT,
    "api_key_last4" TEXT,
    "status" "LlmConnectionStatus" NOT NULL DEFAULT 'NOT_CONFIGURED',
    "last_error" "LlmErrorKind",
    "last_checked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "llm_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "threads" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "gmail_thread_id" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "message_count" INTEGER NOT NULL,
    "first_message_at" TIMESTAMPTZ(3) NOT NULL,
    "last_message_at" TIMESTAMPTZ(3) NOT NULL,
    "last_inbound_at" TIMESTAMPTZ(3),
    "user_replied" BOOLEAN NOT NULL DEFAULT false,
    "history_id" BIGINT,
    "analyzed_history_id" BIGINT,
    "analysis_state" "AnalysisState" NOT NULL DEFAULT 'PENDING',
    "analysis_attempts" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "threads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messages" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "thread_id" UUID NOT NULL,
    "gmail_message_id" TEXT NOT NULL,
    "sent_at" TIMESTAMPTZ(3) NOT NULL,
    "from_name" TEXT,
    "from_email" TEXT NOT NULL,
    "to_addresses" JSONB NOT NULL DEFAULT '[]',
    "cc_addresses" JSONB NOT NULL DEFAULT '[]',
    "label_ids" TEXT[],
    "is_from_user" BOOLEAN NOT NULL,
    "attachment_names" TEXT[],
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notes" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "thread_id" UUID NOT NULL,
    "llm_category" "NoteCategory" NOT NULL,
    "category" "NoteCategory" NOT NULL,
    "skip_reason" "SkipReason",
    "action_kind" "ActionKind",
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "task" TEXT,
    "due_date" DATE,
    "output" JSONB,
    "status" "NoteStatus" NOT NULL DEFAULT 'OPEN',
    "override" "NoteOverride" NOT NULL DEFAULT 'NONE',
    "prompt_version" TEXT,
    "llm_provider" "LlmProvider",
    "llm_model" TEXT,
    "sort_at" TIMESTAMPTZ(3) NOT NULL,
    "status_changed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contacts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "company" TEXT,
    "company_source" "CompanySource",
    "last_email_at" TIMESTAMPTZ(3) NOT NULL,
    "emails_from_user" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "thread_contacts" (
    "thread_id" UUID NOT NULL,
    "contact_id" UUID NOT NULL,

    CONSTRAINT "thread_contacts_pkey" PRIMARY KEY ("thread_id","contact_id")
);

-- CreateTable
CREATE TABLE "custom_boards" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "goal" TEXT NOT NULL,
    "build_state" "BoardBuildState" NOT NULL DEFAULT 'BUILDING',
    "built_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "custom_boards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "custom_board_pins" (
    "board_id" UUID NOT NULL,
    "thread_id" UUID NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "prompt_version" TEXT NOT NULL,
    "pinned_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "custom_board_pins_pkey" PRIMARY KEY ("board_id","thread_id")
);

-- CreateTable
CREATE TABLE "feedback_events" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "thread_id" UUID,
    "kind" "FeedbackKind" NOT NULL,
    "category" "NoteCategory" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feedback_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_summaries" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "period_start" TIMESTAMPTZ(3) NOT NULL,
    "period_end" TIMESTAMPTZ(3) NOT NULL,
    "text" TEXT NOT NULL,
    "on_board_count" INTEGER NOT NULL,
    "skipped_count" INTEGER NOT NULL,
    "prompt_version" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_summaries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_session_token_key" ON "sessions"("session_token");

-- CreateIndex
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "google_accounts_user_id_key" ON "google_accounts"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "google_accounts_google_sub_key" ON "google_accounts"("google_sub");

-- CreateIndex
CREATE UNIQUE INDEX "llm_connections_user_id_key" ON "llm_connections"("user_id");

-- CreateIndex
CREATE INDEX "threads_user_id_last_message_at_idx" ON "threads"("user_id", "last_message_at" DESC);

-- CreateIndex
CREATE INDEX "threads_user_id_analysis_state_idx" ON "threads"("user_id", "analysis_state");

-- CreateIndex
CREATE UNIQUE INDEX "threads_user_id_gmail_thread_id_key" ON "threads"("user_id", "gmail_thread_id");

-- CreateIndex
CREATE INDEX "messages_thread_id_sent_at_idx" ON "messages"("thread_id", "sent_at");

-- CreateIndex
CREATE UNIQUE INDEX "messages_user_id_gmail_message_id_key" ON "messages"("user_id", "gmail_message_id");

-- CreateIndex
CREATE UNIQUE INDEX "notes_thread_id_key" ON "notes"("thread_id");

-- CreateIndex
CREATE INDEX "notes_user_id_status_category_sort_at_idx" ON "notes"("user_id", "status", "category", "sort_at" DESC);

-- CreateIndex
CREATE INDEX "contacts_user_id_last_email_at_idx" ON "contacts"("user_id", "last_email_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "contacts_user_id_email_key" ON "contacts"("user_id", "email");

-- CreateIndex
CREATE INDEX "thread_contacts_contact_id_idx" ON "thread_contacts"("contact_id");

-- CreateIndex
CREATE INDEX "custom_boards_user_id_created_at_idx" ON "custom_boards"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "custom_board_pins_thread_id_idx" ON "custom_board_pins"("thread_id");

-- CreateIndex
CREATE INDEX "feedback_events_user_id_created_at_idx" ON "feedback_events"("user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "daily_summaries_user_id_date_key" ON "daily_summaries"("user_id", "date");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "google_accounts" ADD CONSTRAINT "google_accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settings" ADD CONSTRAINT "settings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "llm_connections" ADD CONSTRAINT "llm_connections_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "threads" ADD CONSTRAINT "threads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notes" ADD CONSTRAINT "notes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notes" ADD CONSTRAINT "notes_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "thread_contacts" ADD CONSTRAINT "thread_contacts_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "thread_contacts" ADD CONSTRAINT "thread_contacts_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custom_boards" ADD CONSTRAINT "custom_boards_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custom_board_pins" ADD CONSTRAINT "custom_board_pins_board_id_fkey" FOREIGN KEY ("board_id") REFERENCES "custom_boards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custom_board_pins" ADD CONSTRAINT "custom_board_pins_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feedback_events" ADD CONSTRAINT "feedback_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feedback_events" ADD CONSTRAINT "feedback_events_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "threads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_summaries" ADD CONSTRAINT "daily_summaries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
