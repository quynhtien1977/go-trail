ALTER TABLE "departure_staff"
  ADD COLUMN "agreed_fee" numeric(14,0)
  CHECK ("agreed_fee" >= 0);
