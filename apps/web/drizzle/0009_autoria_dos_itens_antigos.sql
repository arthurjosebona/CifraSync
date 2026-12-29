-- Itens de antes da 0007 não dizem quem os pôs no repertório, e a regra assume o dono dele. Com isso,
-- a música que um colega pôs no repertório de outra pessoa não abria para edição com "Todos editam".
-- O item nunca alterado ainda guarda o aparelho que o criou: se esse aparelho é do dono da música, e
-- só dele, foi ele quem a pôs. Na dúvida, o item fica como está (ADR 0014).
WITH "device_owner" AS (
	SELECT "device", min("user_id") AS "user_id"
	FROM (
		-- até a edição em grupo existir, só o dono gravava a própria música
		SELECT "updated_by_device" AS "device", "owner_id" AS "user_id" FROM "songs"
		WHERE "updated_at" < '2026-12-26T02:14:59Z'
		UNION
		SELECT "updated_by_device", "user_id" FROM "user_settings"
	) AS "evidence"
	WHERE "device" <> ''
	GROUP BY "device"
	HAVING count(DISTINCT "user_id") = 1
)
UPDATE "setlist_items" AS "i"
SET "added_by" = "s"."owner_id"
FROM "songs" AS "s", "device_owner" AS "d"
WHERE "i"."added_by" IS NULL
	AND "i"."version" = 1
	AND "s"."id" = "i"."song_id"
	AND "d"."device" = "i"."updated_by_device"
	AND "d"."user_id" = "s"."owner_id";
