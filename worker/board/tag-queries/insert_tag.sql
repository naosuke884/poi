-- 上限と名前の重なりの確認を insert と同じ文で行う (先に確かめるだけだと、同時に来た登録が両方通って上限を超える)
insert into tag (id, user_id, name, icon, created_at)
select :id, :user_id, :name, :icon, :created_at
where (select count(*) from tag where user_id = :user_id) < :max_registered
  and not exists (select 1 from tag where user_id = :user_id and name = :name)
