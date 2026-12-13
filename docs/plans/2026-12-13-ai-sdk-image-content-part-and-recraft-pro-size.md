---
date: 2026-12-13
status: done
branch: claude/ai-sdk-image-parts-recraft-size-5fe883
session: local_48e4bc11-92d3-4e3f-a195-96d839db138c
---

# AI SDK: the `file` image part, and a real `size` for Recraft V4.1 Pro

## Context

Обзор продовых логов за 10–13.12.2026 нашёл три вида предупреждений AI SDK на `/api/chat`. Два чиним
в этом PR (A и B), третье (C) только расследуем.

**A. `AISDK_DEP_IMAGE_CONTENT_PART` (11 раз за 3 дня).** `ai` 7.1.1 помечает часть сообщения
`{ type: "image", image }` устаревшей. Установленные типы (`node_modules/ai/src/prompt/content-part.ts`,
`convert-to-language-model-prompt.ts`) говорят: SDK сам переписывает её в
`{ type: "file", data: part.image, mediaType: part.mediaType ?? "image" }` (`convertImagePartToFilePart`).
Значит, замена на `file`-часть с теми же данными и тем же `mediaType` даёт **тот же запрос к шлюзу**, но без
предупреждения. Для шлюза `supportedUrls = { "*/*": [/.*/] }`, URL уходит как есть, не скачивается.

Три места:

- `lib/ai/tools/generate-image.ts:117`: основа для правки в инструменте `generateImage` (известен только URL);
- `app/(chat)/api/chat/_lib/image/providers.ts:460`: правка Gemini «картинка в текущем ходе» (известен только URL);
- `app/(chat)/api/chat/_lib/handlers/omni-video.ts:77`: стартовая картинка Gemini Omni (байты, `mediaType` необязателен).

**B. Recraft V4.1 Pro игнорирует выбранные пропорции (баг для пользователя).** Пикер предлагает 7 пропорций,
`generateRecraftImage` шлёт `aspectRatio`, а шлюз отвечает предупреждением «The feature "aspectRatio" is not
supported. Use `size` instead» и отбрасывает его. Пропорции выбирает сама модель.

### Результаты зондов (13.12.2026, через шлюз, `recraft/recraft-v4.1-pro`, `generateImage` из `ai` 7.1.1)

Платных генераций 4, по $0.21 каждая, всего **$0.84** (меньше $1); всё остальное отклонялось до генерации и
бесплатно. Четвёртая генерация это финальная проверка реального кода (см. ниже).

- Таблица размеров взята из документации Recraft (`recraft.ai/docs/api-reference/appendix`): для «2K-моделей»
  (`recraftv4_1_pro`, …) каждая пропорция имеет ровно один допустимый `WxH`.
- `size: "1000x1000"` отклоняется шлюзом с 400 «Image size '1000x1000' is not supported» до генерации.
- Все 7 размеров ниже проходят проверку шлюза (способ: допустимый `size` вместе с промптом в 10 200 символов
  даёт 400 «prompt length should be in [1, 10000]» от Recraft уже после проверки размера, то есть бесплатно;
  недопустимый `size` с тем же промптом даёт ошибку про размер).
- **Платная проба `2688x1536` (16:9): картинка ровно 2688×1536, `image/webp`, 5.3 МБ, `cost` $0.21, `warnings: []`.**
- **Без `size`** (две платные пробы, ошибка в скрипте): 2560×1664 и 1792×2304 при одном и том же промпте,
  `cost` $0.21. Модель выбирает пропорции сама, отсюда и «пикер не работает». Цена от размера не зависит
  (у каталога тоже плоские $0.21).
- **Финальная проверка реального кода** (`generateRecraftImage(prompt, { size })`, размер из
  `resolveFixedImageSize("recraft/recraft-v4.1-pro", "3:4")`): `1792x2432` на входе, картинка ровно 1792×2432,
  `image/webp`, `cost` $0.21, предупреждений SDK нет.
- **Правка (картинки + текст) через шлюз не работает вообще:** 400 «Provider recraft does not support image
  editing inputs (files/mask) for model recraftv4_1_pro.», бесплатно. `runImageEdit` уже сейчас ловит
  эту ошибку и откатывается в текстовую генерацию, так что для пользователя правка Pro молча превращается в
  новую картинку. Это существующее поведение, в этом PR не меняется (см. «Вне объёма»).
- Шлюз принимает и строку-пропорцию `size: "16:9"`, и размеры 1K-моделей для Pro; берём явные размеры 2K из
  таблицы: они типизированы (`${number}x${number}`), детерминированы и совпадают с тем, как сделаны
  Seedream/FLUX/MiniMax.

Таблица для Pro (пропорции из `RECRAFT_IMAGE_GEN_CONFIG`):

| Пропорция | `size` |
| --------- | ------------ |
| 1:1 | `2048x2048` |
| 4:3 | `2432x1792` |
| 3:4 | `1792x2432` |
| 16:9 | `2688x1536` |
| 9:16 | `1536x2688` |
| 3:2 | `2560x1664` |
| 2:3 | `1664x2560` |

## Files that change

A:

- `lib/ai/image-file-part.ts` (новый): `buildImageUrlPart(url)` → `{ type: "file", mediaType: "image", data: { type: "url", url: new URL(url) } }`
  и `buildImageDataPart(bytes, mediaType?)` → `{ type: "file", mediaType: mediaType ?? "image", data: { type: "data", data: bytes } }`.
  Возвращают тип `FilePart` из `ai`. `mediaType: "image"` (верхний уровень) выбран сознательно: URL-источник не
  знает подтип (`resolveLatestImageUrl` возвращает только строку), а SDK и сегодня отправляет именно `"image"`,
  так что запрос шлюзу не меняется. Для байтов SDK сам определяет подтип по содержимому.
- `lib/ai/tools/generate-image.ts`, `app/(chat)/api/chat/_lib/image/providers.ts`,
  `app/(chat)/api/chat/_lib/handlers/omni-video.ts`: использовать хелперы.
- Тесты: `lib/ai/__tests__/image-file-part.test.ts` (формы частей, включая прогон через настоящий
  `convertToLanguageModelPrompt`/`streamText` с `MockLanguageModelV4` и проверку, что предупреждения
  `deprecated` нет), правки `video-generation-models.test.ts:255`, тесты инструмента `generateImage` и Gemini-правки.

B:

- `app/(chat)/api/chat/_lib/image/fixed-image-sizes.ts`: запись для `recraft/recraft-v4.1-pro` (комментарий
  файла уточнить: таблица нужна и моделям, у которых `aspectRatio` не поддержан, не только тем, что тарифицируются
  по пикселям).
- `lib/ai/recraft-client.ts`: опция `size` вместо `aspectRatio`, в `generateImage` уходит `size`.
- `app/(chat)/api/chat/_lib/image/providers.ts` (`recraftImageProvider`): `resolveFixedImageSize("recraft/recraft-v4.1-pro", settings?.aspectRatio)`;
  размер уходит и в первую (правка), и во вторую (текстовую) попытку `runImageEdit`.
- Тесты: `image-providers-fixed-size.test.ts` (модель Pro в `FIXED_SIZE_MODELS`, но она идёт другим провайдером,
  поэтому отдельный блок для `recraftImageProvider`), `recraft-client.test.ts`.
- `lib/ai/models.ts`: комментарий к Pro (размер, а не `aspectRatio`; правка не поддерживается шлюзом).
- `docs/plans/` этот файл.

## Order of work

1. Хелпер `image-file-part` и три места A, тесты.
2. Таблица Pro, `recraft-client`, `recraftImageProvider`, тесты B.
3. `pnpm check`, затем ревью (`review`), правки через того же `coder`.
4. Финальная платная проверка реального пути: `generateRecraftImage(prompt, { size })` для одной пропорции,
   сравнить размер картинки и цену ($0.21).
5. PR в `main`: пробы и потраченные деньги в теле.

## Risks

- `mediaType: "image"` для URL: если когда-нибудь шлюз начнёт требовать подтип, правка Gemini/`generateImage`
  сломается так же, как сломалась бы и до этого PR (запрос идентичен). Подтип не угадываем по расширению:
  он ненадёжен и запрос бы изменился.
- Пропорция вне таблицы (старое значение в cookie) получает `2048x2048`, а не «модель решает сама»: тот же
  принцип, что у FLUX/MiniMax («промах таблицы не должен отправлять пустой запрос»).
- Размер Pro всегда ≥ 2 МП и ответ ~5 МБ WebP: это то же, что получается и сейчас (2560×1664 и 1792×2304), загрузка
  результата не меняется.

## Verification

- `pnpm check` (typecheck, Biome, unit-тесты, build).
- Платные пробы выше (в теле PR) и один платный прогон реального кода после реализации.
- Предупреждения `AISDK_DEP_IMAGE_CONTENT_PART` и «aspectRatio is not supported» перестают встречаться в
  `vercel logs -e production --since 3d -q 'level:warn'` после выкладки (проверить через день).

## Вне объёма

- Правка Recraft V4.1 Pro по картинке не работает через шлюз (400); в реестре у модели `attachments: true`. Менять
  это (отключить вложения, как у Flash) или нет, решает владелец.
- Рецепт правки Pro всё равно делает заведомо проваливающийся вызов шлюзу (бесплатный 400) и показывает
  «Editing image with Recraft...»; пропустить его, как у Flash V2, можно отдельным PR вместе с решением про
  `attachments`.
- Часть C (`redactToolErrors` и предупреждение про текст ошибки инструмента) только расследована, без правок кода.
  Находка и предложение: `side-session-notes/.../part-c-redact-tool-errors.md`; нужен ok владельца.
