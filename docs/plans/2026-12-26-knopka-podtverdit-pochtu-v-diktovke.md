---
date: 2026-12-26
status: done
branch: feat/voice-verify-email-button
---

# Кнопка «Подтвердить email» в отказе диктовки

## Цель

Диктовка требует подтверждённую почту. Пользователь в проде 12 раз нажал на микрофон и видел только тост без ссылки, а каждый отказ писался в лог как ошибка. Добавить в тост кнопку и перестать считать этот отказ ошибкой. Само требование почты не меняется, сервер и API тоже.

## Файлы

- `client/shared/api/voice-error-message.ts`: предикат `isUnverifiedEmailError`.
- `components/composer/voice/`: `use-voice-failure-toast.ts` (кнопка, постоянный id, 10 с), `use-verify-email-action.ts` и `verify-email-action.ts` (отправить код, открыть страницу), `voice-run-telemetry.ts` (исход `refused`, уровень info).
- `lib/auth/verify-email-path.ts` и `reward-banner.tsx`: общий путь страницы.
- `messages/ru.json`, `CLAUDE.md`, `docs/ops/ru-front-voice.md`, тесты.

## Риски

- Страница кода сама письмо не отправляет, поэтому при неудачной отправке остаёмся в чате и показываем ошибку.
- Поиск отказов в логах: теперь это `Voice dictation refused`, а не `Voice dictation failed`.

## Проверка

`pnpm check`; юнит-тесты предиката, телеметрии и отправки с переходом. Вручную в браузере не проверялось.
