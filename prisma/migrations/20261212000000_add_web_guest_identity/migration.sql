-- Add the optional web guest identity. Telegram customers keep this column NULL;
-- web guests keep "telegramUserId" NULL. A nullable unique index gives each
-- browser guest one customer row while still allowing many NULL rows.
ALTER TABLE "Customer" ADD COLUMN "webGuestId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Customer_webGuestId_key" ON "Customer"("webGuestId");
