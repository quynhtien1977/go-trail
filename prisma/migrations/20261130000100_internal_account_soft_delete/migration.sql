ALTER TABLE "users"
    ADD COLUMN "deleted_at" TIMESTAMPTZ(6),
    ADD CONSTRAINT "users_deleted_at_requires_locked_check"
        CHECK ("deleted_at" IS NULL OR "status" = 'Locked');
