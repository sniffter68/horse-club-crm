# UX Contract

## Клиент и наличные в кассе (2026-12-01)

Источник: задача владельца об оплате из занятия. `CashDeskPaymentModal` передаёт ФИО вместе с UUID в общий `ClientSelectWithCreate`. Выбранный клиент сохраняется в опциях вне первой страницы поиска; имя берётся из загруженных клиентов, переданного ФИО или отдельного запроса клиента (прямой объект либо `{ data: клиент }`). До загрузки показывается «Клиент (загрузка...)», UUID остаётся значением формы. Для наличных внесённая сумма равна сумме чека и следует за её изменениями до первого ручного ввода; ручной ввод и кнопки суммы сохраняют выбор кассира. Недостаточная внесённая сумма блокирует оплату. Проверки: `lesson-payments.spec.ts`, `cash-desk.spec.ts`.

## Ошибки API и обратная связь (2026-12-01)

Источник: задача владельца о сквозном аудите ошибок; подробности — `docs/error-feedback-audit.md`.
Канонический путь ошибок: `httpClient` / `tmaRequest` → `apiFeedback` → `ApiNotifications` → Ant Design App message.
Строки и массивы NestJS показываются по-русски; неизвестные 5xx скрывают технические подробности.
Прерывание запроса при уходе со страницы не показывает тост. Обновление сессии выполняется до уведомления;
успешный refresh не сообщает об ошибке. Одинаковые ошибки за две секунды объединяются; Refine не дублирует тост HTTP-клиента.
Локальный Alert сохраняет причину ошибки рядом с формой. При ошибке данные формы остаются для исправления.
Критичные мутации используют блокировку повторного запуска и disabled/loading; успех объявляется после ответа сервера.
Ошибка обновления списка после сохранения в StableEntryModal сообщает, что запись уже сохранена.
Проверки: `apiFeedback.test.ts`, `useApiNotificationProvider.test.ts`, `error-contract.test.cjs`, сценарии `cash-desk.spec.ts`.

## Compact UI и демо-стенд (2026-11-27)

Источник: задача владельца, [API и запуск демо](docs/compact-demo.md). CatalogList объединяет
поиск, фильтры, создание и настройку колонок в toolbar. ResponsiveTable использует явный
вариант `compact` для каталогов, платежей и ConfigurableTable. RowActions раскрывает действия
строки, поддерживает клавиатуру и возвращает фокус по Escape. Сводка абонемента открывает
полные сведения по нажатию; длинные направления тренера доступны в TableCellText.
Настройки соседства денников открываются из toolbar. Сайдбар сохраняет состояние локально.
DemoBanner показывает статус после ответа API, скрывает сброс для READ_ONLY/тренера,
подтверждает сброс Ant Modal и сохраняет ошибку для повтора. Успех перезагружает страницу.
Быстрый вход не передаёт пароли; сервер выдаёт обычную cookie-сессию. Проверки: compact-demo.spec.ts,
demo.test.cjs и demo.postgres.test.cjs. Токены плотности: DESIGN.md → index.css.

## Персонал: специализация и доступ (2026-11-25)

Источник — задача владельца о шаге 4 внедрения тумблеров. Владелец плашек специализации — общий `ToggleSettingRow`, переключателя доступа — `staff/CrmAccessToggle` (плашка / компактный Switch). Изменение в форме сохраняется общим `StableEntryModal`; таблица отправляет PATCH сразу. Отключение подтверждается Ant Design App Modal с фокусом на «Отмена». READ_ONLY и собственная учётная запись блокируют переключатель. Отключение входа сохраняет активность сотрудника, смены и выплаты; API отзывает JWT и защищает последнего администратора. Мягкое предупреждение `trainerServiceWarning` применяется в LessonDrawer и TriadBookingModal без запрета сохранения. Контракт и проверки: `docs/staff-toggles.md`, `staff-toggles.spec.ts`, `staff-lifecycle.test.cjs`.

## Видимость абонементов (2026-11-24)

Список и сброс фильтров выбирают активные абонементы. Завершённые доступны через явный статус, в карточке клиента — через `MembershipVisibility` и кнопку «Показать завершённые (N)». Для списания доступны только действующие абонементы; проверка `memberships/activity.ts` общая для форм расписания. Сервер проверяет баланс, точный срок, начало действия, отмену и архив. Контракт: `docs/membership-visibility.md`.

## Мобильный мастер записи тренера (2026-11-22)

Источник — задача владельца; реализация и ограничения: `docs/quick-trainer-booking.md`. Для создания из `/trainer` и кабинета тренера Telegram владелец теперь `QuickTrainerBookingDrawer` вместо LessonDrawer. Четыре шага, исходная дата сетки, исходное время пустой ячейки либо ближайшее свободное; выбор другого тренера только с lessonCreateAny. Услуга, длительность и свободный манеж подставляются автоматически. Оплата и абонемент в мастере не выбираются. Bottom-sheet использует общий entryDrawerTheme, Ant Design Drawer/DatePicker/Input/Button/Tag, русскую локаль и App feedback. Поиск временный, с debounce и отменой; ошибка сохраняет ввод, повторная отправка блокируется. READ_ONLY скрывает запись, сервер повторно проверяет модуль и актуальные права. Успех показывает «Запись создана», закрывает мастер и перечитывает расписание без перехода. Проверки: `quickTrainerBooking.test.ts`, `quick-trainer-booking.spec.ts`, `quick-trainer-booking.test.cjs`; регрессия — workspace/trainer-tma.

## Замена лошади тренером в любых занятиях (2026-11-22)

Источник — задача владельца; политика: `docs/role-access.md`. Владелец настройки — существующая Ant Design Form/Switch в RoleAccessPage с подтверждением сохранения. `horseReplaceAny` включает `horseReplaceOwn`; выключение `horseReplaceOwn` выключает оба. Общая проверка `mayReplaceHorse` разрешает чужие занятия только с серверным `horseReplaceAny`. Карточки `/trainer` используют общий ReplaceHorseAction, как расписание и список проблемных записей. READ_ONLY скрывает замену; ошибка сохраняет выбор и причину, повтор блокируется до ответа. Проверки: `role-access.test.cjs`, `booking-rules.test.cjs`, `access.test.ts`, `role-access.spec.ts`, `horse-replacement.spec.ts`. Визуальные токены и отдельная авторизация Telegram сохраняются.

## Создание занятий тренерами (2026-11-22)

Источник — задача владельца; политика и API: `docs/role-access.md`. Переключатели создания в своё расписание и для любого тренера используют существующую форму с подтверждением сохранения. Включение второго включает первое; выключение первого выключает второе. CRM-шахматка скрывает создание при запрете обоих прав, ошибке загрузки прав или отсутствии `FULL` доступа к расписанию. Общая шторка LessonDrawer сохраняет выбранного тренера при разрешении любого и закрепляет привязанного тренера при разрешении только своего. Права обновляются по `role-access-changed`; финансовые поля тренеру не показываются. Проверки: `trainer-booking.test.cjs`, `role-access.test.cjs`, `workspace.spec.ts`, `role-access.spec.ts`.

## Дата оборотов кассы и здоровье лошади (2026-11-21)

Источник — задача владельца; контракт API и проверки: `docs/cash-date-basis.md`. Выбором даты поступлений владеет существующий Ant Design Segmented в CashDeskBook. `dateBasis=service|payment` сохраняется в URL, по умолчанию `service`; смена режима отменяет устаревший запрос, ошибка допускает повтор. Оба endpoint сводки используют общий paymentTurnover с серверной сортировкой и пагинацией. Текущие остатки, расходы и общий кассовый журнал сохраняют прежнюю дату учёта. Во вкладке карточки лошади «Здоровье и ковка» остаются VetJournal и календарь назначений; дублирующая секция под вкладками удалена, маршрут `/horse-health-logs` сохранён. Проверки: `payment-turnover.test.cjs`, `cash-balance.test.cjs`, `cash-desk.spec.ts`, `vet-log.spec.ts`.

Контур клиентов, абонементов, лошадей и ветеринарии: карточка клиента сохраняет активные и завершённые собственные/семейные абонементы, историю DEBIT/REFUND и самостоятельных тренировок без дублирования проекции журнала. Единицы занятий — шт., депозита — руб.; даты операций — Москва. Карточка лошади показывает владельца и фактический денник, ссылка открывает его на карте. Фильтры календаря «Просрочено», «Ближайшие 14 дней», «Выполнено» применяются сервером до пагинации. Источник правил, новый API отвязки с причиной, финансовые последствия и проверки: `docs/operations-audit-2026-11-21.md`.

## KPI дашборда (2026-11-21)

Все четыре KPI в `AdminDashboardPage` — React Router Link всей поверхностью, без вложенных интерактивных элементов. «Занятий сегодня» и «Ожидают подтверждения» открывают `/schedule`, «Активных всадников» — `/clients` с активными клиентами по умолчанию, «Новые заявки» — `/leads`. Расписание не читает URL-фильтры даты/подтверждения, поэтому ссылки не добавляют их. Hover/active/focus принадлежат общему `crm-card-link` в `ui-polish.css`, также используемому кассами в шапке. Подписи всегда видимы, карточки равной высоты на 1440/390px, reduced motion отключает сдвиг. Проверки: `frontend/e2e/dashboard.spec.ts` (клик по углу, Enter, фокус, геометрия, переполнение).

## Параметры помещений в конструкторе (2026-11-21)

Источник — задача владельца; API: `stalls.service.ts`, `LayoutBlockDto`. Существующая шторка `StableEntryModal` открывается по кнопке помещения в конструкторе и редактирует `name`, `number`, тип `STALL`/`PONY_PEN`/`SERVICE`, корпус и размеры сетки. «Применить к схеме» обновляет черновик; «Сохранить схему» записывает его целиком. «Сохранить изменения» в шторке сохраняет всю текущую раскладку и оставляет конструктор включённым. Ошибка сохраняет ввод. Сервер проверяет итоговые пересечения и запрет превращения занятого денника в SERVICE; запись параметров, номера лошади и CashAuditLog атомарна. Название и номер — отдельные поля; оба доступны в списке, карточке и на карте. SERVICE отображается без номера и признаков размещения. Новые визуальные токены не вводятся; шторка и поля принадлежат Ant Design/EntryOverlay. Проверки: `stall-mutations.test.cjs`, `stall-map.postgres.test.cjs`, `stall-map.spec.ts`.

## Изменение и удаление денников (2026-11-21)

Название и номер на карте редактируются в `StableEntryModal` (drawer), в списке — через `CatalogEditAction` / `CatalogDrawerForm`. Удалением в обоих местах владеет `StallDeleteAction`: подтверждение Ant Design, проверка UUID, блокировка повторного запроса, сохранение контекста при ошибке, русское сообщение и обновление данных после успеха. Уведомления — `App.useApp`, обновление списка — Refine invalidation, обновление карты — её refresh. READ_ONLY скрывает мутации. Занятый денник удалять нельзя; история свободного сохраняется. Проверки: `stall-mutations.test.cjs`, `stall-map.postgres.test.cjs`, `stall-map.spec.ts`.

## Индивидуальная ставка тренера (2026-11-19)

Источник — задача владельца и `docs/trainer-commission.md`. Полем ставки владеет TrainerForm с Ant Design Form/InputNumber; создание и редактирование остаются в CatalogForm/EntryOverlay. Значение 0–100%, быстрые кнопки 30/50/100%, сохранение через существующую кнопку с защитой повторной отправки. Ошибка сохраняет ввод и допускает повтор. При отсутствии FULL STAFF_PAYROLL поле скрыто; просмотр ставки следует правам финансовых полей. В карточке и списке используется Ant Design Tag. TrainerStatements показывает сохранённую ставку ведомости и каждой строки; смена текущей ставки не меняет показанные исторические начисления. Проверки: trainer-commission.spec.ts, trainer-statements.spec.ts, trainer-commission.test.cjs и PostgreSQL integration.

## Быстрые действия расписания (2026-11-06)

Источник: задача владельца, `bookings/booking-rules.service.ts` и `docs/schedule-interactions.md`. Сеткой ресурсов владеет ResourceSchedule, компактной формой — QuickSlotBooking (Ant Design Popover/Form/Select), поиском клиента — ClientSelectWithCreate. Слот задаёт московское время и ресурс; начальная длительность 60 минут. Расширенные параметры открывают TriadBookingModal с введёнными значениями. Перенос использует HTML5 drag-and-drop с шагом 15 минут, сохраняет длительность, проверяет полный интервал без фильтров, показывает ожидающий статус и откатывает карточку при отказе сервера. Недоступные мутации скрыты или выключены для READ_ONLY. Альтернатива перетаскиванию — редактирование бронирования или шторка «Перенос занятия» с выбором времени, тренера и манежа. Проверки: `schedule-interactions.spec.ts`, `reschedule.test.ts`, `booking-rules.test.cjs`.

## VK тренера (2026-11-05)

Источник: задача владельца и `docs/trainer-vk-binding.md`. Формой владеет CatalogForm/EntryOverlay, полем «VK ID» — общий VkProfileField, привязкой в карточке — VkProfileLink. ADMIN/MANAGER с FULL SCHEDULE видят мутации. Ошибка сохраняет ввод и отображается в Alert; во время запроса повтор заблокирован. Переход к персоналу не нужен. Проверки: `backend/test/trainer-vk-binding.test.cjs`, `frontend/e2e/vk-link.spec.ts`.

## Общие настройки колонок (2026-11-05)

Источник — задача владельца о масштабировании паттерна клиентов, `docs/table-columns.md`. Владелец предпочтений — `useTableColumns` / `useColumnPreferences`; панель — общий `TableColumnSettings` (Ant Design Popover/Checkbox/Button), таблица — `ConfigurableTable` / `ResponsiveTable`. Фиксированные поля не скрываются и не перемещаются. `hidden` и отсутствие колонки по RBAC имеют приоритет над localStorage. Ошибка сохранения оставляет изменения в памяти с предупреждением. Escape закрывает панель и возвращает фокус кнопке. Поиск, URL, сортировка, пагинация и мутации остаются у прежних владельцев. Проверки: `useTableColumns.test.ts`, `table-columns.spec.ts`, прежние сценарии клиентов и CRUD.

## Колонки клиентов (2026-11-03)

Источник — задача владельца и `docs/clients-columns.md`. Панель `ClientColumnSettings` использует Ant Design Popover/Checkbox/Button; `useClientColumns` сохраняет только предпочтения колонок в localStorage. Клиент/телефон и действия всегда закреплены; настройки не меняют права и серверные фильтры, сортировку, пагинацию. Заметки доступны по нажатию, на телефоне сохраняются карточки `ResponsiveTable`. Ошибка storage сохраняет настройки в памяти и показывает предупреждение. Проверки: `useClientColumns.test.ts`, `clients-memberships.spec.ts`.

## Карточки клиента и лошади (2026-10-29)

Источник — задача владельца о переработке карточек. Общий владелец информационных секций — `cards/ProfileDetails.tsx`, диалогов — Ant Design Modal, редактирования — `CatalogEditAction` и существующая шторка. Имя и роль/статус находятся в хедере рядом с действиями. В карточке клиента «Удалить» вызывает прежний `ArchiveAction` с проверкой истории и подтверждением; READ_ONLY скрывает мутации. Телефон и email используют tel/mailto, VK — существующий `VkProfileLink`. Предстоящие занятия лошади загружает `HorseIssues` с прежними состояниями загрузки, ошибки и повтора. Тело прокручивается внутри окна, на телефоне поля становятся одной колонкой. Проверки: `entity-edit.spec.ts`, `client-archive.spec.ts`, `vk-link.spec.ts`, `horse-replacement.spec.ts`.

## Жизненный цикл персонала (2026-10-26)

Закрытые периоды: источник — задача владельца и `docs/staff-payroll.md` («Закрытые периоды и отмена оплаты»). Владелец маркеров — StaffPage/paidPeriodFor; источник дат — `/staff/:id/paid-periods`. Ячейки приглушены, замок раскрывает дату ведомости по наведению/фокусу, мутации отключены. Форма смен — StableEntryModal drawer и Ant Design DatePicker с disabledDate; ошибка проверки периодов блокирует сохранение. ADMIN отменяет оплату в списке ведомостей через Ant Modal; ошибка сохраняет контекст, успех обновляет статус. Checkbox force явно подтверждает отмену затронутых выплат/расходов вместе с корректировкой смен. READ_ONLY скрывает управление. Тесты: staff-payroll-lock.test.cjs, types.test.ts, staff-payroll-lock.spec.ts.

Источник — задача владельца и `docs/staff-lifecycle.md`. Фильтры роли, архива, присутствия и пагинация хранятся в URL. Владелец формы — шторка StableEntryModal с Ant Design Form/Select/Checkbox; ошибка сохраняет ввод, успех обновляет персонал и тренеров. Архив подтверждается Ant Design Modal и сохраняет историю. Начало/окончание смены доступны при FULL; чужие смены меняет ADMIN. READ_ONLY скрывает мутации. Токены DESIGN.md сохраняются. Проверки: staff-lifecycle.test.cjs и staff-lifecycle.spec.ts.

## Единая запись на тренировку (2026-10-26)

Источник — задача владельца, `docs/unified-lesson-booking.md`. Канонический компонент создания — `schedule/LessonDrawer`, форма — `StableEntryModal`, поля — Ant Design/`BookingDateTimePicker`/`ClientSelectWithCreate`. Дашборд, кнопка расписания, календарь и сетки ресурсов используют его напрямую. Слот задаёт московское время и тренера/манеж; тренер слота имеет приоритет над предпочтениями клиента. Ошибка сохраняет ввод, успех закрывает шторку, обновляет расписание и дашборд. Перенос занятия и редактирование существующего бронирования остаются отдельными операциями. Проверки: `LessonDrawer.test.ts`, `dashboard.spec.ts`.

## Параллельные индивидуальные занятия

Источник — задачи владельца от 26.10.2026 и 05.11.2026, `docs/parallel-individual-lessons.md`, `docs/trainer-concurrency.md`. Владельцы: `ScheduleEventContent` для карточек, `parallelLayout` для колонок ресурсов, `useScheduleConflicts` и `ScheduleConflictNotice` для подсказок. `LessonDrawer` и `TriadBookingModal` показывают пиковую занятость и свободные места на выбранный интервал; пересечение тренера допустимо в пределах его вместимости, исчерпанный лимит блокирует сохранение. Пересечение лошади блокирует; сервер также проверяет занятость клиента. Учитывается выбранный интервал независимо от фильтров, редактируемая запись исключается, устаревшие запросы отменяются. Ошибка загрузки не показывает ложный ноль занятых мест; сервер всегда повторно проверяет ресурсы. Визуальные токены не меняются. Проверки: `parallel-lessons.test.cjs`, `booking-rules.test.cjs`, `parallelLayout.test.ts`, `triad-booking.spec.ts`, `dashboard.spec.ts`.

## Совместное использование абонементов

Источник — задача владельца от 23.10.2026 и `docs/shared-family-memberships.md`. Канонический владелец управления участниками — `memberships/SharedMembershipAccess.tsx`; поиск — `ClientSelectWithCreate`, подтверждение отзыва — Ant Design Popconfirm, обратная связь — Alert/App message. Ошибка сохраняет выбор; успех обновляет клиентов и абонементы. READ_ONLY скрывает мутации. Обе формы записи показывают владельца семейного абонемента. Проверки — `clients-memberships.spec.ts`, `triad-booking.spec.ts`, `backend/test/shared-memberships.test.cjs`.

## Быстрый перевод денников (2026-10-22)

Корпуса и конструктор (17.11.2026): источник — задача владельца и `docs/stable-buildings.md`. Канонические владельцы: Ant Design Tabs/Modal/Select/InputNumber, StableEntryModal drawer, Alert и App message. Вкладка корпуса сохраняется в URL. Черновик схемы сохраняется явно; ошибка сохраняет координаты, отмена/уход подтверждаются, повторная отправка блокируется. Drag & Drop имеет альтернативы кнопками сдвига и выбором через пустую ячейку. READ_ONLY скрывает конструктор и управление корпусами. Тесты: `backend/test/stable-buildings.test.cjs`, `frontend/e2e/stall-map.spec.ts`.

Быстрый перевод денников описан в `docs/stall-map.md`. Шторка карточки — StableEntryModal/EntryOverlay; подтверждение перевода — Ant Design Modal, выбор — Select, ошибки — Alert, успех — App message. Свободные денники сверху, занятые явно предлагают рокировку; предупреждения рассчитывает backend для обоих мест. Подтверждение недоступно до расчета, UUID проверяются до запроса. Сбой сохраняет выбор, успех обновляет карту без навигации; READ_ONLY скрывает мутации. Проверка: `frontend/e2e/stall-map.spec.ts`.

## Предпочтения клиента для занятий

Канонический владелец селекторов — Ant Design Select в общей форме клиента; автоподстановка обеих форм расписания и быстрой записи с дашборда — `schedule/useClientPreferences.ts`. Автоматический выбор следует смене клиента, ручной выбор и очистка сохраняются до закрытия формы. Редактирование существующего занятия сохраняет его ресурсы. API, миграция и тесты: `docs/client-preferences.md`. Проверка быстрой записи: `docs/dashboard-booking-preferences.md`.

## Архив клиентов и абонементов

Источник: [правила и API архива](docs/client-membership-archive.md), задача владельца от 21.10.2026. Общий владелец подтверждения — `clients/ArchiveAction.tsx` с Ant Modal/App message. Диалог получает полные счётчики истории с сервера, фокусирует отмену, блокирует закрытие и повтор во время запроса, сохраняет ошибку для повторной попытки. Сервер повторно решает hard/soft delete в транзакции. Кнопки мутаций следуют FULL SCHEDULE и ADMIN/MANAGER; кассовые права проверяются отдельно. Архивный клиент отмечен серым бейджем и восстанавливается из фильтра «Архив». Архивный абонемент остаётся в карточке и истории; предупреждение предлагает оформить возврат остатка в кассе. Список сохраняет фильтры и корректирует страницу после удаления. Визуальные токены не меняются. Проверки: `backend/test/archive.test.cjs`, `frontend/e2e/client-archive.spec.ts`, `clients-memberships.spec.ts`.

## Product context

Закрытие месяца (задача владельца от 29.10.2026, `docs/membership-accrual.md`): `MonthlyClosingPanel` использует Ant Design Modal/Alert и общий App message. ADMIN/MANAGER с FULL CASHBOX могут открыть сверку и подтвердить закрытие текущего месяца; перед подтверждением показано предупреждение о фиксации признанной выручки и переносе остатков. READ_ONLY блокирует закрытие. Кнопка «Просмотр отчета закрытия» открывает неизменяемую ведомость закрытого месяца без действия подтверждения. Проверки: `backend/test/monthly-closing.test.cjs`, `backend/test/expenses.test.cjs`, `frontend/e2e/cash-desk.spec.ts`, включая 1440/390px.

- Audience: администраторы, менеджеры и тренеры конного клуба.
- Primary jobs: расписание занятий, клиенты, лошади, абонементы, оплаты и справочники.
- Target market: Россия.
- Active locales: `ru-RU` / Ant Design `ru_RU`.
- Timezone/calendar policy: `Europe/Moscow`, григорианский календарь.
- Accessibility target: WCAG 2.2 AA.

## Business-context sources

| Domain / scope | Authoritative source | Source type | Reviewed date |
|---|---|---|---|
| Permission model | `frontend/src/pages/catalogs/permissions.ts`, backend guards | implementation/API evidence | 2026-10-08 |
| Catalog CRUD | `frontend/CATALOGS.md` | maintained product note | 2026-10-08 |
| Schedule lifecycle | `frontend/SCHEDULE.md`, backend lessons API | maintained product note/API | 2026-10-08 |
| Legal/privacy | `COMPLIANCE-RU.md` | compliance checklist | 2026-10-08 |
| Billing/payment | backend payment and membership contracts | API/domain implementation | 2026-10-08 |

## Visual contract

- Project `DESIGN.md`: `DESIGN.md`.
- Token ownership model: existing runtime canonical.
- Runtime source: `frontend/src/App.tsx` and `frontend/src/index.css`.
- Mapping/adapters: Ant Design `ConfigProvider` plus semantic CSS custom properties.
- Token drift gate: build, strict premium audit and raw-blue grep.
- Supported themes: light Quiet Luxury and retained warm dark mode.

## Canonical UI Map

| Capability | Canonical owner | Source of truth | Allowed variants | Verification |
|---|---|---|---|---|
| Select/Listbox | Ant Design Select | Ant Design + this contract | authored | keyboard + popup |
| Date | `BookingDateTimePicker` (Ant Design) for training booking; existing Ant/native inputs elsewhere | owner request, 2026-10-22; schedule/forms | authored booking / typed / native elsewhere | `triad-booking.spec.ts`, `dashboard.spec.ts`, `s3-01.spec.ts` |
| Form | Ant Design Form + Refine adapters | shared catalog form | create / edit | validation E2E |
| Scrollbar | `frontend/src/index.css` | DESIGN.md | stable-gutter exception | computed style |
| Toast | Ant Design App notification/message | app provider | success / warning / info / error | live region/browser |
| CRUD | Refine resources and shared catalog wrappers | route/resource definitions | return-to-list | full-flow E2E |

Publication fields for horses, trainers and services reuse `frontend/src/pages/catalogs/PublicationFields.tsx` inside the existing Ant Design/Refine catalog form. HTTP(S) photo URLs and uploaded `/uploads/<uuid>.<extension>` paths receive inline validation; clearing the field saves `null`. The shared `ImageUploadField` uses native file selection, Ant Design Button/Image and persistent inline errors. Upload is immediate; save waits for completion. Failure/cancellation preserves the previous URL; retry can select the same file. Unmount aborts the request. Publication, description, role and order follow the same save/error/navigation behavior as other catalog fields. Source: `docs/public-landing-content.md`, `docs/image-uploads.md`; verification: `frontend/e2e/public-content.spec.ts`.

## Component behavior

| Component | Default | Hover | Focus | Active | Disabled | Busy | Error |
|---|---|---|---|---|---|---|---|
| Button | semantic emphasis | saddle/border emphasis | visible ring | 1px press | muted, inert | stable spinner | intent preserved |
| Input | warm border | stronger border | saddle ring | n/a | muted | stable suffix | inline Ant error |
| Search | clear + 300 ms debounce | LiveSearch | autocomplete, up to 8 | Enter / select immediately | editable | table loader | page alert |
| Textarea | resize none | shared input | shared input | n/a | muted | form pending | inline Ant error |
| Table/list | hairline rows | warm row | native controls | n/a | n/a | stable loader | persistent alert |

## Dataset navigation

- Admin tables: existing server pagination through Refine.
- URL state: Refine `syncWithLocation` remains authoritative.
- Page size: 10 default, 10/20/50 options where supported.
- States: library loading, explicit empty/no-results and persistent error alert.
- Responsive strategy: semantic table on desktop; existing labeled cards on mobile.

## Flow ledger

Закрытие месяца в кассе: ADMIN с правом записи открывает Ant Design Modal и получает свежий preview; подтверждение недоступно до успешной загрузки. Collapse и ResponsiveTable показывают ведомость занятий, комментарий сохраняется при ошибке; ошибка сверки допускает повтор, конфликт обновляет снимок. Успех закрывает окно и обновляет статус, следующий месяц показывает входящие кассу и авансы, включая нули. Отмена фокусируется первой, во время записи закрытие блокируется. Источник: `docs/membership-accrual.md`; проверки: `monthly-closing.test.cjs`, `cash-desk.spec.ts`.

Главная панель (`/`): Quick Actions проверяют `canWrite` соответствующего модуля; KPI проверяют `canRead`, сервер фильтрует данные и запросы независимо от клиента. Общий `EntryOverlay` владеет правой шторкой, фокусом и Escape; `StableEntryModal` поддерживает вариант `drawer` с общей защитой черновика, блокировкой повторного сохранения и inline-ошибками. Существующие формы кассы и расхода сохраняют ключ операции для безопасного повтора. Успех закрывает шторку, показывает общий toast и обновляет сводку без навигации. Select/DatePicker остаются Ant Design, дата и время трактуются как московские независимо от часового пояса браузера. Контракт API: `docs/dashboard.md`; проверки: `backend/test/dashboard.test.cjs`, `frontend/e2e/dashboard.spec.ts`.

Модули и права (`/settings`): администратор управляет глобальными флагами и матрицей четырех ролей. Ant Design Switch/Segmented/Modal владеют вводом и подтверждением. Сохранение блокирует повторы, ошибка сохраняет выбор, права ADMIN закреплены. ModuleGuard и общий контекст скрывают недоступные разделы и закрывают прямые ссылки; READ_ONLY сохраняет просмотр и запрещает изменение на сервере. Контракт и тесты: `docs/module-access.md`, `backend/test/module-access.test.cjs`, `frontend/e2e/module-access.spec.ts`, `frontend/e2e/modules.live.spec.ts`.

Персонал (`/staff`): график использует ограниченную месяцем календарную сетку и общий ResponsiveTable на телефоне; расчет и ставки — тот же ResponsiveTable. Ant Design DatePicker/TimePicker/Select владеют вводом, StableEntryModal — сохранением, защитой закрытия и ошибками. Вкладка, месяц, период и страница сохраняются в URL. ADMIN/MANAGER управляют, TRAINER видит только свои данные и не получает вкладку ставок. Выплата подтверждается отдельным диалогом с ФИО, периодом, суммой и способом списания; повтор сохраняет calculationId. Расчет использует expectedUpdatedAt для обнаружения конфликтов. Источник и правила: `docs/staff-payroll.md`, StaffService и guards; проверки: `backend/test/staff.test.cjs`, `backend/test/staff.postgres.test.cjs`, `frontend/e2e/staff.live.spec.ts`.

Ветеринария: `vet-records.tsx` использует общий `StableEntryModal`, `StableListState`, Ant Design Form/Select/DatePicker/Modal и `ResponsiveTable`. Ошибка записи сохраняет поля, повторное сохранение блокируется до завершения запроса, несохранённое закрытие подтверждается. После мутации обновляются журнал, сводка, карточки лошадей и предупреждения расписания. ADMIN/MANAGER управляют записями, ADMIN удаляет с подтверждением, TRAINER читает. Отдельная модальная веткарта загружает всю историю и печатается на А4 независимо от темы и пагинации; JSON скачивается локально. Старый календарь назначений сохраняется отдельной вкладкой. Контракт: `docs/veterinary.md`; проверки: `frontend/e2e/vet-records.spec.ts`, `backend/test/vet-records.test.cjs`.

Карта денников: Ant Design Modal и общий `StableEntryModal`; сохранение закрывает карточку, обновляет карту и показывает общий toast. Ошибка сохраняет форму и выбор лошади. Несохранённые статус/заметки защищены подтверждением закрытия, заселение до их сохранения отключено. TRAINER получает просмотр и печать; ADMIN/MANAGER — управление, с учётом `boardingAccess`. Источник бизнес-правил: `docs/stall-map.md`, backend StallsService/guards; проверка: `frontend/e2e/stall-map.spec.ts`, `backend/test/stall-map.test.cjs`.

| Operation | Trigger | Pending | Success destination | Success feedback | Failure recovery | Focus outcome | Source ref |
|---|---|---|---|---|---|---|---|
| Create | Создать | stable busy button | owning list | shared toast | form preserved | list context | shared catalog form |
| Edit | Сохранить | stable busy button | owning list | shared toast | form preserved | list context | shared catalog form |
| Delete | Удалить | dialog action busy | owning list | shared toast | dialog remains/retry | list context | Refine DeleteButton |
| Search | LiveSearch / optional Найти | stable table loading | same route + Refine query | table / entity card | alert + retry input | search/list | LiveSearch + shared catalog list |
| Cancel/back | Отмена / Back | none | origin | none | unsaved behavior unchanged | origin | existing routes |

## Navigation and responsive behavior

- Sidebar/drawer transformation: persistent dark sidebar at desktop; modal left drawer on mobile with focus/escape behavior owned by Ant Design.
- Responsive tables: existing `ResponsiveTable` converts rows to labeled cards below `md`.
- Focus: visible saddle focus treatment; fixed mobile menu reserves top content padding.
- Route title and error behavior remain unchanged in this visual-only migration.

## Overlays and feedback

- Dialog primitive: Ant Design Modal/Popconfirm.
- Toast: Ant Design App provider; semantic tone and existing durations.
- Layer contract: modal > drawer/popover > fixed mobile menu according to Ant Design portals and explicit menu z-index.
- Business behavior, confirmations and unsaved-change policy are unchanged by this redesign.

## Async and resilience

- Existing request cancellation, pessimistic mutations and duplicate-submit guards remain authoritative.
- Visual migration does not change retry, session, conflict or persistence behavior.

### VK profile controls

- Canonical owner: `frontend/src/components/VkProfileLink.tsx`; shared field, badge, profile link and `EntryOverlay` drawer in clients, staff and users.
- ADMIN/MANAGER enter a VK ID or profile URL; the backend resolves aliases and rejects duplicate identities. Empty input unlinks the account. READ_ONLY hides mutations and the API enforces module write access.
- Saving is pessimistic: input and errors remain available on failure; success refreshes the card and closes the drawer. Escape restores focus to the trigger. Pending personal deliveries to the old identity are revoked.
- The embedded webhook and service-token API share direct VK identification. Phone/code verification is retired.
- Business/API contract: `docs/vk-direct-identity.md`, `backend/VK.md`. Runtime evidence: `frontend/e2e/vk-link.spec.ts`.

## Validation

### Lead conversion with immediate training

- Owner: `frontend/src/pages/dashboard/PendingLeads.tsx`; ADMIN-only conversion through `PATCH /leads/:id/accept`.
- «Сразу назначить тренировку» reveals club-local date/time, duration, service, active trainer, available horse and optional location. Ant Design Form/Select/Modal and the existing typed `datetime-local` variant own controls and validation; `schedule/time.ts` converts club wall time to UTC.
- Catalogs load with pagination and cancellation; failures offer retry. Horse availability reuses `useTriadAvailability`; loading, unavailable or failed checks block scheduling. The backend remains authoritative for conflicts, workload, rest, capacity and club hours.
- The primary action changes between «Создать клиента» and «Создать клиента и назначить занятие». Turning scheduling off excludes all lesson fields from the request. The service defaults to the lead's selected service and can be changed.
- Client lookup/creation by phone, lesson participant, pending service charge, VK outbox and lead status `ACCEPTED` commit in one serializable transaction. `ACCEPTED` is the existing converted state; no new status or migration is introduced. This reuses `LessonsService.createLesson` and preserves the existing schedule's grouping and payment rules.
- Busy writes block duplicate requests, closing and editing. Failure preserves input and shows a persistent alert; dirty cancellation asks before discarding. Success closes the modal, removes the lead from the dashboard and invalidates client/lesson/booking lists.
- Evidence: `backend/test/lead-conversion-lesson.test.cjs`, `frontend/src/pages/dashboard/leadConversion.test.ts`, `frontend/e2e/lead-conversion.spec.ts`.

### Quick boarding

- Canonical owner: `frontend/src/pages/boarding-contracts/quick.tsx`, shared by horse and stall detail cards; Ant Design Form/Modal/Select/DatePicker primitives.
- ADMIN/MANAGER can place a horse through date-sensitive availability or explicitly confirm termination. The originating horse/stall is fixed; club placement hides client/rate and submits null/zero, while private placement requires them.
- Feeding notes reuse Ant Design inline Form/Input and existing horse update permissions; failed saves retain the draft, cancel restores saved content, and successful saves refresh the card. Read-only users see the text without edit controls.
- Mutations preserve values on failure, prevent duplicate requests, and invalidate the related cards and lists. Calendar conversion uses the club timezone. Nested modal readiness and close animation preserve focus; mobile body scrolling keeps actions reachable.
- Domain/API contract: `frontend/BOARDING.md`. Browser evidence: `frontend/e2e/quick-boarding.spec.ts`.

- Ant Design Form rules and server mapping remain canonical.
- Existing error timing, value preservation and disabled/busy states are retained.

## Permission and clipboard

- Existing role filtering and dedicated 403 results remain authoritative.
- Visual styles must not imply that hidden/disabled actions are authorized.

## Migration status

- Canonical primitives: Ant Design, Refine, `ResponsiveTable`, shared catalog wrappers.
- Current slice: global theme, navigation, dashboard, clients and schedule status language.
- Rollback: theme/CSS and presentation-only class changes can be reverted without API/data migration.

## Verification

### Triad booking and resource schedule

- Canonical owners: `TriadBookingModal.tsx`, `ResourceSchedule.tsx` and `useTriadAvailability.ts` in `frontend/src/pages/schedule`. Reuse Ant Design Form/Modal/Select and the existing club timezone, palette and typography.
- ADMIN/MANAGER create or edit scheduled standalone bookings; TRAINER reads the schedule. Legacy lesson actions retain their existing flow. Calendar and trainer/horse/arena day groupings show both sources without duplicating legacy booking projections.
- Named date-control variant: the triad form uses an authored Ant Design DatePicker with time selection; existing native date filters remain unchanged. Labels, search, keyboard operation and visible focus are retained. Narrow screens stack the form and scroll the resource board internally.
- Selecting a client displays phone, weight and active lesson/deposit balances. Overweight horses are disabled; changing to an overweight client preserves the horse choice and explains why saving is blocked.
- Availability requests debounce and cancel on interval/client/record changes; stale responses cannot replace current data. Loading or failed availability blocks submission and offers retry. Server rules remain authoritative. HTTP 409 maps codes to inline field errors and Russian notices while preserving all input.
- Writes are pessimistic and guarded against duplicate submission. Busy forms cannot close; abandoning a dirty draft requires explicit confirmation. Success closes the modal and refreshes the selected calendar date, bookings and workload. Scheduled bookings can be edited with their own reservation excluded from validation.
- Horse columns show daily minutes and hatched required-rest intervals; arena columns show peak simultaneous rider count. Event buttons expose full details to keyboard users and open the appropriate detail card.
- Verification: `frontend/e2e/triad-booking.spec.ts`, schedule regression suites, frontend unit/build checks and PostgreSQL booking integration tests. Booking creation does not itself charge a membership or deposit.

### Booking billing and cancellation

- Canonical owner: `BookingLifecycleActions.tsx` inside the standalone booking detail card, using Ant Design Modal/Form/Select/Popconfirm and the existing theme. ADMIN/MANAGER can record outcomes; TRAINER remains read-only. Legacy group lesson actions keep their established API.
- Completion/no-show require confirmation of the debit. Cancellation requires an initiator and trimmed reason, with a prominent late-cancellation warning and an explanation of club compensation. The backend clock decides the final twelve-hour boundary; the warning updates while the form is open.
- Fixed lesson plans debit one lesson; deposits debit the booking price. Without an attached plan, the backend chooses the usable funded plan expiring first. Missing/ineligible/insufficient balances keep the original status and show an actionable inline error.
- Pessimistic requests prevent duplicate submission, closing and editing during a write. Failure retains the card and cancellation draft for retry. Success closes the details and invalidates calendar, workloads, client/membership queries and the client's ledger history. Terminal records have no further lifecycle controls.
- The client ledger reads the canonical journal while supporting legacy response fields. Signed deposit amounts include ₽ and retain decimal precision in storage; standalone training dates and descriptions appear alongside projected historical operations.
- Evidence: backend lifecycle PostgreSQL tests, `frontend/e2e/triad-booking.spec.ts` and `frontend/e2e/clients-memberships.spec.ts`.

- Static: premium strict audit, forbidden-blue grep, lint, typecheck, unit tests, production build.
- Browser: dashboard, clients, schedule; desktop and narrow viewport; light/dark/reduced motion when available.
- Canonical sibling flow: shared catalog list/create/edit.

### UI audit adapter

- `scripts/audit-ui.py` runs the installed premium auditor without rule exclusions. It preserves source positions while recognizing JSX component names and generic arguments. Ant `Form` still owns validation and must declare `noValidate`; `Form.Item` is not an HTML form, and Ant `Select` is not an OS-owned select.
- Native form/select/textarea and `motion.form` remain visible to all upstream rules. Parser regression tests: `scripts/test_audit_ui.py`.

### Horse replacement
- Ant Design Modal/Form/Select and App message are reused for future scheduled bookings and legacy lesson participants.
- ADMIN/MANAGER can change only the horse and optional reason. BookingRulesService validates resources in the same serializable transaction; payments, memberships and ledger entries stay attached to the original booking.
- Conflicts preserve selection and reason and show both persistent text and a toast. Missing rider weight requires completing the client card before replacement.
- «Сменить лошадь» loads server-validated alternatives for the exact booking, including rider weight, daily workload, rest and other participants. Availability is advisory; saving revalidates in the transaction. Loading/errors/empty alternatives block saving, retry preserves recoverable input, and dirty cancellation asks before discarding.
- `HorseIssues.tsx` owns the paginated future-record list shared by the schedule banner and horse cards. The banner includes all dates and ignores calendar filters; horse cards include all upcoming scheduled records for that horse. Legacy lesson times/status are authoritative. TRAINER reads the list; ADMIN/MANAGER can replace horses directly.
- Status and edit forms preview affected future lessons before saving. The horse card supplies quick replacement actions after a status change. Status and assignment events refresh the shared lists and schedule. Group replacements validate the changed rider and total arena capacity, allowing other unavailable horses to be repaired one at a time.
- Evidence: `backend/test/horse-issues.test.cjs`, `backend/test/booking-rules.test.cjs`, `frontend/e2e/horse-replacement.spec.ts`, `frontend/e2e/triad-booking.spec.ts`.

### Role access and lesson ownership

- Canonical policy: `docs/role-access.md`, `backend/src/auth/role-access.ts` and `RoleAccessService`. ADMIN/MANAGER retain replacement in any future scheduled lesson; TRAINER needs the own-lesson permission and a server-verified trainer/account binding. Both replacement and alternative-horse lookup enforce ownership; group lessons use the current lesson trainer.
- UI owner: `frontend/src/access.ts` and `ReplaceHorseAction`; foreign-lesson actions are hidden. Server identity must load before a trainer action is enabled. Backend remains authoritative. Each successful change appends actor, old/new horse, reason and time to transactional history.
- Settings: Ant Design Tabs/Card/Form/Switch/Modal/Select own «Роли и доступ». Only ADMIN edits TRAINER policy and account bindings; admin/manager authority is fixed. Confirmation names role-wide consequences or session revocation. Loading/busy blocks changes; failure preserves drafts with an inline error. The binding card title wraps on mobile.
- Health read/write, boarding access and financial-report read permissions are enforced by server guards and mirrored in navigation/cards. Health/boarding restrictions also sanitize nested responses. Report access grants no financial writes; trainer boarding access grants no contract writes. Only health catalog forms adopt the configurable healthWrite permission.
- Evidence: `backend/test/role-access.test.cjs`, `backend/test/trainer-account-binding.test.cjs`, `frontend/e2e/role-access.spec.ts`; deployment needs the documented migration and trainer bindings.

## Cash desk

- Membership sale owner: `frontend/src/pages/memberships/create.tsx`, shared `EntryOverlay` drawer over `MembershipList`, `ClientSelectWithCreate` and Ant Form/Select/InputNumber/Segmented/DatePicker/App message. Domain/API source: `docs/membership-sales.md`. The service and lesson count recalculate the suggested amount; the final amount permits discounts. CASH/CARD selection, conditional cashbox feedback, persistent errors and safe operation-key retries share the cash desk behavior. Successful sale invalidates client/membership/payment queries and emits `cash-desk-paid`. The client ledger distinguishes the lesson credit from the RUB cash receipt. Evidence: membership-sale backend tests, client display tests and clients-memberships/cash-desk Playwright suites.

- Expense owner: `frontend/src/pages/cash-desk/expenses.tsx`; API and financial semantics: `docs/expenses.md`, `backend/src/payments/finance.controller.ts` and migration `20261018090000_expenses`.
- ADMIN/MANAGER create and read expenses; TRAINER cannot access expense APIs or their summary. Only ADMIN sees cancellation; the confirmation names the expense and explains the balance reversal. Cancellation retains the record and actor in the database.
- Ant Form/InputNumber/Segmented/Select/DatePicker/Modal/App message and ResponsiveTable own the expense flow. Dates use the authored Russian calendar and Moscow conversion. Filters share the cash-book date range and persist method/category/page in URL state.
- Cumulative cash/account balances are distinct from period income/expenses. Category/method filters narrow expense history only. Mutations refresh both balances and history; failures preserve the draft, uncertain retries reuse the operation key, and dirty close requires confirmation.
- Evidence: `backend/test/expenses.test.cjs`, `backend/test/expenses.postgres.test.cjs`, `frontend/e2e/cash-desk.spec.ts`, `frontend/e2e/expenses.live.spec.ts`.

- Owner: `frontend/src/pages/cash-desk`; reusable payment modal via `CashDeskProvider` in the private layout.
- Sources: user cash-desk brief; `backend/src/payments/cash-desk.service.ts`, DTOs and migration `20261009120000_cash_desk`.
- ADMIN/MANAGER receive payments and view the book; backend guards are authoritative. Cashier identity comes from the session.
- Existing Ant Select, Form, Modal, DatePicker and App message own accessibility, focus and feedback. Native popup ownership is not used in the cash desk.
- Modal client search is transient and intentionally absent from the URL (personal data); server search is bounded and stale responses are ignored.
- Book filters and pagination live in URL parameters. Dates are Moscow calendar dates; API end is exclusive.
- A request UUID survives uncertain HTTP outcomes; retry preserves the original payload. Posted cash receipts cannot be edited/deleted through legacy payment CRUD.
- Fixed lesson issuance already credits lessons; receiving payment settles a pending charge without crediting lessons again. Deposit payments increment monetary units. No automatic unfreeze or extension of validity.
- Starting cash is shown separately and excluded from revenue. Payments may be accepted without an open shift; an active cashier shift attaches automatically.
- Success closes the modal, announces change and invalidates balances; schedule and cash book reload on the shared event.
- Browser verification: `frontend/e2e/cash-desk.spec.ts` (desktop/mobile, insufficient tender, SBP, uncertain retry, role denial).
- Quick client selection/creation owner: `frontend/src/components/ClientSelectWithCreate.tsx`, composed with `clients/QuickCreateClientModal.tsx` and Ant Select/Form/Modal. Every client-assignment form offers «+ Постоянный клиент» and «⚡ Разовый гость» to authorized writers, including after no results. Name/phone search seeds the corresponding field; a guest needs only a name. Server policy and deployment: `docs/quick-clients.md`.
- Creation opens above the mounted parent form. Cancel and API failures preserve its draft. Success inserts/selects the returned client, invalidates client queries and restores focus to the selector. Generic services and payment values are retained; a previous client's booking/membership must be reselected. The search is transient, bounded, debounced, IME-safe and cancels stale requests; selected labels survive result refreshes without appearing in unrelated search results. One-time badges reuse `crm-tag--warning`; conversion updates type without changing related records. Browser evidence: `frontend/e2e/dashboard.spec.ts`, `frontend/e2e/cash-desk.spec.ts`.


Учет разовых занятий: стоимость/предоплата переиспользуют `LessonPriceFields`; завершение из расписания и обеих лент дашборда — `CompleteLessonModal`. До подтверждения показываются стоимость, предоплата и остаток; исходный выбор — «Оставить неоплаченным (долг)». После успеха обновляются расписание/дашборд и касса; при ошибке сохраняются выбор и сообщение. При READ_ONLY кассы прием денег недоступен, завершение без оплаты разрешено при FULL расписания. Источник правил: `docs/lesson-payments.md`, DTO и транзакции LessonsService. Проверка: `frontend/e2e/lesson-payments.spec.ts`, `frontend/e2e/dashboard.spec.ts`.
# Групповые экскурсии

Отложенная оплата и отсутствие лошади: источник — `docs/lesson-deferred-payments.md`. `LessonDrawer` разрешает «Назначить позже / Не выбрана». Карточка занятия показывает `LessonDeferredPayment`, переиспользующий `CashDeskPaymentModal` с предвыбранным занятием и `MembershipCreate` во вложенной шторке. Ошибка привязки после продажи сохраняет новый абонемент для повтора без повторной продажи. Доступность действий определяется FULL SCHEDULE/CASHBOX. Проверки: `lesson-payments.spec.ts`, backend `lesson-deferred-payment.test.cjs`, `lesson-membership.postgres.test.cjs`. Существующие шрифты, цвета и компоненты Ant Design сохраняются.

В календаре и сетке ресурсов события показывают только московское время начала/окончания и тренера. При отсутствии имени — «Без тренера», для экскурсии без тренера — «Экскурсия (N чел.)». Общий владелец разметки — `schedule/ScheduleEventContent.tsx`; саммари и доступное имя — `scheduleEventPresentation.ts`. Клиент, услуга, лошадь, нагрузка, статусы и финансовые действия доступны в существующей карточке по клику; подсказка содержит краткую сводку. Соседние и одновременные события не перекрывают друг друга; длинные имена обрезаются внутри плашки. Проверки: `frontend/e2e/lesson-payments.spec.ts`, `triad-booking.spec.ts`, `horse-workload.spec.ts`.

Источник: `docs/group-excursions.md`. Общий владелец расчета формы — `LessonPriceFields`; определение услуги с оплатой за человека — `schedule/groupPricing.ts`. Расписание и быстрые действия используют одинаковые поля количества гостей, снимка ставки, итоговой стоимости и предоплаты. Для экскурсии клиент означает организатора группы; лошадь необязательна. Создание и перенос занятия используют `EntryOverlay` в варианте drawer. Сводка расчета и бейдж гостей принадлежат `LessonGroupSummary` / `LessonGroupBadge`. Проверки: `frontend/e2e/lesson-payments.spec.ts`, `backend/test/lesson-payments.test.cjs`.

Отмена/удаление оплаченных услуг: общий владелец — `frontend/src/components/ServiceCancellationAction.tsx`; `schedule/DeleteLessonAction.tsx`, ArchiveAction абонемента, договоры и быстрое освобождение денника используют его. Источник доменных правил — `docs/service-cancellation-refunds.md`, заменяющий прежнее физическое удаление занятия. Ant Design Modal получает сумму с сервера, по умолчанию включает возврат и предзаполняет наличный/банковский счёт; смешанная оплата требует выбора. Пользователь может удержать средства и указать причину. Фокус изначально на «Отмена»; отправка и закрытие блокируются во время мутации, ошибка сохраняет ввод. Успех обновляет Refine-ресурсы кассы/дашборда и прямые HTTP-данные через cash-desk-paid/lesson-deleted. История и связи сохраняются, повтор не возмещает средства снова. Кнопка доступна ADMIN/MANAGER с FULL соответствующего модуля; возврат дополнительно требует FULL CASHBOX. Проверки: backend/test/service-refund.test.cjs, lesson-deletion.test.cjs; frontend/e2e/lesson-payments.spec.ts, client-archive.spec.ts, quick-boarding.spec.ts.

## Уведомления о новых заявках

`LeadNotifications` в авторизованной шапке подключается к `/api/leads/events` только для ADMIN, согласно существующей политике `LeadManagementController` и `PendingLeads`. Событие приводит к общему Ant Design toast с действием «Открыть заявку», тихому звуку и системному уведомлению при разрешении браузера. Действие переводит на `/#pending-leads` и обновляет список. Разрешение запрашивается по кнопке; отказ объясняется в Popover. Переключатель звука хранится в localStorage и синхронизируется между вкладками. При блокировке autoplay доступно действие «Разрешить звук». Источник: задача владельца от 2026-10-21; реализация и ограничения: `docs/lead-notifications.md`; проверки: `frontend/e2e/lead-notifications.spec.ts`, `backend/test/lead-events.test.cjs`.


## Постоянная сессия и уведомления (2026-10-21)

По решению владельца уведомление о новой заявке не исчезает по таймеру: общий Ant Design notification использует duration: 0, закрывается крестиком или действием «Открыть заявку». Системное уведомление использует requireInteraction: true; клик фокусирует вкладку и открывает /#pending-leads. Визуальные токены не меняются.

Канонический владелец обновления сессии — frontend/src/httpClient.ts и POST /api/auth/refresh. При 401 выполняется один тихий refresh и повтор исходного запроса; одновременные запросы разделяют refresh. Сбой сохраняет текущий экран и сессию, показывает ошибку, допускает повтор после восстановления связи. Только явный выход очищает сохранённую сессию и переводит на /login. Отсутствие сохранённого входа по-прежнему ведёт на /login, серверный отзыв прав не обходится. Контракт и ограничения: backend/src/auth/README.md; проверки: providers.test.ts, s3-01.spec.ts, auth.test.cjs, security-hardening.test.cjs.


## Cash management (2026-10-21)

Source: `docs/cash-management.md`; API owner: `CashController` / `CashManagementService`. ADMIN with FULL CASHBOX sees owner actions. `CashManagement` reuses Ant Design Modal for exact typed reset confirmation, EntryOverlay drawer for withdrawal, Form validation, inline Alert errors and shared App toast. Reset focuses the safe action, archives the journal, closes shifts and refreshes balances without navigation/reload; cash-desk-paid owns direct HTTP refresh and Refine payments is invalidated. Uncertain withdrawal retries retain payload and requestId; explicit 4xx allows correction. Browser coverage: `frontend/e2e/cash-desk.spec.ts` at 1440/390px.

## Entity card editing and application scroll ownership (2026-10-21)

Source: owner request; API/rollout: `docs/entity-editing.md`. `AppLayout` owns
viewport height; `main.crm-main` owns page scrolling; Sidebar menu scrolls
independently. The mobile navigation drawer remains the narrow-screen owner.
`CatalogEditAction` / `CatalogDrawerForm` reuse catalog fields, Ant Design
Select/DatePicker (ru_RU), `EntryOverlay` and `StableEntryModal` for card edits.
Success stays in the owning card and refreshes list/detail queries; errors retain
inputs. Existing route-based edits keep their list return behavior. Staff profile
editing uses the same drawer, existing permissions and direct list refresh.
Canonical toast owner: Ant Design App message. Runtime verification:
`frontend/e2e/entity-edit.spec.ts`, `backend/test/entity-edit.test.cjs`.

## Подтверждение даты и времени записи (2026-10-22)

По задаче владельца общий `frontend/src/components/BookingDateTimePicker.tsx` задаёт русскую локаль, `needConfirm`, «Сейчас» и «ОК» для начала/окончания бронирования, быстрой записи из календаря и шторки дашборда. «ОК» применяет выбранную дату и время и закрывает календарь; Escape закрывает календарь, сохраняя открытую форму. Стандартное действие Ant Design «Сейчас» сразу применяет московское время и закрывает календарь. На узком экране footer остаётся закреплён при прокрутке. API и формат хранения не меняются. Проверки: frontend/e2e/triad-booking.spec.ts, dashboard.spec.ts, s3-01.spec.ts.

## Закрытие финансового месяца (2026-10-28)

Источник: задача владельца и [доменный контракт](docs/membership-accrual.md). Владелец интерфейса — cash-desk/MonthlyClosingPanel, календаря — Ant Design DatePicker с русской локалью, подтверждения — Ant Modal, уведомлений — App message. Закрытие доступно только ADMIN с FULL CASHBOX, после окончания месяца по Москве. Подтверждение показывает денежный перенос и число абонементов, начальный фокус — отмена. Во время запроса кнопки и закрытие диалога заблокированы; ошибка остается в диалоге для повторной попытки. Проверки: cash-desk.spec.ts, monthly-closing.test.cjs, membership-accrual.postgres.test.cjs.
## Полный сброс финансовых и операционных данных

Источник — задача владельца от 28.10.2026, `docs/operational-reset.md`. Владелец — `settings/OperationalReset`, общие Ant Design Modal/Input/Alert и App message. Только ADMIN; точное текстовое подтверждение, первоначальный фокус на отмене, блокировка повторов и закрытия во время запроса. Ошибка сохраняет ввод и ключ идемпотентности; успех инвалидирует весь кэш и переводит на дашборд. Проверки: `operational-reset.spec.ts`, backend `operational-reset.test.cjs` и `operational-reset.postgres.test.cjs`. Визуальные токены сохраняются.

## Привязка Telegram

Источник — задача владельца от 09.11.2026, `docs/telegram-profile-linking.md`; владелец — общий `TelegramProfileLink`. Клиент, пользователь и сотрудник используют одинаковые статусы, выдачу кода с TTL, открытие бота и подтверждение отвязки. READ_ONLY скрывает мутации. Ошибка выдачи/отвязки остаётся в текущем диалоге с возможностью повтора. Подтверждение в боте обновляет карточку; Escape и закрытие возвращают фокус к кнопке вызова. Новые визуальные токены не вводятся. Проверки: `frontend/e2e/telegram-link.spec.ts`, `backend/test/telegram-link.test.cjs`.

Membership sorting (`/memberships`) uses `TableSortButton`, an asc/desc/reset cycle, `aria-sort`, and Enter/Space. It compares displayed names with Russian collation, raw amounts, remaining lessons, dates and activity. Sorting is transient in `SortConfig` and applies to the current server page, as stated above the table; Refine owns search and pagination. `ConfigurableColumn.label` preserves plain labels in column settings and mobile cards when titles contain buttons. Verification: `sorting.test.ts`, `membership-sorting.spec.ts`.

## Расписание тренера в Telegram (2026-11-11)

Источник — задача владельца и `docs/trainer-tma.md`. `/tma/trainer` принадлежит `TrainerScheduleView`, входу и теме — `useTelegramWebApp`; CRM-оболочка не монтируется. Недельная лента хранит выбранную дату только в памяти Mini App, даты и время считаются по Europe/Moscow. Владельцы выбора и действий — Ant Design Select (authored, без виртуализации), Drawer (bottom-sheet вариант для телефона), Input.TextArea и App message/Alert; scrollbar наследуется из глобального index.css. Для даты используются кнопки дней недели, нативный date popup не вводится. Ошибка чтения даёт повтор, ошибка мутации сохраняет выбор/причину; повторная отправка блокируется. Escape/закрытие возвращают фокус к кнопке вызова, после исчезновения карточки — к заголовку дня. READ_ONLY скрывает мутации, HIDDEN отклоняется сервером. Сессия хранится только в памяти, истечение показывает экран повторного входа. Отмена/неявка требуют причины; статус группы меняется целиком, лошадь меняется по конкретному участнику. Финансовое решение при оплаченной отмене остаётся в CRM. Проверки: `backend/test/trainer-tma.test.cjs`, `frontend/src/tma/dates.test.ts`, `frontend/e2e/trainer-tma.spec.ts`.

TMA gateway: `/tma` определяет роль через подписанный bootstrap до загрузки данных расписания; `/tma/trainer` использует ту же проверку. ADMIN видит общее расписание и может переключиться на своё при активной Trainer-привязке. CLIENT на корневом входе переходит на `/tma/client` с параметрами запуска Telegram; прямой клиентский маршрут принудительно открывает запись. Ошибка авторизации не понижает роль до CLIENT. Сессия только в памяти, CRM storage не меняется. Владелец входа: `useTelegramWebApp`; состояния и переключатель: `TrainerScheduleView`; ссылки на бизнес-контракт и тесты: `docs/tma-gateway.md`.

## Денники, кассы и быстрая запись (15.11.2026)

Источник — задание владельца; доменный контракт: docs/crm-update-2026-11-15.md. Владелец формы лошади — HorseForm/HorseSexSelect; очистка пола не блокирует повторный выбор. У StallForm обязательность названия/номера зависит от типа помещения, сервер проверяет итоговое состояние PATCH. Кассовый виджет принадлежит CashboxHeaderWidget/httpClient: чтение каждые 30 секунд и cash-desk-paid, отмена устаревших запросов, ошибка с повтором. Ссылки и табы PaymentList хранят cashboxType в URL и сбрасывают страницу при смене кассы. QuickBookingModal использует общий LessonDrawer, BookingDateTimePicker, Ant Design Select/Checkbox/Descriptions и StableEntryModal; ресурсные ошибки сохраняют ввод. Предупреждения тренера учитывают разрешённую вместимость, лошади — здоровье, занятость и минуты нагрузки. Черновая ведомость персонала показывает номинал, Booking.costAmount и 30% тренера, оплаченная сохраняет историческую сумму. Проверки: backend/test/crm-update.test.cjs, staff.test.cjs; frontend/e2e/crm-update.spec.ts, dashboard.spec.ts.
# Переход от лошади к владельцу

В карточке частной лошади имя привязанного владельца с валидным UUID ведёт на `/clients?clientId=<UUID>` и открывает существующую карточку клиента. Ссылка использует оформление `ProfileFields`, как ссылка на текущий денник. Клубная лошадь, отсутствие владельца или некорректный UUID не создают ссылку. В таблице `/horses` колонки владельца нет.

Выбор клиента в списке и поиске сохраняет `clientId` в URL; обновление страницы открывает ту же карточку. Закрытие карточки удаляет только `clientId`, сохраняя остальные параметры списка. Некорректный UUID в URL не открывает карточку и не вызывает запрос её данных. Проверки: `frontend/e2e/operations-audit.spec.ts`.

# Рабочие места администратора и тренера

Карточка Trainer — источник идентичности расписания и ведомостей аванса/зарплаты; вход User опционален. Контракт и выкладка: `docs/trainer-identity-payroll.md`. `trainers/TrainerAccount` показывает статус доступа и использует общий `StableEntryModal`/`EntryOverlay` (drawer), Ant Form/Input/Select и App message для выдачи/привязки логина администратором. Ошибка сохраняет ввод, повторная отправка блокируется, успех обновляет карточку и списки без перехода. Неактивная привязанная учётка включается с сохранением ID. READ_ONLY не показывает мутации; TRAINER не получает административные действия. ФИО новой тренерской ведомости берётся из Trainer, исторической непривязанной — из StaffProfile. Проверки: `trainer-identity.spec.ts`, `trainer-statements.spec.ts`, backend `trainer-identity.test.cjs` и изолированные PostgreSQL-наборы.

`/dashboard` использует общий AppLayout, PermissionsProvider, Ant Design feedback и QuickBookingModal → LessonDrawer. Период, тренер и площадка сохраняются в URL. `/trainer` использует отдельную компактную оболочку; TRAINER перенаправляется сюда со всех desktop-маршрутов. Его дата и фильтр «Только мои» являются временным состоянием смены и сбрасываются при новом входе; в Telegram параметры подписанного запуска не изменяются.

Календарь этих экранов — бизнес-вариант Ant Design DatePicker с русской локалью, клавиатурным управлением и ограничением ширины popup. Таблица расписания владеет горизонтальной и вертикальной прокруткой; document scroll не блокируется. Время всегда Europe/Moscow. Создание записи — существующая правая шторка LessonDrawer. Отметка занятия — блокирующий повторную отправку запрос без optimistic commit; ошибка остаётся рядом с карточкой, заметка сохраняется до успешной отправки. READ_ONLY скрывает быстрые отметки, сервер повторно проверяет доступ и принадлежность занятия.


## Клиентский кабинет Telegram (21.11.2026)

Источник — задача владельца и docs/miniapp-rider.md, заменяющие прежнюю привязку существующего Client по непроверенному ручному телефону. Входом владеют useTelegramWebApp (персонал/шлюз) и App + waitForTelegram (клиентский отдельный bundle), клиентским API — api.ts с токеном только в памяти. Загрузка предшествует определению роли; привязанный клиент сразу видит кабинет, сотрудник возвращается к своему режиму. Проверенный контакт Bot API связывает телефон; интерфейс показывает инструкцию перейти в чат и действие «Проверить привязку».

Канонические владельцы клиента: ClientDashboardView — профиль и действия записи, MembershipCard — остаток в шт., ClientBookingCatalog — выбор услуги, App — пошаговая запись с нативными label/input/select и Telegram MainButton/BackButton. Платформенный date/select сохраняет собственный popup; для лёгкого клиентского bundle нативные контролы — согласованный вариант, CRM продолжает использовать authored Ant Design. Inline-ошибки/role=status принадлежат текущей форме; успешная мутация перечитывает серверные данные, сетевой сбой сохраняет выбор. Отмена раскрывает inline-подтверждение с начальным фокусом на «Оставить запись». Повторы блокируются ref до первого await. Scrollbar и тёмные токены — tma/src/styles.css; адаптер персонала — useTelegramWebApp. Сессия и права CRM не меняются. Проверки: tma/e2e/rider.spec.ts, booking.spec.ts и frontend/e2e/trainer-tma.spec.ts.

## Архив лошадей (2026-11-22)

Источник жизненного цикла и API: [docs/horse-archive.md](docs/horse-archive.md). Владельцы UI: `CatalogList`, `DeleteButton`, `DetailsModal`, `ProfileHeader`, Ant Design Checkbox/Alert/Tag. Удаление подтверждает сохранение существующей истории; фильтр «Показать архивных» добавляет архив к списку. Архивная карточка доступна для чтения по UUID и показывает историю без действий назначения и редактирования статуса. Визуальные токены и поведение остальных каталогов сохраняются.

## Касса постоя и исправление оплат (2026-11-24)

Источник: docs/boarding-cash-corrections.md. BoardingCash владеет остатками и формами прихода/расхода в оплатах и договорах; CashJournal — общей лентой и её фильтрами. PaymentEditDrawer повторно используется в списке оплат и журнале. Формы используют StableEntryModal/EntryOverlay (drawer), Ant Form/Select/DatePicker с ru_RU, московское время и общие App message/Alert. Ошибка сохраняет ввод, повторы блокируются, успех обновляет данные через cash-desk-paid и Refine без перехода. READ_ONLY скрывает мутации. Закрытые смены и периоды блокируют исправление для всех ролей. MembershipList применяет серверные фильтры перед пагинацией; сброс возвращает первую страницу. Визуальные токены не меняются. Проверки: frontend/e2e/boarding-cash-corrections.spec.ts, backend/test/boarding-cash-corrections.test.cjs и изолированный PostgreSQL-сценарий.


Доступность лошади по направлениям: канонический контрол — `frontend/src/components/ToggleSettingRow.tsx` (Ant Design Switch, связанный label, описание, focus, disabled и условное раскрытие дочерних полей). Форма использует общий CatalogForm/Drawer; READ_ONLY не получает доступ к редактированию. Отключение направления даёт мягкое предупреждение в селекте и под выбранной лошадью; не отменяет блокировки здоровья, нагрузки и пересечений. Источник правил и API: `docs/horse-service-availability.md`.

## Android и standalone PWA (2026-11-26)

Источник — задача владельца; инструкция: `docs/android-build.md`. Владелец системной кнопки Back — `mobile/NativeApp` и `mobile/backButton`: Escape существующему Ant Design оверлею, затем история BrowserRouter; корень не закрывает приложение. Проверки незавершённого ввода остаются у формы. Shell и общие Drawer/Modal владеют safe-area; кабинет тренера сохраняет существующие inset-отступы. Единый API root — `apiUrl.ts`; media разрешаются от backend origin. Backend CORS и проверка origin мутаций используют общий allowlist; cookie обычного веба сохраняют Strict. Проверки: `mobile-shell.spec.ts`, `apiUrl.test.ts`, `mobile-origins.test.cjs`.

## Единый VK Mini App (27.11.2026)

Источник — задача владельца и docs/vk-mini-app.md. VkMiniApp владеет входом /vk-app/:
один подписанный bootstrap, затем клиентский App или TrainerScheduleView по state/props,
без смены документа и повторной авторизации. Сессия только в памяти; CRM storage не меняется.
Вне VK сразу показывается инструкция открытия. MiniAppBoundary защищает оба кабинета;
ошибка рендера/загрузки модуля даёт «Повторить» с перезагрузкой того же URL. Сетевые ошибки
и 401 требуют явного повтора входа, без бесконечных автоматических запросов.
Клиент сохраняет канонические компоненты tma и нативные контролы; персонал — Ant Design,
TrainerScheduleView, trainer.css, syncTrainerTheme и существующие --crm-* токены.
Проверки: tma/e2e/vk.spec.ts, tma/test/deadline.test.cjs, tma/test/vk-deployment.test.cjs,
backend/test/vk-archive-rebinding.test.cjs. Архивирование освобождает VK ID; восстановление
из архива требует новой привязки, старый VK автоматически не возвращается.

## Schedule V2 presentation
- Trainer grouping and ordinary day stay distinct; grouping by horse/arena remains accessible through the existing grouping filter. Desktop initial calendar is week; mobile initial calendar is day. Date navigation uses the club time zone.
- Next trainer windows are conservative hints: one completely unoccupied 60-minute interval per active trainer, rounded to the next 15 minutes within working hours. Data are queried independently of visible filters; no availability is claimed when the query fails or loads. Horse/arena and final booking are still verified by the existing guarded flow.
- Neutral event cards expose full event metadata and payment amounts through the accessible summary and detail even when space requires condensed text. The 15-minute slots, drag/drop validation, read-only permissions, payment, settlement, cancellation, reschedule and horse replacement remain subject to the existing guards.
- The lesson drawer uses existing business handlers. Its footer contains complete, reschedule and cancel actions; no-show and removal remain available in additional actions subject to original restrictions.

## Schedule V3 presentation acceptance
- Density changes only the rendered geometry. The original start/end time, day bounds and 15-minute drag/drop offset calculation are retained. The trainer scale applies to both cards and slot interaction. Resource grouping by horses/arenas is unchanged.
- Weekly overlaps are display-only: each original entry is still reachable by keyboard and pointer in a labelled popup, with an explicit close action. No duplicate operations, no merged lesson/payment entity. A group may include inactive/cancelled entries, which remain individually labelled. Short cards reserve the name and payment/time; complete details remain accessible.
- Regression: check week group count and all constituent entries, adjacent intervals, 30-minute slots, density and trainer minimum width, native drawer controls, and mobile agenda. Existing guards and API/persistence semantics must not change.


### Client profile V2

Keep the existing client deep link, edit and identity drawers, lazy balance ledger, archive confirmation, membership refund and shared access controls. Completed memberships remain hidden by default and accessible via disclosure inside the membership tab. The overview and detail tabs use only existing client detail data; deposit balances are displayed in rubles, fixed-lesson balances in lesson units. Boarding remains directly reachable from the overview and its own tab. Tab keyboard navigation supports arrow keys, Home and End. Respect existing permission gates; no backend, settlement, migration or write-path changes.


### Horse catalog and profile V2

Do not change booking restrictions, status editing, veterinary mutations and permissions, financial calculations, or boarding and feeding handlers. Load uses only the existing read endpoint for users permitted to view schedule; no speculative per-horse requests. The current horse status and server workload warnings remain authoritative; minutes remaining do not guarantee availability. Preserve genuine missing/error/loading states, the owner's link, stall link, quick boarding, archived history, future replacements, veterinary journal and printing. Actual preview uses the existing horse-issues API and enriches with matching details when available. Vet preview is read-only and requires existing veterinary access. Completed history and the horse's feeding editor remain reachable through their dedicated tabs; open feeding drafts survive tab switching.

### Dashboard V2

Use the existing permission-filtered `GET /dashboard/summary` for current daily metrics, actual payment status and horse workload, independently of `GET /workspace/admin-summary` for the existing calendar filters, confirmation list, lead handling, monthly figures and journal. Daily data refreshes while visible every 15 seconds and after relevant existing events; a failed refresh must label retained data as stale or show an unavailable state, not substitute zeros. The original lead workflow and quick-action forms remain unchanged. Marking attendance opens the existing CompleteLessonModal; no-show calls the existing lesson status endpoint, with single-flight guard and financial-period restrictions. Mutations are hidden without write access or when daily data cannot be trusted. The full week and all loaded today records remain reachable, and load previews only sort existing server values. Keep all URLs, roles, permissions, payment methods, settlement calculations and backend schema unchanged. Test compact desktop/mobile, failed summary/retry, exact status endpoint, no overflow, booking, leads, and permissions.


## Сезонная тема (31.12.2026)
Независимая от светлого/тёмного режима, хранится в localStorage `horsecrm.new_year_theme` текущего браузера, без сетевых мутаций. Настройки → Темы использует канонический ToggleSettingRow, переключение сразу, синхронизация вкладок через storage; при запрете записи состояние действует до перезагрузки и показывается предупреждение. При выключении декоративные элементы удаляются, исходные токены полностью возвращаются. Нет изменения доступа к настройкам, тренер/TMA и вход не затронуты. Декор не интерактивен, огни не мерцают при уменьшенном движении, никакого снега поверх данных. Проверки: dashboard.spec.ts (new year theme), соседние проверки расписания, кассы и настроек.
