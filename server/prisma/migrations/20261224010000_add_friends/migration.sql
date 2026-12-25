-- CreateTable
CREATE TABLE "friendships" (
    "id" SERIAL NOT NULL,
    "user_a_id" INTEGER NOT NULL,
    "user_b_id" INTEGER NOT NULL,
    "requested_by" INTEGER NOT NULL,
    "accepted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "friendships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "friend_links" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "friend_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "friendships_user_b_id_idx" ON "friendships"("user_b_id");

-- CreateIndex
CREATE UNIQUE INDEX "friendships_user_a_id_user_b_id_key" ON "friendships"("user_a_id", "user_b_id");

-- CreateIndex
CREATE UNIQUE INDEX "friend_links_token_hash_key" ON "friend_links"("token_hash");

-- CreateIndex
CREATE INDEX "friend_links_user_id_idx" ON "friend_links"("user_id");

-- AddForeignKey
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_user_a_id_fkey" FOREIGN KEY ("user_a_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_user_b_id_fkey" FOREIGN KEY ("user_b_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friend_links" ADD CONSTRAINT "friend_links_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Constraints Prisma's schema language can't express. The pair is always
-- stored smaller id first, which is what lets the unique index above treat
-- "A asked B" and "B asked A" as the same row; and whoever asked has to be
-- one of the two people in it. The application code maintains both, but a
-- bug there should fail loudly here rather than store a second, reversed
-- copy of a friendship.
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_ordered_pair" CHECK ("user_a_id" < "user_b_id");
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_requested_by_member" CHECK ("requested_by" IN ("user_a_id", "user_b_id"));
