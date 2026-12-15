-- 登録済みのタグ (登録した順)。API はこの形の配列をそのまま返す
select id, name, icon
from tag
where user_id = :user_id
order by created_at, name
