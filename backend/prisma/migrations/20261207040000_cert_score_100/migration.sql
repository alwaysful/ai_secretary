-- 유용도 0~10 → 0~100 (사용자가 고친 값 ×10)
UPDATE "CertPref" SET "userScore" = ROUND(("userScore" * 10)::numeric, 1) WHERE "userScore" IS NOT NULL AND "userScore" <= 10;
