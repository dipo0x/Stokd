-- Whether other people can see this person's holdings, amounts and performance (GET /v1/users/:handle/portfolio
-- and its history), and find them ranked by what they invested. On by default, as portfolios have always been;
-- the person can switch it off in Settings. They always see their own.
ALTER TABLE "users" ADD COLUMN "portfolio_public" boolean DEFAULT true NOT NULL;
