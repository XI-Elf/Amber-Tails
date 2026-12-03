# Амьберские Хвосцы (Amber Tails)

Браузерная ZPG: герой живёт сам, игрок изредка его благословляет.

- Фронтенд: Vite + React + TypeScript (`src/`), деплой на Vercel.
- Симуляция: `api/_lib/engine.ts`, выполняется в Vercel Function `api/game.ts`.
  Время с последнего визита догоняется на сервере (до 3 суток), поэтому прогресс идёт и при закрытой вкладке.
- Данные: Supabase (`heroes`), запись только через RPC `game_save/game_create`, защищённые серверным секретом.
- Регистрация: Supabase Edge Function `signup` (`supabase/functions/signup`).
- Лор: `npm run lore` пересобирает данные из `../the-tale/docs/lore`.

## Переменные окружения (Vercel)

| Ключ | Где | Описание |
| --- | --- | --- |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | браузер + сервер | публичные |
| `GAME_SERVER_SECRET` | только сервер | значение `private.config.game_secret` в Supabase |

Атрибуция и лицензия данных — в [NOTICE.md](NOTICE.md).
