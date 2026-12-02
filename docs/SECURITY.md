# Защита от ботов и злоупотреблений

## Что включено
- **Регистрация** (`supabase/functions/signup`): только с доменов из `ALLOWED_ORIGINS`
  (по умолчанию amber-tails.vercel.app и localhost), скрытое поле-ловушка `website`,
  лимит 3 регистрации в час с одного IP и 60 в час всего (`public.signup_rate`),
  пароль 8–72 символа, ограничение размера запроса.
- **Капча Cloudflare Turnstile** — включается сама, когда заданы ключи:
  `TURNSTILE_SECRET_KEY` в секретах edge-функций Supabase и
  `VITE_TURNSTILE_SITE_KEY` в переменных Vercel (нужен новый деплой).
- **`/api/game`**: 30 запросов в минуту на игрока (`public.game_rate`, в базе),
  120 в минуту с одного IP (в памяти инстанса), белый список действий,
  лимит тела 4 КБ, битый JSON даёт 400, внутренние ошибки базы не уходят клиенту.
- **RPC игры** вызываются с JWT игрока; после миграции 0004 роль `anon` их вызвать не может.
  Секрет `GAME_SERVER_SECRET` остаётся вторым замком.

## Порядок выката
1. `0003_rate_limits.sql` — применена (только добавляет функции).
2. Деплой этой ветки на Vercel.
3. `0004_game_rpc_no_anon.sql` — применить после деплоя.
4. `SUPABASE_SERVICE_ROLE_KEY` в Vercel (Production и Preview) → деплой →
   `0006_service_role_only.sql`: RPC игры и мира доступны только серверу.
   Публичными намеренно остаются `leaderboard`, `leaderboard_stats` (рейтинг)
   и `delete_my_account` (только для вошедшего игрока, удаляет свой аккаунт).

## Что требует аккаунтов владельца
- Подтверждение email: нужен свой SMTP (Resend, Brevo и т.п.) и домен-отправитель;
  встроенная почта Supabase шлёт только адресам команды проекта.
- В панели Supabase: Authentication → Sign In / Providers → выключить
  «Allow new users to sign up», чтобы ботам был недоступен обход через `/auth/v1/signup`
  (наша edge-функция создаёт аккаунты через admin API и продолжит работать).
- Проверка утёкших паролей (HaveIBeenPwned) доступна на тарифе Pro.
