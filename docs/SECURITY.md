# Защита от ботов и злоупотреблений

## Что включено
- **Регистрация** (`supabase/functions/signup`): только с доменов из `ALLOWED_ORIGINS`
  (по умолчанию amber-tails.vercel.app и localhost), скрытое поле-ловушка `website`,
  лимит 3 регистрации в час с одного IP и 60 в час всего (`public.signup_rate`),
  пароль 8–72 символа, ограничение размера запроса.
- **Капча Cloudflare Turnstile** — обязательна: `TURNSTILE_SECRET_KEY` в секретах edge-функций Supabase и
  `VITE_TURNSTILE_SITE_KEY` в переменных Vercel (нужен новый деплой). Без секрета или ключа service role
  функция `signup` не создаёт аккаунты и отвечает 503 «Регистрация временно закрыта».
- **`/api/game`**: 30 запросов в минуту на игрока (`public.game_rate`, в базе),
  120 в минуту с одного IP (в памяти инстанса), белый список действий,
  лимит тела 4 КБ, битый JSON даёт 400, внутренние ошибки базы не уходят клиенту.
- **RPC игры** вызываются с JWT игрока; после миграции 0004 роль `anon` их вызвать не может.
  Секрет `GAME_SERVER_SECRET` остаётся вторым замком.
- **Без ключей сервер не работает «наполовину»**: если в Vercel нет `SUPABASE_URL`/`VITE_SUPABASE_URL`,
  ключа anon, `SUPABASE_SERVICE_ROLE_KEY` или `GAME_SERVER_SECRET`, функции `/api/game`, `/api/world`,
  `/api/arena`, `/api/influence` отвечают 503 `server_not_configured`, а в логе Vercel пишут, какой
  переменной нет (`[config] ... missing: ...`). Значения никогда не логируются (`api/_lib/env.ts`).
- **Страница «Безопасность»** (вкладка «Модерация», видна только администратору): `/api/security`
  проверяет переменные сервера, капчу, секрет игры, число администраторов, RLS, закрытость серверных RPC,
  функции для гостей, `search_path` у security definer и публичные хранилища. Показывает только
  «задано / не задано», без значений. Нужна миграция `20261209120000_security_status.sql`.
- **`npm run security-check`** (последний шаг `npm test`): ищет в отслеживаемых файлах личные email,
  ключи Supabase кроме anon, приватные ключи и токены.

## Порядок выката
1. `0003_rate_limits.sql` — применена (только добавляет функции).
2. Деплой этой ветки на Vercel.
3. `0004_game_rpc_no_anon.sql` — применить после деплоя.
4. `SUPABASE_SERVICE_ROLE_KEY` в Vercel (Production и Preview) → деплой →
   `0006_service_role_only.sql`: RPC игры и мира доступны только серверу.
   Публичными намеренно остаются `leaderboard`, `leaderboard_stats` (рейтинг)
   и `delete_my_account` (только для вошедшего игрока, удаляет свой аккаунт).
5. `20261209130000_hero_diary_table.sql` — журнал и дневник героя переезжают в таблицу
   `hero_diary` (копия, затем удаление из `heroes.state`, в одной транзакции). Можно применять
   до или после деплоя кода: без миграции код работает по-старому, а героя, сохранённого старым
   кодом со списками в JSON, сам переносит при следующем сохранении. Новые RPC `game_load2`
   и `game_save2` доступны только `service_role`.
6. Локальная проверка JWT (`api/_lib/jwt.ts`): для асимметричных ключей Supabase ничего не нужно;
   для старого HS256-секрета задать `SUPABASE_JWT_SECRET` в Vercel, иначе проверка идёт через
   Supabase Auth, как раньше.

## Что требует аккаунтов владельца
- Подтверждение email: нужен свой SMTP (Resend, Brevo и т.п.) и домен-отправитель;
  встроенная почта Supabase шлёт только адресам команды проекта.
- В панели Supabase: Authentication → Sign In / Providers → выключить
  «Allow new users to sign up», чтобы ботам был недоступен обход через `/auth/v1/signup`
  (наша edge-функция создаёт аккаунты через admin API и продолжит работать).
- Проверка утёкших паролей (HaveIBeenPwned) доступна на тарифе Pro.

## Назначить администратора
Почта администратора не хранится в репозитории. Роль выдаётся вручную в Supabase → SQL Editor
(после того как аккаунт зарегистрирован и подтверждён), подставив свой адрес:

```sql
insert into public.site_roles(user_id, role)
select id, 'admin' from auth.users
where lower(email) = lower('ВАШ_EMAIL') and email_confirmed_at is not null
on conflict (user_id) do update set role = 'admin';
```

Проверка: `select count(*) from public.site_roles where role = 'admin';` должно быть 1.
Модераторов администратор назначает сам на странице «Модерация».

## Чек-лист безопасности
Проходить перед каждым релизом и после смены ключей. Большую часть показывает страница «Безопасность».

**Репозиторий**
- [ ] `npm test` зелёный, включая `security-check` (нет личных email и секретных ключей).
- [ ] В коде и миграциях нет email, паролей, ключей service role; `.env` не в git.
- [ ] Новые миграции не выдают `anon`/`authenticated` права на функции с `p_secret`.

**Vercel (Production и Preview)**
- [ ] `SUPABASE_SERVICE_ROLE_KEY` и `GAME_SERVER_SECRET` заданы как Sensitive.
- [ ] `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_TURNSTILE_SITE_KEY` заданы.
- [ ] После изменения переменных сделан новый деплой; на «Безопасности» нет красных пунктов.

**Supabase**
- [ ] Секреты edge-функций: `TURNSTILE_SECRET_KEY` (и `ALLOWED_ORIGINS`, если домен другой).
- [ ] Функция `signup` задеплоена текущей версией (`supabase functions deploy signup`).
- [ ] Ровно один администратор; RLS включена на всех таблицах; публично только хранилище `newspaper-art`.
- [ ] Authentication → «Allow new users to sign up» выключено.
- [ ] Security Advisor в панели без ошибок.

**После утечки ключа**
- [ ] Выпустить новый ключ (Supabase → API Keys / Cloudflare Turnstile / новый `GAME_SERVER_SECRET`
      в Vercel и в `private.config`), обновить переменные, задеплоить, проверить «Безопасность».
- [ ] Удаление из истории git не отменяет утечку: ключ всё равно меняют.

## Email в истории git
До миграции `20261208180000` почта администратора лежала в файле миграции.
9 декабря 2026 история переписана (`git filter-repo --replace-text`): во всех ветках email заменён на
`***REMOVED***`, хэши коммитов поменялись (старый `main` был `419153d`, новый `420126e`).
Что остаётся вне нашей досягаемости: ссылки закрытых PR (`refs/pull/*`) и старые коммиты по прямой ссылке,
пока их не удалит поддержка GitHub (запрос через https://support.github.com/contact), а также уже
сделанные клоны и форки. Ветки со старой историей не мержить: перед работой `git fetch` и `git reset --hard` на новую.
