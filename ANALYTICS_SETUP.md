# Аналитика, конверсии и ретаргетинг — SHYMKENT STUDIO

Этот документ описывает, что реализовано в коде, какие переменные окружения нужны и что владелец
должен сделать вручную в Google, Meta, TikTok, Reddit и X. Секретов в коде нет: всё задаётся в
переменных окружения (Vercel → Settings → Environment Variables), шаблон — `.env.example`.

> **Порядок выкладки.** Перед деплоем этой версии примените миграции к production-базе:
> `npm run db:deploy`. Новые миграции: `20261120090000_marketing_analytics`, `20261121090000_admin_ui_locale`,
> `20261126090000_marketing_landings`, `20261126100000_lead_idempotency`. Все только добавляют таблицы,
> колонки и значение роли `MARKETER`. Код без них не работает: вход в CRM читает `User.uiLocale`,
> а каждый запрос к заявкам выбирает новые колонки `Lead.contactMethod` / `Lead.idempotencyKey`.

---

## 1. Что реализовано

| Слой | Где в коде | Что делает |
|---|---|---|
| Единый слой событий | `lib/analytics/events.ts`, `lib/analytics/client.ts` | Типизированный список событий, `track()`, фильтр параметров (персональные данные отбрасываются), защита от дублей (`once`), один `page_view` на маршрут, повтор событий страницы после согласия |
| Согласие на cookie | `components/analytics/ConsentBanner.tsx`, `lib/analytics/consent.ts` | Баннер (Необходимые / Аналитика / Реклама), «Принять все / Отклонить / Настроить», ссылка «Настройки cookie» в подвале, Google Consent Mode v2 (defaults `denied` до любого тега), учёт Global Privacy Control |
| Адаптеры браузера | `lib/analytics/browser-adapters.ts` | GTM (dataLayer), GA4 (gtag), Google Ads (conversion + enhanced conversions), Meta Pixel, TikTok Pixel, Reddit Pixel, X Pixel. Скрипт платформы загружается только после согласия своей категории |
| Атрибуция | `lib/analytics/attribution.ts` | UTM, click id (gclid, gbraid, wbraid, fbclid, ttclid, rdt_cid, twclid, msclkid, yclid), referrer, посадочная страница, first touch и last non-direct touch, классификация «платформа + канал» |
| Хранение атрибуции | таблица `MarketingAttribution` | Сохраняется вместе с заявкой на бронь / тур (после сохранения самой заявки — сбой аналитики не может сломать бронь) |
| Серверные конверсии | `lib/analytics/server/conversions.ts`, `conversion-job.ts` | Meta Conversions API, TikTok Events API 2.0, Reddit Conversions API v3, X Conversion API (OAuth 1.0a), GA4 Measurement Protocol. Отправляются через существующую outbox-очередь (повторы, dry-run) |
| Собственная статистика | `/api/analytics/collect`, таблицы `AnalyticsSession`, `AnalyticsEvent` | Посещения и события для дашборда CRM — только посетители с согласием на аналитику, без имён/телефонов/email/IP |
| CRM | `/admin/analytics`, `/admin/analytics/diagnostics`, `/admin/analytics/spend` | KPI, воронка, источники, кампании, CPL/CPA/ROAS, диагностика интеграций, журнал доступа, ручной ввод рекламных расходов, CSV для Google Ads |
| Роль | `ANALYST` («Аналитик (только просмотр)») | Только `analytics:view`: без заказов, клиентов, платежей, настроек, секретов и сотрудников |

В проекте до этого **не было** ни одного пикселя или тега (ни GTM, ни GA4, ни Reddit Pixel — ни в
коде, ни в переменных Vercel). Дублирования нет. Если Reddit-кампания уже идёт с пикселем,
установленным где-то ещё (например, через сторонний конструктор), сообщите — второй пиксель с тем же
ID ставить нельзя.

---

## 2. События

Все события проходят через `track()` (`lib/analytics/client.ts`). Параметры фильтруются по списку
(`page_path`, `page_title`, `section_name`, `service_id`, `service_name`, `package_id`,
`package_name`, `booking_step`, `booking_id`, `button_name`, `button_location`, `value`, `currency`,
`traffic_source`, `campaign` и др.). Значения, похожие на email или телефон, отбрасываются,
`page_path` — без query string, ссылки оплаты маскируются.

Термины сайта: **service** = комната (small, lounge…), **package** = тариф (starter, pro, premium).

| Событие | Когда | Где |
|---|---|---|
| `page_view` | один раз на маршрут (в т.ч. клиентская навигация) | `components/analytics/AnalyticsProvider.tsx` |
| `view_section` | секция видна наполовину (или на пол-экрана) | атрибут `data-analytics-section` на секциях главной, цен, комнат, контактов, тура |
| `view_package` / `view_service` | карточка тарифа / комнаты в зоне видимости | `data-analytics-view` в `PricingSection`, `RoomsSection`, `RoomsList`, `RoomDetail` |
| `select_package` | кнопка «Записаться» тарифа | `PricingSection` (`data-analytics-click`) |
| `click_book_now` | любая ссылка на `/book` (`/kk/book`) | автоматически по ссылкам |
| `click_cta` | элементы с `data-analytics-click="click_cta"` | по разметке |
| `click_phone` / `click_email` / `click_whatsapp` / `click_instagram` / `click_map` | ссылки `tel:`, `mailto:`, `wa.me`, `instagram.com`, карты | автоматически по ссылкам |
| `form_start` | первое изменение формы брони / тура | `BookingForm`, `TourForm` |
| `form_submit` | нажатие «Отправить» с валидными данными | `BookingForm`, `TourForm` |
| `booking_started` … `booking_request_submitted` | воронка формы брони: шаги, выборы, возврат назад, контакты, заявка (только после ответа сервера 201, с номером `SS-…`) — **полный список и параметры: [docs/BOOKING_FUNNEL_ANALYTICS.md](docs/BOOKING_FUNNEL_ANALYTICS.md)** | `BookingForm` → `lib/analytics/booking.ts` |
| `booking_abandoned` | ушли со страницы, начав выбирать и не отправив заявку | `BookingForm` (pagehide / уход со страницы) |
| `begin_checkout`, `payment_failed`, `payment_cancelled` | страница оплаты `/pay/…`: нажали «Оплатить», банк отказал, вернулись без оплаты | `PayContent` |
| `payment_success`, `purchase`, `booking_completed` | **только когда сервер подтвердил оплату в ePay**; один раз на бронь | `PayContent` → `reportConfirmedPayment` |
| `generate_lead` | заявка на бесплатный тур сохранена сервером (`T-…`) | `TourForm` |
| `view_gallery` | первое листание галереи на странице | `ImageSlider` |
| `play_video` | запуск видео-примера | `ExamplesSection` |
| `scroll_depth` | 25 / 50 / 75 / 90 % страницы, один раз на страницу | `AnalyticsProvider` |
| `purchase` (сервер) | первые деньги по брони: карта (Halyk ePay) или Kaspi / наличные / перевод, внесённые в CRM | `lib/payments/card.ts`, `lib/admin/payments.ts` → outbox |

Нажатие кнопки никогда не считается бронированием: `booking_request_submitted` отправляется только после
ответа сервера, `purchase` / Purchase — только после подтверждённой оплаты (подтверждение брони в CRM
само по себе покупкой больше не считается).

### Стандартные события платформ

| Внутреннее | GA4 | Meta | TikTok | Reddit | X* | Google Ads** |
|---|---|---|---|---|---|---|
| page_view | page_view | PageView | page() | PageVisit | (config) | — |
| view_service / view_package | как есть | ViewContent | ViewContent | ViewContent | VIEW_CONTENT | — |
| click_book_now / click_cta | как есть | ClickBookNow (custom) | ClickButton | — | CTA | — |
| click_whatsapp / click_phone | как есть | Contact | Contact | Custom «Contact» | CONTACT | CONTACT |
| booking_started | как есть | StartBooking (custom) | — | AddToCart | BEGIN_BOOKING | BEGIN |
| begin_checkout (страница оплаты) | begin_checkout | InitiateCheckout | InitiateCheckout | — | — | — |
| generate_lead (тур) | как есть | Lead | SubmitForm | SignUp | LEAD | LEAD |
| booking_request_submitted (заявка) | как есть | Schedule | PlaceAnOrder | Lead | BOOKING | BOOKING |
| purchase (оплата; браузер + сервер) | purchase (+ MP) | Purchase | CompletePayment | Purchase | PURCHASE | PURCHASE |

\* у X каждое событие создаётся в Events Manager и имеет свой id (`tw-xxxxx-yyyyy`), переменные `NEXT_PUBLIC_X_EVENT_*`.
\** у Google Ads — метки конверсий `NEXT_PUBLIC_GOOGLE_ADS_LABEL_*`.

### Дедупликация браузер ↔ сервер

Браузер генерирует `event_id`, отправляет его в пиксель **и** вместе с заявкой на сервер; серверная
копия уходит с тем же id: Meta `eventID`/`event_id`, TikTok `event_id`, Reddit `conversionId` /
`metadata.conversion_id`, X `conversion_id`. Повторная отправка формы (тот же idempotency key) не
создаёт ни второй заявки, ни второй конверсии. Подтверждение брони — только серверное событие с
id `confirmed-<id брони>`, ровно одно на бронь.

---

## 3. Переменные окружения

Полный список с комментариями — в `.env.example` (раздел «Web analytics & advertising»).
Публичные id (`NEXT_PUBLIC_*`) видны в коде страницы — это нормально; **токены никогда не должны
иметь префикс `NEXT_PUBLIC_`** (`npm run env:check` это проверяет). После изменения `NEXT_PUBLIC_*`
нужен новый деплой (значения встраиваются в сборку и включают нужные хосты в CSP).

| Переменная | Что это |
|---|---|
| `NEXT_PUBLIC_GTM_ID` | контейнер GTM `GTM-XXXXXXX` |
| `NEXT_PUBLIC_GA4_MEASUREMENT_ID`, `GA4_API_SECRET` | GA4 и секрет Measurement Protocol (подтверждённые брони) |
| `NEXT_PUBLIC_GOOGLE_ADS_ID`, `NEXT_PUBLIC_GOOGLE_ADS_LABEL_{LEAD,BOOKING,BEGIN,CONTACT}`, `NEXT_PUBLIC_GOOGLE_ADS_ENHANCED_CONVERSIONS`, `GOOGLE_ADS_OFFLINE_CONVERSION_NAME` | Google Ads |
| `NEXT_PUBLIC_META_PIXEL_ID`, `META_CAPI_ACCESS_TOKEN`, `META_TEST_EVENT_CODE`, `META_GRAPH_API_VERSION` (по умолчанию v26.0) | Meta |
| `NEXT_PUBLIC_TIKTOK_PIXEL_ID`, `TIKTOK_EVENTS_API_ACCESS_TOKEN`, `TIKTOK_TEST_EVENT_CODE` | TikTok |
| `NEXT_PUBLIC_REDDIT_PIXEL_ID`, `REDDIT_CONVERSIONS_ACCESS_TOKEN`, `REDDIT_TEST_ID` | Reddit |
| `NEXT_PUBLIC_X_PIXEL_ID`, `NEXT_PUBLIC_X_EVENT_*`, `X_ADS_CONSUMER_KEY`, `X_ADS_CONSUMER_SECRET`, `X_ADS_ACCESS_TOKEN`, `X_ADS_ACCESS_TOKEN_SECRET`, `X_ADS_API_VERSION` (12) | X |
| `NEXT_PUBLIC_CONSENT_MODE` | `basic` (по умолчанию: теги Google только после согласия) или `advanced` |
| `ADS_SEND_HASHED_USER_DATA` | `true` — передавать SHA-256 email/телефона в серверных конверсиях (по умолчанию выключено; включайте, только если это отражено в политике конфиденциальности) |
| `NEXT_PUBLIC_FIRST_PARTY_ANALYTICS`, `ANALYTICS_RETENTION_DAYS` | собственная статистика CRM (вкл.) и срок хранения сырых событий (400 дней) |

Тестовые коды (`META_TEST_EVENT_CODE`, `TIKTOK_TEST_EVENT_CODE`, `REDDIT_TEST_ID`) задавайте только
на время проверки и затем удалите: пока они заданы, серверные конверсии попадают в тестовый просмотр.

---

## 4. Google: GTM, GA4, Google Ads

**Рекомендуемая схема без двойного счёта:** GA4 и Google Ads подключаются переменными
(`NEXT_PUBLIC_GA4_MEASUREMENT_ID`, `NEXT_PUBLIC_GOOGLE_ADS_ID`) — сайт сам отправляет события.
GTM — только для дополнительных тегов. **Не создавайте в GTM тег «Google tag» с тем же GA4-ID**,
иначе каждое событие посчитается дважды. Если вы предпочитаете всё делать в GTM — оставьте
`NEXT_PUBLIC_GA4_MEASUREMENT_ID` пустым и настройте GA4 в GTM по событиям из dataLayer.

### GTM
1. tagmanager.google.com → создать контейнер «Web» → скопировать `GTM-…` в `NEXT_PUBLIC_GTM_ID`.
2. Каждое событие приходит в `dataLayer` как `{ event: '<имя>', event_id, ...параметры }`.
   Триггер: «Custom Event» с именем события; переменные: «Data Layer Variable» (`value`, `currency`, `booking_id`, `package_id` …).
3. Admin → Container Settings → включите **Consent Overview**; для своих тегов задайте «Additional consent checks».
4. Пользовательские HTML-теги, загружающие скрипты с новых доменов, будут заблокированы CSP — сообщите
   разработчику домен, чтобы добавить его в `security-headers.js`.

### GA4
1. analytics.google.com → Admin → Create property (часовой пояс: Asia/Almaty, валюта: KZT) → Web stream `https://shymkent.studio` → `G-…` в `NEXT_PUBLIC_GA4_MEASUREMENT_ID`.
2. В Web stream отключите **Enhanced measurement → Page views на изменениях истории** (page_view отправляет сайт сам, иначе дубль); остальное можно оставить.
3. Data streams → Measurement Protocol API secrets → Create → значение в `GA4_API_SECRET` (подтверждённые брони приходят событием `purchase`).
4. Admin → Events → отметьте как **Key events**: `purchase`, `booking_request_submitted`, `generate_lead`; по желанию `begin_checkout`, `booking_started`, `click_whatsapp`.
5. Admin → Custom definitions → Custom dimensions (scope Event): `package_id`, `service_id`, `section_name`, `button_location`, `booking_step`, `traffic_source`, `campaign`.
6. Data retention → 14 months.

### Google Ads
1. ads.google.com → Goals → Conversions → New conversion action → Website → «Add a conversion action manually»: создайте
   «Заявка на бронь» (BOOKING, value — use different values), «Заявка на тур» (LEAD), по желанию «Начало брони» (BEGIN, Secondary), «WhatsApp/звонок» (CONTACT, Secondary).
2. Для каждой: Tag setup → Use Google Tag Manager → скопируйте **Conversion ID** (`AW-…` → `NEXT_PUBLIC_GOOGLE_ADS_ID`) и **Conversion label** → `NEXT_PUBLIC_GOOGLE_ADS_LABEL_BOOKING` и т.д.
3. Подтверждённые брони (настоящие «покупки»): Goals → Conversions → **Import → Google Analytics 4 → `purchase`** (связка Google Ads ↔ GA4 в GA4 Admin → Product links).
   Альтернатива без GA4: CRM → Аналитика → **«CSV для Google Ads»** (Google Click ID, время подтверждения, сумма, KZT) → Goals → Conversions → Uploads.
   Названия колонок CSV — формат Google Ads, они не переводятся. Имя действия задаёт `GOOGLE_ADS_OFFLINE_CONVERSION_NAME`.
4. **Enhanced conversions**: Conversions → Settings → Enhanced conversions → Turn on → «Google tag» и примите условия → `NEXT_PUBLIC_GOOGLE_ADS_ENHANCED_CONVERSIONS=true`.
   Сайт передаёт только SHA-256 email/телефона и только с согласием на рекламу.
5. Account settings → **Auto-tagging: ON** (gclid). Tracking template — см. раздел UTM.

---

## 5. Meta (Facebook / Instagram) и Conversions API

1. business.facebook.com → Events Manager → Connect data sources → Web → Meta Pixel → имя «SHYMKENT STUDIO» → ID → `NEXT_PUBLIC_META_PIXEL_ID`.
2. Pixel → Settings → **Conversions API → Generate access token** → `META_CAPI_ACCESS_TOKEN`.
3. Settings → отключите **Automatic advanced matching** (сайт не передаёт персональные данные в браузере) и «Track events automatically without code».
4. Business Settings → Brand safety → Domains → добавьте и подтвердите `shymkent.studio`; Events Manager → Aggregated Event Measurement: приоритеты Purchase → Schedule → Lead → InitiateCheckout → Contact → ViewContent.
5. Проверка: Events Manager → **Test events** → скопируйте код → `META_TEST_EVENT_CODE` → деплой → CRM → Аналитика → Диагностика → «Отправить тестовые серверные события» → событие с пометкой «Server» появится в Test events. Затем удалите `META_TEST_EVENT_CODE`.
6. В Overview у событий Lead / Schedule должна быть метка «Browser · Server» и **Deduplicated**.

Что уходит на сервер Meta: `event_name`, `event_time`, `event_id`, `event_source_url`, `action_source=website`,
`fbp`, `fbc`, `client_user_agent`, сумма, валюта, номер заявки и тариф. IP не передаётся (сайт не хранит IP).
Email/телефон — только хэши и только при `ADS_SEND_HASHED_USER_DATA=true`. Ничего не отправляется,
если посетитель не дал согласие на рекламу.

## 6. TikTok

1. ads.tiktok.com → Tools → Events → Web Events → Manage → Set up web events → Manually install → pixel code → `NEXT_PUBLIC_TIKTOK_PIXEL_ID`.
2. Pixel → Settings → **Events API → Generate Access Token** → `TIKTOK_EVENTS_API_ACCESS_TOKEN`.
3. Test events → код → `TIKTOK_TEST_EVENT_CODE` (на время проверки).
4. Оптимизация кампаний: SubmitForm (тур), PlaceAnOrder (заявка на бронь), CompletePayment (подтверждённая бронь); ClickButton / Contact / ViewContent / InitiateCheckout — для аудиторий.
5. Дедупликация — по `event_id` (одинаковый в Pixel и Events API, окно 48 ч).

## 7. Reddit

1. ads.reddit.com → Events Manager → Reddit Pixel → ID вида `a2_…` → `NEXT_PUBLIC_REDDIT_PIXEL_ID`. **Если пиксель уже установлен где-то ещё — не ставьте второй.**
2. Events Manager → Conversions API → Generate access token → `REDDIT_CONVERSIONS_ACCESS_TOKEN` (используется Conversions API v3: `POST /api/v3/pixels/{pixel_id}/conversion_events`).
3. Settings → включите **click ID** (параметр `rdt_cid` в ссылках объявлений) — он нужен для серверных конверсий (без него и без хэша email Reddit событие не примет; сайт тогда пропускает отправку).
4. Test events: Events Manager → Test → идентификатор → `REDDIT_TEST_ID`. Поле test-идентификатора в API v3 проверяйте по актуальной документации Reddit; если тест не появляется — оставьте переменную пустой и проверяйте по Events Manager → Activity.
5. Конверсии кампании: Lead (заявка на бронь), SignUp (тур), Purchase (подтверждённая бронь); AddToCart (начало брони), ViewContent, PageVisit — для аудиторий.
6. Если кампания уже запущена: проверьте, что Pixel ID в кабинете совпадает с `NEXT_PUBLIC_REDDIT_PIXEL_ID`, в объявлениях стоят UTM (раздел ниже), и в кабинете нет ещё одного пикселя/интеграции с тем же событием — иначе двойной счёт.

## 7a. Pinterest

1. ads.pinterest.com → Ads → Conversions → Tag manager → ID тега (13 цифр) → CRM «Пиксели и коды» или `NEXT_PUBLIC_PINTEREST_TAG_ID`.
2. Conversions API: Ads → Conversions → Conversions API → Generate token (scope `ads:write`) и ID рекламного аккаунта → «Серверные токены» в CRM (или `PINTEREST_CONVERSIONS_ACCESS_TOKEN`, `PINTEREST_AD_ACCOUNT_ID`).
   Endpoint: `POST https://api.pinterest.com/v5/ad_accounts/{ad_account_id}/events`; тест в CRM → Диагностика отправляет с `?test=true`.
3. События: `pagevisit`, `viewcategory` (тариф/зал), `watchvideo`, `addtocart` (начало брони), `lead` (заявка, бронь), `checkout` (подтверждённая бронь, с суммой). Дедупликация по `event_id`.
4. Click ID: Pinterest добавляет `epik` к ссылкам и cookie `_epik` — сайт сохраняет их при согласии на рекламу. Поле `click_id` в Conversions API проверяйте по актуальной документации Pinterest; без `epik` и без хэша email сервер событие не отправляет.

## 7b. ChatGPT Ads (OpenAI) и ИИ-ассистенты

* Официальной публичной документации по Conversions API ChatGPT Ads на момент разработки нет, поэтому API не подключён — ничего не придумывается.
* Пиксель: в CRM «Пиксели и коды» → «Другие коды» → «+ ChatGPT Ads» → вставьте код из рекламного кабинета OpenAI как есть, категория «рекламные cookie». Домены скрипта добавьте в «Разрешённые домены (CSP)» — CRM сама подскажет недостающие.
* Атрибуция работает без пикселя: `utm_source=chatgpt|openai` и переходы с chatgpt.com → платформа «ChatGPT», канал «ИИ-ассистенты»; параметр `oppref` сохраняется как click ID. Переходы из Perplexity, Gemini, Copilot, Claude попадают в тот же канал.

## 8. X (Twitter)

1. ads.x.com → Tools → Events Manager → Add event source → X Pixel → ID пикселя → `NEXT_PUBLIC_X_PIXEL_ID`.
2. Add events → для каждого (Page view, Content view, Lead, Begin booking, Booking, Purchase, CTA, Contact) → метод «Define with code» → скопируйте **Event ID** `tw-xxxxx-yyyyy` → `NEXT_PUBLIC_X_EVENT_VIEW_CONTENT`, `…_LEAD`, `…_BEGIN_BOOKING`, `…_BOOKING`, `…_PURCHASE`, `…_CTA`, `…_CONTACT`.
3. Conversion API: нужен доступ к X Ads API (developer.x.com → проект → приложение → запрос Ads API access). Ключи приложения и Access Token / Secret пользователя с ролью Ad Manager → `X_ADS_*` (все четыре).
   Endpoint: `POST https://ads-api.x.com/12/measurement/conversions/{pixel_id}`, подпись OAuth 1.0a, дедупликация по `conversion_id`.
4. X требует идентификатор: `twclid` (добавляется к ссылкам объявлений автоматически) или хэш email/телефона.

## 9. UTM-шаблоны

Всегда `utm_source` (платформа), `utm_medium` (cpc / paid_social), `utm_campaign` (то же имя, что вы вводите в «Рекламные расходы»), `utm_content` (объявление), `utm_term` (ключ / аудитория).

| Платформа | Шаблон (в поле Tracking template / URL parameters) |
|---|---|
| Google Ads (tracking template) | `{lpurl}?utm_source=google&utm_medium=cpc&utm_campaign={_campaign}&utm_content={creative}&utm_term={keyword}` (custom parameter `_campaign` = имя кампании латиницей) |
| Meta (URL parameters) | `utm_source={{site_source_name}}&utm_medium=paid_social&utm_campaign={{campaign.name}}&utm_content={{ad.name}}&utm_term={{adset.name}}` |
| TikTok | `utm_source=tiktok&utm_medium=paid_social&utm_campaign=__CAMPAIGN_NAME__&utm_content=__CID_NAME__&utm_term=__AID_NAME__` |
| Reddit | `utm_source=reddit&utm_medium=paid_social&utm_campaign={{CAMPAIGN_NAME}}&utm_content={{AD_NAME}}&utm_term={{ADGROUP_NAME}}` |
| X | `utm_source=x&utm_medium=paid_social&utm_campaign=<имя кампании>&utm_content=<объявление>` |
| Instagram bio / посты (без рекламы) | `https://shymkent.studio/?utm_source=instagram&utm_medium=social&utm_campaign=bio` |

Платный трафик распознаётся по click id (gclid, gbraid, wbraid, ttclid, rdt_cid, twclid, msclkid, yclid) или по `utm_medium` = cpc / ppc / paid / paid_social / cpm / display. Одного `fbclid` недостаточно: Meta добавляет его и к обычным ссылкам.

## 10. Конверсии и аудитории ретаргетинга

**Основные конверсии (для оптимизации):** оплаченная бронь (Purchase / CompletePayment / purchase), заявка на бронь (Schedule / PlaceAnOrder / Lead-Reddit / booking_request_submitted), заявка на тур (Lead / SubmitForm / SignUp / generate_lead).
**Вспомогательные:** начало брони, клик WhatsApp/звонок, просмотр тарифов.

| Аудитория | Meta (Custom Audience → Website) | Google (GA4 Audiences) | TikTok / Reddit / X |
|---|---|---|---|
| Все посетители | All website visitors, 180 дней | All users | Website traffic — all visitors |
| Смотрели комнату / тариф | ViewContent, content_ids = small / pro … | Event `view_service` / `view_package`, параметр `service_id` / `package_id` | ViewContent |
| Смотрели цены | URL contains `/pricing` или ViewContent с content_category=tariff | `page_location` contains `/pricing` или `view_package` | URL `/pricing` |
| Начали бронирование | StartBooking (custom) | `booking_started` | AddToCart / Begin booking |
| Не завершили бронирование | StartBooking **минус** Schedule, 14 дней | `booking_started` и **не** `booking_request_submitted` (sequence / exclusion) | AddToCart минус PlaceAnOrder / Lead |
| Подтверждённые клиенты | Purchase, 540 дней | `purchase` | CompletePayment / Purchase |
| Исключение уже забронировавших | в каждой кампании на привлечение: Exclude → «Schedule 30 дн» + «Purchase 540 дн» | Exclude audience `purchasers` | Exclude Purchase / CompletePayment |
| Lookalike | Lookalike 1–3 % Казахстан от «Purchase 180 дн» (нужно ≥ 100 событий; до этого — от «Schedule») | Similar segments / Optimized targeting на конверсии `purchase` | Lookalike от CompletePayment / Purchase |

## 11. Проверка

### GTM Preview
1. tagmanager.google.com → Preview → `https://shymkent.studio/?analytics_debug=1`.
2. Пока нет выбора в баннере — в Consent у всех storage `denied`, теги Google не загружаются (режим basic).
3. «Принять все» → события `consent_update`, затем `page_view`, `view_section`… ; пройдите бронь → `booking_started`, `booking_step_viewed` по шагам, `booking_request_submitted` (только после «Заявка отправлена»). Подробная проверка воронки и оплаты — docs/BOOKING_FUNNEL_ANALYTICS.md.

### GA4 DebugView
Admin → DebugView. Откройте сайт с `?analytics_debug=1` (или включите режим отладки в CRM → Аналитика → Диагностика) и с расширением Google Tag Assistant. Подтверждённая бронь: подтвердите тестовую бронь в CRM — через 1–5 минут (очередь интеграций) событие `purchase` появится в Realtime.

### Meta Events Manager / TikTok / Reddit / X
Test events / Diagnostics. Браузерные события — при заходе с согласием на рекламу; серверные — кнопкой «Отправить тестовые серверные события» в CRM (только для платформ с тестовым кодом, реальные конверсии не искажаются) и затем реальной заявкой.

### Диагностика в CRM
CRM → Аналитика → Диагностика: какие интеграции подключены (браузер / сервер), режим Consent Mode, dry-run, согласие и GPC в этом браузере, журнал событий этого браузера (режим отладки), последние серверные конверсии с результатом, журнал доступа.

## 12. Проверка согласия

1. Новый браузер (инкогнито) → баннер виден, в DevTools → Network нет запросов к googletagmanager / facebook / tiktok / reddit / twitter, в Application → Cookies нет `_ga`, `_fbp`, `_ttp`.
2. «Отклонить» → cookie `ss_consent=1.a0.m0.…`, после перезагрузки баннера нет, внешних запросов нет.
3. «Настройки cookie» в подвале → включить только «Аналитика» → грузится только GA4/GTM; пиксели рекламы — нет.
4. Отключить ранее данное согласие → сайт удаляет cookie платформ и перезагружает страницу.
5. Браузер с Global Privacy Control (Brave, DuckDuckGo, Firefox с GPC) → «Принять все» не включает рекламу; включить её можно только вручную в настройках.

## 13. Дашборд и доступ в CRM

* **Аналитика** (`/admin/analytics`): посетители, сессии, новые/вернувшиеся, просмотры, заявки, начатые/незавершённые/подтверждённые/отменённые брони, выручка (оплачено) и сумма подтверждённых, средний чек, конверсии, время до заявки/покупки, тарифы и комнаты, источники, посадочные страницы, рекламные платформы × кампании, CPL/CPA/ROAS, последние заявки (без контактов). Фильтры: сегодня, вчера, 7/30 дней, текущий/предыдущий месяц, свой период, платформа, кампания, источник, тариф/комната. Сравнение с предыдущим периодом в процентах.
* Посещения считаются **только для посетителей, давших согласие на аналитику**; заявки и деньги — все записи CRM. Поэтому конверсия «визит → заявка» считается по собственной статистике (визиты и заявки одних и тех же согласившихся посетителей).
* **Рекламные расходы**: API рекламных кабинетов не подключены — показывается «Ad cost integration not configured». Владелец/администратор вносит реальные суммы из счетов кабинетов (`/admin/analytics/spend`); выдуманные значения не подставляются. Сумма за период, частично попадающий в выбранный, учитывается пропорционально дням.
* **Роль «Аналитик»** (`ANALYST`): видит только аналитику, диагностику (без кнопки тестовой отправки) и CSV. Нет доступа к заказам, клиентам, платежам, настройкам, интеграциям, сотрудникам, секретам.
* **Приглашение**: Сотрудники → «Пригласить по email (без пароля)» → имя, email, роль «Аналитик». Человек получает письмо со ссылкой на страницу входа (без токенов) и входит кнопкой «Получить ссылку для входа» — одноразовая ссылка на его email (15 минут). Пароль не нужен.
* **Журнал доступа** (Диагностика, только для ролей с журналом): входы, неудачные попытки, просмотры аналитики (не чаще раза в 30 минут на человека), выгрузки CSV, изменения расходов и сотрудников. Пароли и токены не пишутся.

## 13a. Маркетолог: пиксели, коды, кнопки, лендинги

* **Роль «Маркетолог»** (`MARKETER`): аналитика + управление аналитикой + «Пиксели и коды» + «Лендинги». Нет доступа к заказам, клиентам, платежам, настройкам студии и сотрудникам. Пригласить: Сотрудники → «Пригласить по email» → роль «Маркетолог» (вход по одноразовой ссылке на email, без пароля).
* **Пиксели и коды** (`/admin/marketing`): ID Google Tag Manager, GA4, Google Ads (+ метки конверсий), Meta Pixel (Facebook · Instagram · Threads), TikTok, Reddit, Pinterest, X (+ ID событий), «Другие коды» (ChatGPT Ads, Яндекс Метрика, LinkedIn, Snapchat… — вставляются как есть), домены CSP, доп. параметры click ID, Consent Mode. Значение из CRM важнее переменной окружения. Сайт подхватывает изменения в течение ~1 минуты без деплоя (кэш 30–60 с).
* **Серверные токены** — только запись: хранятся зашифрованными (AES-GCM, ключ из `AUTH_SECRET`), после сохранения не показываются, в журнал пишется только имя поля. Смена `AUTH_SECRET` делает сохранённые токены нечитаемыми — их нужно ввести заново.
* Все коды запускаются **только после согласия** выбранной категории в cookie-баннере; в пиксели не передаются имена, телефоны, email.
* **Кнопки и CTR** (`/admin/analytics/buttons`): каждая кнопка сайта и лендингов (ID — атрибут `data-analytics-id` или «раздел.тип»), показы, визиты с показом, нажатия, нажавшие люди, CTR = визиты с нажатием ÷ визиты с показом.
* **Страницы** (`/admin/analytics/pages`): просмотры, посетители, входы, доля выходов, среднее время (пока вкладка видима), средняя глубина прокрутки, дочитали 50 % / 90 %, визиты с заявкой.
* **Посетители** (`/admin/analytics/visitors`): анонимные посетители (без контактов), первый источник, визиты, нажатия, была ли заявка; карточка — путь по визитам, кнопкам и заявкам.
* **Лендинги** (`/admin/marketing/landings`): конструктор страниц из блоков (первый экран, тарифы из каталога или свои, залы, фото/YouTube, отзывы — только настоящие, FAQ, форма заявки, текст, призыв с кнопками). Адрес `shymkent.studio/<адрес>` (казахские — `/kk/<адрес>`), черновик/публикация, индексация в Google (по умолчанию выкл.), предпросмотр черновика, дублирование, свои пиксели страницы. У каждой кнопки ID для отчёта по CTR.
* Заявка с формы лендинга → CRM «Заявки» (источник «Лендинг», UTM, click ID, лендинг на карточке) + письмо администратору + серверные конверсии `generate_lead`. Повторная отправка той же формы не создаёт дубль. Отчёт «Лендинги» — визиты → заявки → брони → подтверждённые по каждой странице.

## 14. Язык CRM

CRM переведена на русский, казахский и английский (`lib/admin-i18n/`, словари в `lib/admin-i18n/dict/*.ts`,
по каждой строке три языка рядом). Переключатель RU · KK · EN — вверху страницы (на телефоне — в
чёрной шапке) и в «Мой аккаунт». Выбор сохраняется в профиле (`User.uiLocale`) и в cookie для
страницы входа; по умолчанию — русский. Если строки нет на выбранном языке — показывается английская.
Даты, числа, проценты и деньги форматируются по `ru-RU` / `kk-KZ` / `en-US` в часовом поясе
Asia/Almaty; валюта всегда тенге. Имена клиентов, email, кампании, UTM и прочие данные не переводятся.
Названия комнат и тарифов показываются на казахском из каталога (поле «Название (KK)»), если интерфейс казахский.

## 15. Что владелец делает вручную

1. **Применить миграции** к production (`npm run db:deploy`) — до деплоя.
2. Создать аккаунты/контейнеры и вписать переменные в Vercel (разделы 4–8), затем Redeploy.
3. В Google Ads включить auto-tagging, создать конверсии, связать с GA4 и импортировать `purchase` (или загружать CSV).
4. В Meta подтвердить домен и настроить приоритет событий; включить CAPI-токен.
5. Добавить UTM-шаблоны во все кабинеты (раздел 9); имена кампаний — те же, что в «Рекламных расходах».
6. Создать аудитории и исключения (раздел 10).
7. Пригласить маркетолога (роль «Маркетолог») и аналитиков: Сотрудники → «Пригласить по email» → `nurorm11@gmail.com` и `shulanbai.fbr@gmail.com`, роль «Аналитик» (почта Gmail в production уже настроена, письмо уйдёт автоматически).
8. Ежемесячно вносить рекламные расходы (пока не подключены API кабинетов).
9. **Юридическое:** раздел «Cookie и аналитика» в Политике конфиденциальности — технический черновик; окончательный текст должен проверить юрист (в т.ч. передача данных рекламным платформам и, если включите, хэшей email/телефона).
10. Проверить казахские тексты CRM носителем языка (машинного перевода нет, тексты в `lib/admin-i18n/dict/`).
