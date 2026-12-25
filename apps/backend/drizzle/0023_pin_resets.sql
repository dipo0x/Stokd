-- When the PIN's wrong tries were last cleared without the PIN itself (Face ID on the phone, which the server
-- can't see). routes/users.ts allows that once a day, so a stolen session can't keep clearing the count and
-- work through all 10,000 PINs.
ALTER TABLE "users" ADD COLUMN "pin_reset_at" timestamp with time zone;
