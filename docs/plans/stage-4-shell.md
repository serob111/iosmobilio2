# stage-4 «Оболочка» — spec for Фазы 2–5

Verbatim from the owner's kickoff prompt for stage-4 (2026-12-05), covering phases 2
through 5. Фаза 1 (schema + infrastructure) is already done — see [[STATUS]]'s
stage-4 section and its own phase report. Kept here word-for-word, not paraphrased,
so later phases can be started from the original spec rather than a summary.

---

ФАЗА 2. Face ID и вход
1. faceIdLock: expo-local-authentication; запрос при запуске и/или после N минут в фоне; запасной вариант — код-пароль устройства; экран блокировки в стиле приложения.
2. faceIdSignIn через webcredentials: WKWebView использует автозаполнение паролей из Связки ключей с Face ID, если в entitlements есть webcredentials:<домен>, а на сайте — apple-app-site-association с секцией webcredentials для <TEAM_ID>.<bundleId>. В API: эндпоинт, генерирующий AASA для проекта (applinks + webcredentials; для Ad Hoc — наш team id, позже для App Store — team id клиента), и проверка, что файл на сайте клиента на месте и корректен (через safeFetch, с кэшем; результат — статус функции для редактора).
3. socialSignIn: навигации на accounts.google.com, appleid.apple.com, facebook.com/dialog/oauth (список в конфиге, расширяемый) открывать в ASWebAuthenticationSession с https-callback на домен клиента; полученный callback URL загружать в WebView, чтобы сайт завершил вход в своей сессии. Если для https-callback нужен свой нативный модуль — сделай на Expo Modules API. На iOS ниже нужной версии — понятное сообщение и открытие в Safari. Тест на перехват навигации и возврат callback.

> **Реальный объём Фазы 3 сокращён дважды.** Сначала (решение владельца, 2026-12-15, см.
> [[2026-12-15-defer-rating-quickactions-analytics-post-launch]]) — пункты 3-5
> (ratingPrompt, quickActions, analytics) перенесены на после запуска. Затем (решение
> владельца, 2026-12-16, см. [[2026-12-16-launch-scope-ios-android-march]], вместе с
> датой запуска и объёмом ~середина марта 2027) — пункты 1-2 (scanner, cameraUploads,
> location) тоже перенесены на после запуска. **В оболочке в этой фазе реализован только
> пункт 6 (Sentry)** — `0b1ea46`. Схема `config.features` для всех перенесённых функций
> остаётся, в оболочке не реализуются. Спецификация ниже оставлена как есть (дословно,
> как и весь этот файл) для будущей фазы, когда до них дойдёт очередь.
>
> **Этот этап больше не только про iOS** — см. [[2026-12-16-launch-scope-ios-android-march]]:
> следующий этап после «Оболочки» — Android на той же кодовой базе apps/shell. Любой новый
> код в Фазах 4-5, где поведение платформенное (не только проверка `Platform.OS`/
> `Platform.Version` уже существующая в socialSignIn.ts), выносить за интерфейс так, чтобы
> Android-реализация подставлялась отдельно, а не требовала переписывать общую логику.

ФАЗА 3. Остальные функции
1. scanner: expo-camera (штрихкоды): вкладка или плавающая кнопка; URL из разрешённых доменов — в приложении, внешний — в Safari, не-URL — через codeUrlTemplate (например /search?q={code}), если он задан.
2. cameraUploads и location: <input type=file> с камерой и галереей и navigator.geolocation работают в WebView при включённой функции и не просят разрешений при выключенной.
3. ratingPrompt: expo-store-review после N запусков и M дней, не чаще правил Apple; в Ad Hoc не показывается — отметь в README.
4. quickActions: динамические пункты на иконке (поддерживаемый модуль для Expo SDK 57 или свой на Expo Modules API), тап открывает URL в приложении.
5. analytics: анонимный install id (без IDFA и трекинга), события install, open, page_view (только путь, без query), батчи в API. В API — публичный ingest-эндпоинт по публичному ключу проекта: без cookie, исключён из CSRF-проверки, rate limit по ключу и IP, валидация, только запись; агрегаты по дням для кабинета (UI сделает Codex). Отметь в docs/decisions, как это отражается в App Privacy.
6. Sentry для оболочки: наш DSN, вычищать URL с query, cookie и любые данные сайта клиента; source maps — в workflow сборки базы.

> **Пункт 2 ниже изменён** (решение владельца, 2026-12-16, см.
> [[2026-12-16-launch-scope-ios-android-march]]): условие «минимум 2 включённые нативные
> функции» заменено на «минимум одна из: faceIdLock, faceIdSignIn, socialSignIn, push» —
> ровно то подмножество NATIVE_FEATURE_IDS, что реально входит в объём этого запуска
> (scanner/cameraUploads/location/ratingPrompt/quickActions/analytics все отложены, "минимум
> 2 из всех" больше не имеет смысла как порог).

ФАЗА 4. Анализатор сайта и готовность к ревью
1. analyze-site: короткое имя приложения (og:site_name → application-name → домен, не больше 30 символов, без хвостов вида «— No-Code ... | Brand») и контрастный цвет бренда (контраст к белому таб-бару не ниже 3:1; если цвет сайта не проходит — ближайший подходящий оттенок). Тесты на 10+ реальных HTML-фикстурах.
2. API: оценка готовности к ревью Apple для проекта — проверки: таб-бар, экран офлайна, минимум 2 включённые нативные функции, внешние ссылки — в Safari, есть политика конфиденциальности, вход через Google или Facebook без Sign in with Apple → предупреждение по правилу 4.8. Результат — для редактора и будущего мастера публикации.

ФАЗА 5. Новая база и проверка
1. Выпусти базу shell-v0.2.0 через build-shell-base.yml (verify-шаг: PrivacyInfo.xcprivacy на месте, нужные фреймворки есть), активируй.
2. Repack на новой базе: интеграционный тест в CI с реальным rcodesign для трёх конфигов — минимальный, все функции 1-го уровня, все функции; бенчмарк на реальной базе по-прежнему в порогах; обнови shell-fixture-real до новой базы.
3. docs/device-checklist.md — пошаговый чек-лист ручной проверки каждой функции на реальном iPhone (что включить, что сделать, что должно произойти).

Зона Codex (apps/web, вёрстка) — не трогай. Если редактору нужен новый эндпоинт — сделай API и опиши контракт в отчёте.
