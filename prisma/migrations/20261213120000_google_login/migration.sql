-- Google sign-in: accounts created with Google have no password.
ALTER TABLE "User" ALTER COLUMN "passwordHash" DROP NOT NULL;
ALTER TABLE "User" ALTER COLUMN "passwordSalt" DROP NOT NULL;
ALTER TABLE "User" ADD COLUMN "googleSub" VARCHAR(64);
CREATE UNIQUE INDEX "User_googleSub_key" ON "User"("googleSub");
