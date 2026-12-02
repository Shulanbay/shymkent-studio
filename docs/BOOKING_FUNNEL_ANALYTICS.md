# Аналитика воронки бронирования

Как сайт Shymkent Studio измеряет путь клиента от открытия формы до оплаты, какие события
уходят в GTM / GA4 / Google Ads / Meta и другие платформы, как всё проверить и как построить
отчёт по воронке. Общая настройка аналитики (баннер cookie, ID, Conversions API, роли) —
в [ANALYTICS_SETUP.md](../ANALYTICS_SETUP.md).

## 1. Как устроена воронка на самом деле

Бронирование на сайте — это **заявка**, а оплата идёт отдельно:

1. Клиент открывает `/book` (кнопки «Записаться» на сайте ведут сюда).
2. Форма из 4 шагов: **тариф → комната (и число участников) → длительность, дата и время → контакты**.
3. «Отправить заявку» → сервер сохраняет бронь (статус «Заявка», номер `SS-00012`).
4. Студия подтверждает бронь в CRM и отправляет клиенту ссылку на оплату `/pay/…`.
5. Клиент платит картой через Halyk ePay. Либо оплачивает Kaspi / наличными / переводом, и сотрудник вносит оплату в CRM.

Отличия от типовой схемы из ТЗ:

| В ТЗ | На сайте |
|---|---|
| Pick Your Room — шаг 1 | Шаг 1 — **тариф** (`package`), комната — шаг 2 |
| services / add-ons, extra options (шаги 3–4) | **Отдельных add-ons и доп. опций (Extra Camera Angle и т.п.) в продукте нет.** Их роль играют тариф и длительность. События `booking_addon_*` / `booking_extra_*` не отправляются; если опции появятся, их добавят в `lib/analytics/booking.ts` по тому же стандарту. |
| customer details → оплата сразу | Контакты → **заявка** (`booking_request_submitted`) → подтверждение студией → оплата по ссылке |

Номера шагов (`step_number`) — по фактической воронке:

| step_number | step_name | Где |
|---|---|---|
| 1 | `package` | `/book`, тариф |
| 2 | `room` | `/book`, комната и участники |
| 3 | `date_time` | `/book`, длительность, дата, время |
| 4 | `customer_details` | `/book`, контакты и проверка заявки |
| 5 | `payment` | `/pay/…`, страница оплаты |

## 2. Итоговая воронка

```
booking_started                 открыл форму
→ booking_package_selected*     выбрал тариф (* только если сменил предвыбранный)
→ booking_room_selected*        выбрал комнату
→ booking_date_selected         выбрал дату
→ booking_time_selected         выбрал время
→ customer_details_completed    заполнил контакты и нажал «Отправить»
→ booking_request_submitted     сервер сохранил заявку
→ begin_checkout                нажал «Оплатить» на странице оплаты
→ payment_success               сервер подтвердил оплату в ePay
→ purchase                      покупка (с выручкой) — ключевая конверсия
```

\* Тариф и комната бывают уже выбраны: ссылка с сайта приносит `?service=pro&room=small`. Поэтому
для шагов надёжнее считать `booking_step_viewed` с нужным `step_name`, а не события выбора.

## 3. Все события

Общие параметры есть у каждого события. Их добавляет слой аналитики:
`event_id`, `studio_name` = «Shymkent Studio» (у событий воронки), `page_path` (без query string,
токен оплаты маскируется: `/pay/[token]`), `page_title`, `locale`, `traffic_source`, `source`,
`medium`, `campaign`, `content`, `term` (UTM визита).

| Событие | Когда отправляется | Параметры | Место отправки |
|---|---|---|---|
| `booking_started` | открыта форма брони, **один раз на поток** | `step_name`=package, `step_number`=1, `package_id/name`, `room_id/name`, `value`, `currency`, click ID* | `BookingForm` (эффект шага) |
| `booking_step_viewed` | шаг реально показан; **один раз на шаг за поток** (возврат назад и ре-рендеры не повторяют) | `step_name`, `step_number`, выбранные тариф/комната; на оплате — `booking_id` | `BookingForm` (эффект `[step]`), `PayContent` |
| `booking_package_selected` | тариф сменился (после изменения состояния) | `package_id/name`, `room_id/name`, `value`, `currency` | `BookingForm` → `ServiceStep.onChange` |
| `booking_room_selected` | комната сменилась | `room_id/name`, `package_id/name`, `participants` | `BookingForm` → `RoomStep.onChange` |
| `booking_duration_selected` | длительность сменилась | `duration` (мин), `value` (новая цена), тариф/комната | `BookingForm` → `ScheduleStep.onDuration` |
| `booking_date_selected` | выбрана другая дата | `selected_date` (YYYY-MM-DD), тариф/комната | `BookingForm` → `ScheduleStep.onDate` |
| `booking_time_selected` | выбрано другое время | `selected_date`, `selected_time` (HH:MM), `duration` | `BookingForm` → `ScheduleStep.onTime` |
| `booking_step_back` | кнопка «Назад» | `step_name`/`step_number` — куда вернулся, `previous_step_number` — откуда | `BookingForm.goTo` |
| `customer_details_completed` | «Отправить заявку» с валидными обязательными полями (имя, телефон, согласие); один раз на поток | `step_name`=customer_details, `selected_date/time`, `duration`, `value` | `BookingForm.submit` |
| `booking_request_submitted` | **сервер ответил 201** — заявка сохранена | `booking_id` (SS-…), тариф/комната, `selected_date/time`, `duration`, `participants`, `value` (сумма от сервера), `currency`, click ID* | `BookingForm.submit` (+ серверная копия в Conversions API с тем же `event_id`) |
| `booking_abandoned` | ушёл со страницы, начав выбирать и не отправив заявку | `step_name`, `step_number` — где ушёл | `BookingForm` (pagehide / уход со страницы) |
| `begin_checkout` | нажал «Оплатить» на `/pay/…`; один раз на открытие страницы | `booking_id`, `value` (к оплате), `currency`, `step_name`=payment, click ID* | `PayContent.pay` |
| `payment_failed` | банк отклонил оплату (`declined`) или платёж не удалось начать (`start_error`) | `booking_id`, `failure_reason` | `PayContent` |
| `payment_cancelled` | вернулся со страницы банка без оплаты (`?result=failure`: отменил или отказ банка — ePay их не различает) | `booking_id`, `failure_reason`=returned_without_payment | `PayContent` |
| `payment_success` | **сервер перепроверил платёж в ePay**, долг = 0 | `booking_id`, `transaction_id`, `value`, `currency` | `PayContent` → `reportConfirmedPayment` |
| `purchase` | то же, ключевая конверсия | как у `payment_success`; `event_id` = `purchase-SS-00012` | `PayContent` → `reportConfirmedPayment` (+ сервер) |
| `booking_completed` | то же; «бронь оплачена» для GTM/GA4 | как у `payment_success` | `PayContent` → `reportConfirmedPayment` |
| `purchase` (сервер) | **первые деньги по брони**: карта (callback / сверка ePay) или Kaspi / наличные / перевод, внесённые в CRM | `transaction_id`=номер брони, `value`=стоимость брони | `lib/payments/card.ts`, `lib/admin/payments.ts` → outbox → GA4 MP, Meta CAPI, TikTok, Reddit, Pinterest, X |

\* click ID (`gclid`, `gbraid`, `wbraid`, `fbclid`, `ttclid`, `rdt_cid`, `twclid`, `epik`, `msclkid`, `yclid`)
добавляются только к `booking_started`, `booking_request_submitted`, `begin_checkout`, `purchase`
и только при согласии на рекламные cookie.

### Чего в событиях никогда нет

Имени, телефона, email, комментария клиента. Параметры проходят белый список (`sanitizeParams` в
`lib/analytics/events.ts`). Всё, что похоже на email или телефон, отбрасывается, `booking_id` и
`transaction_id` принимаются только в формате `SS-…` / `T-…`, а click ID — только как токен
(без `@`, `+` и «голых» номеров телефона).

## 4. Защита от двойного счёта

* **Шаги:** `booking_step_viewed` и `booking_started` отправляются с ключом `once`
  (`<id потока>:step:<n>`). Повторные рендеры, двойной запуск эффектов в React Strict Mode и
  возврат на шаг не дают второго события. События, записанные до старта аналитики или до
  `page_view` новой страницы, ждут его и уходят один раз сразу после него.
* **Выборы** отправляются после вызова `setState` и только если значение действительно изменилось.
* **Purchase в браузере:** только после того, как `/api/pay/[token]/sync` перепроверил платёж в
  ePay. Просто открыть страницу с `?result=success` недостаточно. Повторно — никогда: номер брони
  запоминается в браузере (без согласия — до конца визита), и `reportConfirmedPayment` второй раз
  ничего не шлёт. Если на момент открытия бронь уже оплачена, страница показывает «Оплачено» без событий.
* **Браузер + сервер:** у браузерного и серверного purchase общий `event_id` = `purchase-<номер брони>`.
  По нему дедуплицируют Meta, TikTok, Reddit, Pinterest и X. GA4 и Google Ads дедуплицируют покупку по `transaction_id`.
* **Сервер:** одна задача purchase на бронь и платформу (`conversion:purchase:<booking>:<platform>`),
  сколько бы платежей ни было. Перед отправкой задача проверяет, что бронь всё ещё оплачена:
  после полного возврата или сторно отправка пропускается (`skipped: not_paid`).
* Подтверждение брони в CRM **больше не считается покупкой**. Раньше это был серверный Purchase;
  теперь purchase — только оплата. Старые задачи в очереди (`booking_completed` / `booking_confirmed`)
  доставляются под новыми именами.

## 5. Переменные окружения

ID задаются через переменные окружения или в CRM → «Пиксели и коды» (CRM важнее). Пустая
переменная — провайдер выключен, сайт работает без ошибок.

| Переменная | Что это |
|---|---|
| `NEXT_PUBLIC_GTM_ID` | Google Tag Manager, `GTM-XXXXXXX`. События идут в `window.dataLayer` |
| `NEXT_PUBLIC_GA4_MEASUREMENT_ID` | GA4 напрямую, `G-XXXXXXXXXX`. **Не заполняйте, если GA4 настроен внутри GTM** — иначе двойной счёт |
| `GA4_API_SECRET` | серверный purchase в GA4 (Measurement Protocol) |
| `NEXT_PUBLIC_GOOGLE_ADS_ID` | Google Ads, `AW-…` |
| `NEXT_PUBLIC_GOOGLE_ADS_LABEL_PURCHASE` | метка конверсии «Оплата брони» (новое) |
| `NEXT_PUBLIC_GOOGLE_ADS_LABEL_BOOKING` / `_BEGIN` / `_LEAD` / `_CONTACT` | заявка на бронь / начало брони / тур / контакт |
| `NEXT_PUBLIC_GOOGLE_ADS_ENHANCED_CONVERSIONS` | `true` — расширенные конверсии (хэши), только с согласием |
| `NEXT_PUBLIC_META_PIXEL_ID`, `META_CAPI_ACCESS_TOKEN` | Meta Pixel и Conversions API |
| `META_TEST_EVENT_CODE` | код тестовых событий Meta (только на время проверки) |
| `NEXT_PUBLIC_TIKTOK_PIXEL_ID`, `NEXT_PUBLIC_REDDIT_PIXEL_ID`, `NEXT_PUBLIC_PINTEREST_TAG_ID`, `NEXT_PUBLIC_X_PIXEL_ID` (+ их серверные токены) | другие платформы, см. ANALYTICS_SETUP.md |
| `NEXT_PUBLIC_ANALYTICS_DISABLED_PROVIDERS` | **новое:** выключить провайдеров, не удаляя ID: `meta,tiktok` (список: gtm, ga4, google_ads, meta, tiktok, reddit, pinterest, x). Выключает и тег в браузере, и его Conversions API |
| `NEXT_PUBLIC_CONSENT_MODE` | `basic` (по умолчанию): теги Google — только после согласия |

После изменения `NEXT_PUBLIC_*` в Vercel нужен новый деплой. Изменения в CRM → «Пиксели и коды»
применяются без деплоя.

## 6. Согласие (cookie consent)

* До выбора в баннере не грузится ни один внешний скрипт. События страницы копятся и
  отправляются после согласия.
* «Аналитика» разрешает GTM, GA4 и first-party статистику CRM. «Реклама» разрешает Google Ads,
  Meta, TikTok, Reddit, Pinterest, X и click ID в событиях.
* «Отклонить» — никуда ничего не отправляется.
* GTM получает `consent_update` (`consent_analytics`, `consent_advertising`) и Consent Mode v2.
  Теги внутри GTM настраивайте с учётом согласия (раздел 7).

## 7. Настройка GTM

1. **Variables → New → Data Layer Variable** — по одной на параметр: `step_name`, `step_number`,
   `booking_id`, `transaction_id`, `value`, `currency`, `package_id`, `package_name`, `room_id`,
   `room_name`, `selected_date`, `selected_time`, `duration`, `failure_reason`, `event_id`,
   `source`, `medium`, `campaign`.
2. **Triggers → Custom Event:**
   * `booking_funnel` — Event name (regex) `^(booking_.*|customer_details_completed|begin_checkout|payment_.*|purchase)$`;
   * `purchase` — Event name `purchase`.
3. **Tags:**
   * GA4 Configuration / Google tag с вашим `G-…`. Тогда **не** заполняйте `NEXT_PUBLIC_GA4_MEASUREMENT_ID`.
   * GA4 Event, триггер `booking_funnel`, Event Name `{{Event}}`. Параметры — переменные из п.1
     (для `purchase` обязательно `transaction_id`, `value`, `currency`).
   * Meta / Google Ads через GTM **не дублируйте**, если они уже заданы в «Пиксели и коды» или в env.
4. **Consent:** у каждого тега Additional consent checks — `analytics_storage` (GA4) или
   `ad_storage` (реклама).
5. **Submit → Publish.**

## 8. Настройка GA4

1. Admin → Events: после первых данных появятся события воронки.
2. **Key events:** `purchase` (основная), `booking_request_submitted`, по желанию `begin_checkout`.
3. **Custom definitions → Create custom dimension (Event scope):** `step_name`, `package_id`,
   `room_id`, `failure_reason`, `selected_time`. Metric: `step_number`, `duration`.
4. Admin → Data streams → Measurement Protocol API secrets → создайте секрет → `GA4_API_SECRET`.
   Тогда purchase придёт и с сервера, даже если клиент оплатил в другом браузере. GA4 сведёт
   дубли по `transaction_id`.
5. Admin → Data settings → Data retention → 14 months.

## 9. Настройка Google Ads

1. Goals → Conversions → New → Website → **Manual setup**: «Оплата брони» — категория Purchase,
   Value «Use different values», Count **One**. Скопируйте label → `NEXT_PUBLIC_GOOGLE_ADS_LABEL_PURCHASE`
   (или поле в CRM → «Пиксели и коды»).
2. Отдельно — «Заявка на бронь» (Submit lead form) → `…_LABEL_BOOKING`, вторичная.
3. **Не включайте одновременно** конверсию «Оплата брони» из тега и импорт той же покупки из GA4
   или CSV («CSV для Google Ads»). Выберите один источник, иначе Google Ads посчитает покупку дважды.
4. Связь с GA4: Admin → Product links → Google Ads (для аудиторий и импорта).

## 10. Настройка Meta Events Manager

1. Pixel ID → `NEXT_PUBLIC_META_PIXEL_ID`. Conversions API token → `META_CAPI_ACCESS_TOKEN`.
2. События: `StartBooking` (custom, начало брони), `Schedule` (заявка), `InitiateCheckout`
   (переход к оплате), `Purchase` (оплата, браузер + сервер с одинаковым `event_id`).
3. Events Manager → Data sources → Pixel → **Event deduplication** должно показать «Deduplicated»
   у Purchase и Schedule.
4. Aggregated Event Measurement: приоритет Purchase > Schedule > InitiateCheckout > StartBooking.
5. Custom conversion «Оплата брони» не нужна: оптимизируйте кампании на **Purchase**.

## 11. Проверка

### Локально (development)

`npm run dev`, откройте `/book`. В development каждое событие печатается в консоль браузера:
`[analytics] event {name, params, sent_to}`. В production консоль молчит. Включить журнал на
проде можно один раз, открыв любую страницу с `?analytics_debug=1`; журнал виден и в
CRM → Аналитика → Диагностика.

### GTM Preview

1. GTM → **Preview** → адрес сайта.
2. Примите cookie → пройдите бронь. В левой колонке по порядку: `booking_started`,
   `booking_step_viewed` ×4 (package, room, date_time, customer_details), выборы,
   `customer_details_completed`, `booking_request_submitted`.
3. Во вкладке Data Layer — параметры. Убедитесь, что нет имени, телефона и email.
4. Нажмите «Назад» → одно `booking_step_back`. Снова «Далее» → **нет** второго `booking_step_viewed`.

### GA4 DebugView

Admin → DebugView. С GTM Preview отладка включается сама. Без GTM откройте сайт с
расширением Google Analytics Debugger. Проверьте `purchase`: `transaction_id` = `SS-…`, `value`, `currency` = KZT.

### Meta Pixel Helper

Расширение Meta Pixel Helper показывает `StartBooking`, `Schedule`, `InitiateCheckout`, `Purchase`
и `eventID`. Серверные события видны в Events Manager → **Test events**: задайте `META_TEST_EVENT_CODE`,
а после проверки удалите.

### Тестовая оплата

Нужен тестовый терминал ePay и тестовая бронь. Откройте ссылку оплаты → «Оплатить» (`begin_checkout`)
→ оплатите тестовой картой → вернётесь на `/pay/…?result=success`: «Проверяем оплату…», затем
`payment_success`, `purchase`, `booking_completed`. Обновите страницу — **новых purchase нет**.

## 12. Отчёт по воронке для таргетолога

### GA4 → Explore → Funnel exploration

1. **Explore → Funnel exploration → Blank.**
2. **Steps** (Open funnel: off; «Make indirectly followed»):
   1. Начали — event `booking_started`;
   2. Комната — event `booking_step_viewed`, параметр `step_name` = room;
   3. Дата и время — `booking_time_selected`;
   4. Контакты — `customer_details_completed`;
   5. Заявка — `booking_request_submitted`;
   6. К оплате — `begin_checkout`;
   7. Оплата — `purchase`.
3. GA4 покажет по каждому шагу: пользователей, **конверсию в следующий шаг**, **процент ухода** (abandonment rate)
   и общую конверсию от первого до последнего шага.
4. **Breakdown:** `Session source / medium`, `Session campaign` — конверсия по источникам и кампаниям.
   Для сравнения комнат и тарифов используйте custom dimensions `room_id` / `package_id`.
5. Оплата обычно приходит через дни после заявки. Для шагов 6–7 включите **Elapsed time** или
   постройте отдельную воронку «Заявка → Оплата» с окном 30 дней.

### Покупки и выручка по кампаниям

Reports → Monetization → Ecommerce purchases или Explore → Free form: dimensions
`Session campaign`, `Session source / medium`; metrics `Purchases` (или Event count для `purchase`),
`Purchase revenue`. Выручка и ROAS по рекламным расходам — также в CRM → Аналитика → «Кампании».

### Где уходят клиенты

Explore → Free form: event `booking_abandoned`, dimension `step_name`. Это шаг, на котором
закрыли страницу. Вместе с Funnel exploration видно, какой шаг теряет больше всего.

### В CRM (без GA4)

CRM → Аналитика: KPI «Начали бронирование → Заявка» и источники / кампании (first-party
данные, с согласием на аналитику). Посещения отдельного клиента и его события видны в
«Посетители».
