-- 同じ名前のタグがもうあれば変えない (一意のインデックスの違反で失敗させない)
update tag set name = :name, icon = :icon
where user_id = :user_id
  and id = :id
  and not exists (select 1 from tag where user_id = :user_id and name = :name)
