---
version: alpha
name: "Horse Club OS"
description: "Операционная CRM конного клуба в эстетике спокойной роскоши, вдохновлённой кожаной амуницией и светлыми клубными интерьерами."
colors:
  background: "#F7F4F0"
  surface: "#FFFFFF"
  primary: "#241E1C"
  text: "#3A2F2B"
  accent: "#724C39"
  beige: "#E4DAD0"
  success: "#3E5F48"
  warning: "#8C6527"
  danger: "#8C3838"
typography:
  sans:
    fontFamily: "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
  display:
    fontFamily: "Manrope, Inter, ui-sans-serif, system-ui, sans-serif"
  mono:
    fontFamily: "'SFMono-Regular', Consolas, 'Liberation Mono', monospace"
rounded:
  DEFAULT: "0.75rem"
  card: "1.5rem"
  card-compact: "1rem"
  pill: "999px"
spacing:
  control-height: "2.5rem"
  page-gutter: "1rem"
  section-gap: "0.75rem"
components:
  button:
    radius: "0.75rem"
  card:
    radius: "1.5rem"
  drawer:
    background: "#241E1C"
  status-badge:
    radius: "999px"
---

# Horse Club OS Design System

Навигация сайдбара (01.12.2026): глобальный класс `.no-scrollbar` в `frontend/src/index.css` скрывает полосу только у прокручиваемого меню `Sidebar`, сохраняя `overflow-y: auto` и прокрутку колесом, тачпадом и клавиатурой. Остальные поверхности используют общий стиль полос прокрутки.

Ревизия UI (24.11.2026): runtime `index.css` выделяет прежние семантические цвета в `--crm-success`, `--crm-warning`, `--crm-danger`, `--crm-on-solid`; палитра не меняется. Текстовые роли `--crm-text-secondary` и `--crm-text-accent` используют существующие светлые/тёмные значения, отдельно от сплошных заливок календаря. Расписание и журнал переиспользуют `crm-tag`; на мобильном RangePicker показывает панели вертикально с ограниченной высотой. Классификация статического аудита и проверки: `docs/ui-audit-cleanup.md`.

Абонементы (24.11.2026): рабочий список и сброс фильтров выбирают «Активные»; Ant Design Select явно предлагает «Все статусы». Карточка клиента использует компактную Ant Design Button «Показать завершённые (N)» с aria-expanded, сохраняя историю и текущие токены. Контракт: `docs/membership-visibility.md`.

Перенос и отмена занятий (23.11.2026) используют общий `LessonActionsDrawer` в вебе и кабинете персонала Telegram: существующая `entryDrawerTheme`, Ant Design Drawer/DatePicker ru_RU/Select и App feedback. Карточка открывается кнопкой с клавиатуры; ошибка сохраняет выбор, причины отмены представлены быстрыми кнопками и комментарием. Новых визуальных токенов нет. Доменный контракт: `docs/lesson-changes.md`.

Мобильная запись тренера (22.11.2026) использует общий `QuickTrainerBookingDrawer` для CRM и Telegram: нижняя шторка, последовательность «Дата → Время → Клиент → Лошадь», контролы 48px, мягкие Tag и закреплённое действие с safe-area. Тёмные токены шторок вынесены без изменения значений из EntryOverlay в `frontend/src/components/entryDrawerTheme.ts`; оба владельца используют этот источник. Календарь — Ant Design DatePicker ru_RU, сообщения — App message/Alert. Контракт и проверки: `docs/quick-trainer-booking.md`.

Права создания занятий используют текущие Ant Design Switch/Form в «Роли и доступ» и Select в общей шторке LessonDrawer. Выбор тренера доступен по `lessonCreateAny`, при разрешении только своего расписания закреплён за пользователем. Визуальные токены сохраняются; контракт: `docs/role-access.md`.

В оборотах кассы компактный Ant Design Segmented «По дате услуги» / «По дате оплаты» хранит `dateBasis` в URL; по умолчанию выбрана дата услуги. Текущие остатки сохраняют прежний расчёт. Карточка лошади показывает медицинскую информацию во вкладке «Здоровье и ковка» без дублирующего блока под вкладками; отдельный маршрут `/horse-health-logs` сохраняется.

Карточка клиента сохраняет завершённые абонементы и показывает историю списаний/возвратов по московскому времени; внутри истории используется пагинация Ant Design List по 5 операций. Остатки занятий обозначаются в шт., депозит — в рублях. Карточка лошади использует ProfileFields и ссылку на фактический денник с корпусом; карта открывает выбранный денник через `stallId`. Фильтры статусов календаря ветпроцедур используют существующий Ant Design Select. Палитра, типографика и компактная таблица клиентов не меняются. Проверки: `docs/operations-audit-2026-11-21.md`.

Касса `/cash-desk` разделяет «Текущий баланс» с бейджем «Текущий остаток» и «Обороты за выбранный период». Секции и сетки используют шаг 24 px (`gap-6`), существующие Card/Statistic и runtime-токены `--crm-*`. Три остатка стоят отдельно от четырёх оборотов; размер сумм зависит от ширины карточки (`clamp` + container query units), суммы не переносятся и используют `tabular-nums`. На узком экране карточки становятся одной колонкой. Разбивка Основная / Постой расположена под остатками. Общий журнал использует ResponsiveTable, Ant Design Select и LiveSearch; фильтры сохраняются в URL. Создание платежа и расхода использует существующий EntryOverlay в варианте drawer. Финансовые правила и проверка: `docs/cash-audit-2026-11-21.md`.

Секции `/dashboard` (баннер смены, KPI, расписание/финансы, журнал смены и новые заявки) объединены в `.admin-workspace.gap-6`: единый вертикальный шаг `1.5rem` (24px), соответствующий `spacing.section-gap` и горизонтальному зазору колонок. Внешние отступы секций не добавляются; раскрытие журнала сохраняет этот шаг.

KPI на `/dashboard` — ссылки всей поверхностью с общей рецептурой `crm-card-link`, как у касс в шапке: тень, подсветка границы, hover-сдвиг на 2 px и focus-visible кольцо. При reduced motion сдвиг отключён. Все четыре карточки используют Ant Design Statistic с `tabular-nums`, одинаковую область подписи действия и равную высоту. Маршруты: расписание, клиенты (активные по умолчанию), расписание, заявки; неподдерживаемые URL-фильтры не добавляются.

Рабочие места `/dashboard` и `/trainer` сохраняют runtime-токены `--crm-*` в `frontend/src/index.css`. Шахматка использует `--crm-paper`, `--crm-alabaster`, `--crm-saddle`, `--crm-border` и `--crm-ink`; свои занятия выделяются левой седельной полосой. Ant Design владеет кнопками, мягкими статусами, DatePicker, сообщениями и шторкой быстрой записи. Таблица имеет собственную прокрутку, липкую шкалу времени и заголовки тренеров; параллельные занятия располагаются внутри одной временной ячейки без перекрытия. Мобильная оболочка учитывает safe-area; тот же компонент доступен через авторизованный Telegram Mini App. Контракт: `docs/workspaces.md`.

Живой поиск использует общий `LiveSearch` на базе Ant Design AutoComplete/Input: иконка слева, очистка, до восьми подсказок с подсветкой совпадения. Задержка ввода — 300 мс; очистка и Enter применяют фильтр сразу. Поле сохраняет фокус при загрузке. В формах записи `ClientSelectWithCreate` и `SearchSelect` сохраняют штатную клавиатурную навигацию Ant Design и ограничения доступности лошадей. Новые визуальные токены не вводятся. Контракт: `docs/live-search.md`.

Привязка VK тренера переиспользует `VkProfileField`, `VkProfileLink` и существующую шторку CatalogForm. Единственное поле «VK ID» принимает ID или ссылку; ошибка сохраняет ввод и позволяет повторить сохранение. Цвета и токены не меняются. Контракт: `docs/trainer-vk-binding.md`.

Двухшаговое закрытие месяца использует существующий Ant Design Modal, Collapse и ResponsiveTable: на телефоне ведомость переходит в карточки, длинные подписи сверки располагаются над неразрывными суммами. Тело диалога прокручивается, кнопка переноса остается доступной. Входящее сальдо отображается Ant Design Alert; новые токены не добавлены. Контракт: `docs/membership-accrual.md`.

Полный сброс в настройках использует текущие Ant Design Card/Modal/Input/Alert и danger Button. Диалог фокусирует отмену, требует точную контрольную фразу и сохраняет ввод при ошибке; на время запроса закрытие блокируется. Новые визуальные токены не вводятся. Контракт: `docs/operational-reset.md`.

Месячный отчет в кассе использует существующие Ant Design Card/Statistic/DatePicker/Modal и мягкие Tag. Три показателя разделяют поступления, признанную выручку и переходящие авансы; заголовок переносится на узком экране. Финансовая разбивка абонемента — Descriptions в карточках клиента и абонемента. Новые токены не вводятся. Контракт: `docs/membership-accrual.md`.

Закрытые даты графика персонала используют приглушённую поверхность из `--crm-ink`/`--crm-paper`, значок LockOutlined и доступный по фокусу Ant Design Tooltip. Список ведомостей переиспользует ResponsiveTable, мягкие Tag и подтверждение Ant Design Modal; формы смен — StableEntryModal drawer. Контракт: `docs/staff-payroll.md`, раздел «Закрытые периоды и отмена оплаты».

Создание занятия из дашборда, календаря и сеток ресурсов использует общий `schedule/LessonDrawer` и прежние визуальные токены. Слот задаёт московское время и выбранный ресурс, успех обновляет календарь без перехода со страницы. Контракт: `docs/unified-lesson-booking.md`.

Параллельные занятия используют существующие карточки расписания и Ant Design Alert: нейтральная подсказка при пересечении тренера в пределах вместимости, ошибка при исчерпанном лимите или занятой лошади. Формы показывают «занято N/M» и свободные места через Ant Design Select/Typography; профиль тренера использует общий NumberField. `parallelLayout` делит ширину колонки ресурса внутри блока пересечений. Колонка ресурса сохраняет минимум 132px на карточку; на узком экране доступна горизонтальная прокрутка сетки. Цвета и типографика сохраняются. Контракты: `docs/parallel-individual-lessons.md`, `docs/trainer-concurrency.md`.

Совместный доступ к абонементу использует общий `SharedMembershipAccess` в карточках клиента и абонемента: поиск `ClientSelectWithCreate`, кнопки/Popconfirm/Alert из Ant Design, мягкий бейдж семейного абонемента. Визуальные токены сохраняются; поведение и проверки описаны в `docs/shared-family-memberships.md`.

Настройки тренера и лошади клиента по умолчанию переиспользуют Ant Design Form/Select в общей форме клиента и существующую тему шторки. Новые визуальные токены не добавляются. Поведение автоподстановки и проверки: `docs/client-preferences.md`.

Карта денников (`/stable`) использует общие CSS-токены `--crm-paper`, `--crm-border`, `--crm-saddle`, `--crm-alabaster` и Ant Design Form/Select/Modal. Отличительный элемент — два ряда денников с центральным проходом; номера позиций кодируют реальное соседство. Печатная табличка — отдельная белая поверхность для бумаги в обеих темах. Контракт и правила: `docs/stall-map.md`.

Расписание использует одну основную кнопку «Записать на тренировку» для формы бронирования. Мягкий бейдж риска на карте денников раскрывает конкретные причины через Ant Design Tooltip при наведении и фокусе карточки; визуальные токены сохраняются.

## Overview

### Creative North Star

Светлая клубная приёмная с алебастровыми стенами, тёмной кожаной амуницией и аккуратной латунной фурнитурой. Интерфейс должен ощущаться собранным и долговечным, а не декоративным или «премиальным» ради эффекта.

### Product context and register

- **Audience and primary job:** администраторы, менеджеры и тренеры конного клуба ведут расписание, клиентов, лошадей, абонементы и оплаты.
- **Target market and evidence:** российский клуб; русская локаль, московское время и рублёвые операции закреплены в существующем приложении.
- **Locale and language policy:** интерфейс на русском; библиотечная локаль `ru_RU`.
- **Usage scene:** частая работа с ноутбука и телефона, быстрые операции в расписании и каталогах.
- **Register:** product/admin. Выразительность сосредоточена в навигации и типографике данных.
- **Memorable signature:** глубокая шоколадная навигационная панель с клубным знаком 🐎.
- **Restraint:** формы, таблицы, ошибки и опасные действия остаются привычными и функциональными.
- **Anti-references:** дефолтный синий SaaS, холодные серые поверхности, неоновые акценты, чрезмерные градиенты и тяжёлые тени.
- **Token ownership/runtime mapping:** существующая runtime-тема является канонической. Значения отражены в `frontend/src/App.tsx` (Ant Design) и `frontend/src/index.css`; этот файл документирует принятые роли.

## Colors

Алебастр `background` — основная рабочая поверхность, белый `surface` — карточки и поля. `primary` используется для главных действий и навигации, `accent` — для ссылок, фокуса и данных. Шалфей, охра и терракота зарезервированы для семантических состояний. Рамки строятся прозрачным чёрным 5–10%, а не холодным серым.

## Typography

### UI Polish · 17.11.2026

Канонический runtime-источник — `frontend/src/index.css`; `ui-polish.css` и `workspace.css` потребляют CSS-переменные, Ant Design `App.tsx` адаптирует `--crm-font-body` и `--crm-shadow-card-hover`. Этот документ отражает принятые значения; генерация токенов не используется.

| Токен | Значение / назначение |
| --- | --- |
| `--crm-font-body` | Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif |
| `--crm-font-display` | Manrope, var(--crm-font-body); `--crm-serif` — совместимый alias |
| `--crm-shadow-card` | `0 4px 20px -2px rgba(42,33,24,0.06), 0 1px 3px rgba(42,33,24,0.04)` |
| `--crm-shadow-card-hover` | `0 8px 28px -4px rgba(42,33,24,0.10)` |
| `--crm-motion-press` | 150ms ease; scale(0.98) при нажатии доступной кнопки, вкладки или фильтра |
| `--crm-press-scale` | 0.98; в reduced motion — 1, длительности переходов — 0ms |
| `--crm-motion-shadow` | 200ms ease; мягкий отклик поверхности |
| Прогресс оплат | 800ms cubic-bezier(0.22, 1, 0.36, 1), scaleX(0 → 1), далее переход ширины к реальному проценту |
| Текущее время | Пульс тени 2s ease-in-out; обновление каждые 30 секунд по Europe/Moscow, только для сегодняшней даты |

Общий `ClubIcon` владеет линейными иконками 18×18, viewBox 24×24, strokeWidth=1.75. Иконки декоративные, доступные имена сохраняет соседний текст. `EquestrianMotif` — локальный SVG без сетевой загрузки: подкова в приветствии, контур лошади на входе, opacity=0.06, pointer-events=none, aria-hidden. Приветствие: градиент `#241e1c → #42332b`; форма входа: полупрозрачная поверхность `--crm-paper` 78%, blur 12px с читаемым fallback.

Полоса занятия использует общий `lessonAccent(trainerId)` и пять существующих акцентов `--crm-trainer-0…4`: #724c39, #3e5f48, #8c6527, #36627b, #76518a. Цвет стабилен между общим календарём, ресурсной сеткой и шахматкой, не заменяет текст тренера и статус. Собственные занятия дополнительно выделены фоном.

`prefers-reduced-motion: reduce` отключает новые анимации, масштабирование и переходы; disabled/busy сохраняют штатные ограничения. Права, финансовая логика, data-testid и существующие ARIA-атрибуты не меняются.

Inter с системным fallback используется в интерфейсе, таблицах и формах; Manrope — в h1–h3, заголовках баннеров, KPI и именах клиентов. Шрифты подключены в `frontend/index.html` через Google Fonts с display=swap; при недоступности сети используется системный стек. Все цифры наследуют tabular-nums, включая кассы, платежи, долги, остатки абонементов и шкалы времени. Моноширинный стек сохраняется для специальных данных.

## Layout

Mini App сотрудников (`frontend/src/tma`) сохраняет естественную прокрутку документа и `min-height: 100dvh` с `border-box`. Верхний отступ — 20px плюс системная safe area (максимум CSS env и Telegram SDK) плюс content safe area Telegram; hook обновляет inset при событиях SDK. Администратор без карточки тренера видит «Расписание клуба». Для тренера и администратора с карточкой тренера доступны компактные кнопки «Моё расписание» / «Общее расписание»; выбранный московский день сохраняется между видами. Владельцы: `useTelegramWebApp.ts`, `TrainerScheduleView.tsx`, `trainer.css`; используются существующие Ant Design Button и токены CRM.

Списки лошадей, тренеров, пользователей, персонала, абонементов, тарифов, услуг, манежей и договоров постоя используют общий `ConfigurableTable` поверх `ResponsiveTable`. `TableColumnSettings` и `useTableColumns` владеют порядком/видимостью дополнительных колонок; клиенты переиспользуют ту же панель и хранилище предпочтений. Основные поля закреплены слева, действия справа; числа справа, статусы по центру. Компактный набор колонок помещается на 1366–1440px; при включении дополнительных полей прокручивается только таблица. Полный текст доступен по наведению и фокусу через Ant Design Tooltip; на телефоне остаются карточки. Существующие токены и мягкие бейджи сохраняются. Контракт: `docs/table-columns.md`.

Список `/clients` использует `CatalogList layout="clients"`: клиент (220px) и телефон (150px) закреплены слева, действия (220px) справа. По умолчанию в центре только тип и абонемент; второстепенные колонки включаются и перемещаются через Ant Design Popover/Checkbox и кнопки выше/ниже. При нехватке ширины прокручивается только таблица, на телефоне сохраняется `ResponsiveTable` с карточками. Заметки раскрываются нажатием в Popover; история остается в существующих карточках и диалогах. Пастельные бейджи и токены темы сохраняются, числовой остаток абонемента выровнен вправо. Контракт: `docs/clients-columns.md`.

Постоянный desktop-sidebar и overlay-drawer на узких экранах сохраняют одну структуру меню. `AppLayout` ограничен высотой экрана; основной контент прокручивается внутри `main.crm-main`, меню имеет независимую прокрутку, шапка остается доступной. Таблицы отвечают за собственный горизонтальный overflow. На мобильных таблицы переходят в карточки без потери действий и полей.

## Elevation & Depth

Иерархия строится тональными слоями и hairline-рамками. Статические карточки получают лишь мягкую короткую тень; hoverable-карточки слегка поднимаются. Модальные поверхности могут иметь более глубокую, но рассеянную тень.

## Shapes

Большие контейнеры используют радиус 24px, вложенные карточки 16px, контролы 12px. Статусные бейджи — pill. Календарные события компактнее и используют радиус 8px для сохранения плотности расписания.

## Components

Карта денников использует точную CSS Grid каждого корпуса: номера рядов и две светлые колонки прохода служат ориентирами, загоны могут занимать часть прохода. SERVICE наследует нейтральную поверхность `--crm-alabaster`, денники — текущие мягкие статусы; новые цвета и шрифты не вводятся. Управление корпусами — Ant Design Modal и StableEntryModal drawer, размеры — InputNumber/Select, обратная связь — Alert/App message. На телефоне горизонтально прокручивается только сетка. Контракт: `docs/stable-buildings.md`.

Карточки клиента и лошади используют общие `cards/ProfileDetails`: крупное имя с мягкими бейджами и переносимой панелью действий, секции на `--crm-alabaster` с рамкой `--crm-border`, семантические пары `dl/dt/dd`. Подписи расположены над значениями; сетка auto-fit с минимумом 190px переходит в одну колонку на телефоне. Хедер остаётся доступным при прокрутке тела Ant Design Modal. Новые токены не вводятся; редактирование и подтверждения сохраняют прежних владельцев.

Карточки событий расписания в календаре и сетке ресурсов используют общий `ScheduleEventContent`: время, тренер, клиент, лошадь и мягкий бейдж оплаты, текст 12px, внутренний отступ 6px, обрезка длинного текста и скрытие переполнения. Получасовой слот календаря — 84px; параллельные карточки делят ширину без перекрытия. Подробности конкретного занятия доступны по клику; полное саммари — в подсказке.

Модули и права доступа в `/settings`: карточки Ant Design Card/Switch и компактная матрица с Ant Design Segmented. Матрица имеет собственный горизонтальный скролл; остальная страница сохраняет естественную высоту. Modal подтверждает изменение доступа, Alert хранит ошибку, общий toast подтверждает сохранение. Палитра и типографика наследуются из runtime-темы; новые цветовые токены не добавляются. Контракт: `docs/module-access.md`.

Персонал (`/staff`) сохраняет токены и компоненты кассы. Отличительный рабочий элемент — месячная сетка смен с закрепленными именами и внутренним горизонтальным скроллом; на телефоне она заменяется общими карточками ResponsiveTable. Статусы смен используют Ant Design Tag с текстом: синий — план, зеленый — отработано, красный — неявка, охра — больничный. Формы и диалог выплаты переиспользуют общие Ant Design и StableEntryModal. Контракт: `docs/staff-payroll.md`.

### Foundational visual states

Активные вкладки Ant Design используют светлый текст и светлый индикатор в темной теме; владелец — общая тема Tabs в `App.tsx`.

Hover усиливает рамку или меняет шоколад на седельный акцент. Focus-visible использует коричневое кольцо, disabled сохраняет геометрию. Ошибки, предупреждения и успех отличаются цветом и текстом. Базовая загрузка остаётся Ant Design Spin в зарезервированном контейнере.

### Buttons and actions

Главное безопасное действие — solid chocolate с белым текстом; hover — saddle. Второстепенное действие — белая поверхность, рамка 10% black и тёмный текст. Danger остаётся отдельным терракотовым intent и не смешивается с брендовым акцентом.

### Navigation and data display

Sidebar/drawer всегда шоколадные. Активный пункт получает белую подложку 15% и бежевый текст. KPI и имена используют serif, телефон и время — mono. Статусы расписания следуют четырём закреплённым парам foreground/background.

### Forms and overlays

Продажа абонемента переиспользует шоколадную шторку `EntryOverlay` поверх списка, общие Ant Design поля и информационную плашку расчёта цены. Визуальные токены остаются общими; поведение и источники правил описаны в `docs/membership-sales.md`.

Быстрые действия дашборда используют общий `EntryOverlay` в режиме правой шторки: шоколадная поверхность и локальная тёмная тема Ant Design обеспечивают светлые подписи и читаемые поля в обеих темах страницы. Панель действий — сетка 3×2 на компьютере и 2×3 на телефоне. KPI используют Manrope для цифр, радиус 16px и слабые семантические оттенки. Зелёный/охра обозначают поступления/расходы; приглушённые синий `#36627B` и фиолетовый `#76518A` выделяют заселение и ветеринарию по требованию этого рабочего процесса. Их runtime-владелец — классы `dashboard-quick-actions`/`dashboard-day-card` в `frontend/src/index.css`. Светлая тема использует тёмный текст акцентов, тёмная — общий светлый `--crm-ink`.

Поля, select и date/time-контролы используют общую рамку, радиус и focus ring Ant Design. Drawer, Modal, Popconfirm и Toast остаются библиотечными владельцами поведения; меняется только визуальная тема.

По прямому решению владельца визуал лендинга восстановлен из `37a3013` (до landing-polish): прежние цвета, типографика, тени, отступы, плавающая иллюстрация услуг, карточки лошадей/тренеров с фото `h-72` и прежняя навигация. Дополнительные aspect-ratio, бейджи, line-clamp и изменения контрастности из landing-polish не применяются. Сохраняются исходные ограничения текста, уже существовавшие в `37a3013`. Tailwind 4 использует совместимые с прежней темой шрифты и тени. Загрузка фото, резолвинг URL, lazy loading и выбор услуги/лошади/тренера с передачей в заявку сохраняются без изменения внешнего вида карточек. Контрастность исходной палитры исключена из блокирующего axe-теста по явному запросу владельца; функциональные и остальные семантические проверки остаются.

### Iconography

Используется Ant Design Icons. Эмодзи 🐎 допустим только как клубный знак. Иконки действий не заменяют текст там, где смысл неоднозначен.

### Motion

Переходы 160–180ms сообщают hover/press. При `prefers-reduced-motion` движение отключается. Декоративные циклические анимации в CRM не используются.

### Content and data visualization

Тон — краткий, рабочий, без рекламных формулировок. Время и числовые значения имеют tabular-nums. Графики и прогресс используют седельный, шалфейный, охристый и терракотовый семантические цвета.

## Do's and Don'ts

- **Do:** сохранять тёплую нейтральную иерархию и использовать цвет по семантической роли.
- **Do:** расширять Ant Design через общую тему и общие классы, а не экранные копии стилей.
- **Don't:** возвращать дефолтный синий Ant Design или холодный серый фон.
- **Don't:** применять serif к длинному основному тексту или mono к обычным подписям.


Разовые занятия используют общие Ant Design InputNumber, Switch и Radio в формах календаря и шторке дашборда. `LessonPayments.tsx` владеет общим финансовым блоком и диалогом завершения; бейджи оплаты наследуют мягкие semantic Tag. Отдельные токены не добавлены. Контракт: `docs/lesson-payments.md`.

Уведомления о заявках используют общий Ant Design App notification и Popover/Switch в шапке рядом с кассой. Колокольчик — Ant Design Icons; отдельная палитра не вводится. Шапка переносит элементы на узком экране. Контракт: `docs/lead-notifications.md`.

Календарь записи на тренировку использует общий `BookingDateTimePicker` на Ant Design с русскими действиями «Сейчас» и «ОК». Кнопка подтверждения наследует primary-цвет, скругления и состояния из существующей темы Ant Design; footer закреплён при прокрутке мобильного попапа. Новые визуальные токены не вводятся.


Финансовая отмена занятий, абонементов и постоя использует общий `ServiceCancellationAction`: Ant Design Modal/Form/Select, опасное подтверждающее действие, мягкий предупреждающий Alert, безопасный начальный фокус и сумма в рублях. История расходов отмечает REFUND пастельным бейджем «Возврат». Палитра и runtime-токены остаются общими. Контракт: `docs/service-cancellation-refunds.md`.

VK в карточках клиентов и персонала: общий `VkProfileField` с иконкой VK, мягкий статусный бейдж и ссылка `vk.com/id…`; изменение через `EntryOverlay` в режиме правой шторки. Формат ссылки разрешает сервер, ошибка сохраняет ввод. Токены и типографика наследуются из общей темы. Контракт: `docs/vk-direct-identity.md`.

Telegram в контактах клиента, пользователях и шторке персонала переиспользует общий `TelegramProfileLink`: мягкий Tag и ссылка на username, ввод username/ID через правую шторку `EntryOverlay`, как у VK, и отдельный Modal для подтверждения отвязки. Ошибка сохраняет ввод; сохранение блокирует повторную отправку. Коды, таймеры и опрос статуса отсутствуют. Существующие цвета и типографика сохраняются. Контракт: `docs/telegram-profile-linking.md`.

Тренерский Mini App `/tma/trainer`: отдельная мобильная оболочка без CRM chrome. Runtime-источник цветов — существующие `--crm-*` в `frontend/src/index.css`; валидные Telegram themeParams адаптируются в `--trainer-*` и локальные `--tma-*` в `frontend/src/tma/trainer.css`. Без темы Telegram сохраняется седельная палитра CRM; в Telegram приоритет имеет тема пользователя. Семантика «Проведено» сохраняет пастельный зелёный. Имя — sans, время — существующий mono с табличными цифрами, отличительный элемент — недельная лента с числами занятий. Скругления карточек и просторные touch targets продолжают визуальный язык CRM. Ant Design владеет Drawer, Select, Alert, Tag и feedback; новый владелец семантических токенов не вводится. Контракт и проверки: `docs/trainer-tma.md`, `frontend/e2e/trainer-tma.spec.ts`.

Общий вход `/tma` продолжает TMA-токены и недельную ленту: логотип клуба и Spin на входе, Ant Design Alert/Button при ошибке; административный вид переиспользует карточки расписания и кнопки с aria-pressed. Клиентская запись остаётся отдельной сборкой `/tma/client`, без смешивания версий React. Контракт: `docs/tma-gateway.md`.

Кассы и быстрая запись (15.11.2026) сохраняют текущие токены CRM и Ant Design. CashboxHeaderWidget использует компактные ссылки с видимым фокусом, переносом на узком экране и явной ошибкой с повтором; финансовые сводки — Descriptions. QuickBookingModal переиспользует LessonDrawer и StableEntryModal, HorseSexSelect — Ant Design Select. Новые цвета и шрифты не добавляются. Контракт: docs/crm-update-2026-11-15.md.

Карточка денника из списка и карты использует общий `StallCard` и правую шторку `EntryOverlay`. Кнопка «Редактировать» с Pencil наследует скругления Ant Design; просмотр и форма переключаются внутри той же шторки. Поля используют Ant Design Form/Input/Select, состояния — Alert/Tag и App feedback. Палитра, шрифты и runtime-токены остаются прежними. Проверки: `docs/stall-card-verification.md`.


## Кабинет всадника Mini App (21.11.2026)

По задаче владельца Mini App использует единую тёмную тему независимо от темы Telegram. Палитра клиентского runtime — `tma/src/styles.css`: фон #1c2420, поверхность #28332c, текст #edf2ed, вторичный #b3bdb6, акцент #a4d5b8 с текстом #163326. `frontend/src/tma/useTelegramWebApp.ts` адаптирует те же значения для отдельного runtime персонала. Типографика и знак СЛКС сохраняются; `font-variant-numeric: tabular-nums` задаётся корнем клиента. Отступ сверху — максимум из 20px, CSS safe-area и Telegram safeAreaInset/contentSafeAreaInset. На ширине 360–430px кнопки и карточки переносят текст, прокрутка страницы только вертикальная. Кабинет и история используют общий ClientDashboardView/MembershipCard; остаток показывается в шт. Источник бизнес-правил и проверки: docs/miniapp-rider.md.


Тумблеры доступности лошади (25.11.2026): общий `ToggleSettingRow` — кликабельная плашка с label, описанием и компактным Ant Design Switch 38×22 (бегунок 18px, отступы 10px 14px, зазор 12px). Поверхности, рамки, текст и фокус используют runtime `--crm-*` из `frontend/src/index.css`; шторка сохраняет собственную тёмную тему и вторичный текст. Дочерние поля раскрываются только при включении. Направления в карточке показываются мягкими `crm-tag`. Поведение и сопоставление услуг: `docs/horse-service-availability.md`.

Персонал (25.11.2026): специализация тренера и «Доступ в CRM» переиспользуют `ToggleSettingRow` в существующей правой шторке. Компактный доступ в таблице — Ant Design Switch, подтверждение отключения — App Modal с начальным фокусом на отмене. Предупреждения специализации в обеих формах расписания — мягкий Alert; сохранение разрешено. Существующие `--crm-*`, типографика и тема сохраняются. Контракт: `docs/staff-toggles.md`.

Android/PWA (26.11.2026): манифест использует существующие background #F7F4F0 и primary #241E1C; PNG повторяют знак H с цветом #E4DAD0. Общий shell, Ant Design Drawer/Modal и login учитывают safe-area. NativeApp адаптирует статус-бар к текущей теме; Back переиспользует Escape существующего оверлея и историю BrowserRouter. Инструкция: `docs/android-build.md`; проверки: `frontend/e2e/mobile-shell.spec.ts`.


Compact UI (27.11.2026): page gutter 16px, section gap 12px, card padding 16px, table rows 44px minimum (multiline values may expand). Runtime owners: --crm-page-gutter, --crm-section-gap, --crm-card-padding, --crm-row-height in frontend/src/index.css. Shared components: AppLayout/Sidebar, CatalogList, ConfigurableTable and ResponsiveTable. Palette and typography retained. Laptop tables use proportional column budgets; TableCellText exposes truncated text. Search, filters, create and column settings share a toolbar.


## Horse Club UI 2.0 — первый интеграционный пакет (19.12.2026)

- Утверждённая библиотека из 20 двухслойных SVG сохранена как локальная геометрия `ClubIcon`. Старые имена wallet/users/bell/activity имеют совместимые алиасы; clock/check остаются линейными. Не вводятся зависимости или сетевые запросы. Для тёмной темы, бокового меню и тёмных шторок используется тёмный вариант утверждённого набора.
- Знак клуба, категории и существующие пункты меню используют Duotone. Сохраняются маршруты, группировка, ролевые фильтры, сворачивание и мобильная шторка. Ширина раскрытой панели 244 px.
- Dashboard: светлая компактная шапка в цвете рабочей поверхности, отдельные пиктограммы у четырёх KPI, расписания, финансов и журнала; все прежние показатели, фильтры, формы, действия, ARIA-имена и маршруты остаются рабочими. Размеры карточек и таблиц обновлены через общие CSS-рецепты в `ui-polish.css`.
- `ClubHeading` используется в каталогах, расписании, журнале занятий, абонементах, платежах, кассе, персонале и финансовых отчётах. Общая оболочка, профильные секции и формы применяют единое оформление. Оригинальные палитра и токены, финансовая и операционная логика, API и БД не меняются.
- Это первый интеграционный пакет, а не утверждение о полном визуальном совпадении всех макетов. Для точного переноса отдельных экранов нужно сравнить реальные страницы с прототипом при 1440/1024/390 px в двух темах, включая пустые и длинные данные, состояния доступа и формы.

Проверки: `frontend/src/components/ClubIcon.test.tsx`, `frontend/e2e/dashboard.spec.ts`, существующая матрица CRM checks. Выкладка только после проверки и согласования; merge в main автоматически запускает production deploy.

## Schedule V2 (local visual iteration)
- Use the existing CRM typeface and shared semantic palette; warm neutral cards, not per-trainer accent colors. Payment and lifecycle retain their semantic badges.
- Reference desktop geometry: 215px expanded sidebar, 59px top bar, 20px content inset, 28px title, 12px panels, 60px/hour timeline, 294px day overview and 522px lesson detail. Week uses the full available width. Narrow screens use scrolling when necessary, not overlapping labels.
- Three visible modes: day, day by trainers, week. The daily trainer agenda adapts to mobile, with an explicit detailed timeline. Participant details and fiscal status use a right-hand drawer (full-screen on mobile), always-visible status actions, and existing settlement controls.

## Schedule V3 — readable time blocks (29.12.2026)
- Shared navigation keeps desktop width 215px (collapsed 80px). Preserve 12px panels, neutral warm cards, existing palette, and semantic payment/lifecycle indicators.
- Compact = 60 CSS px/hour, detailed = 90 CSS px/hour. Default week compact, default day/trainer detailed, independent per-mode switch. Keep actual interval durations; never enlarge a booking into the next interval. In the day view each parallel lane needs at least 220px on desktop; trainer column minimum is 260px and expands for parallel records. Scroll horizontally rather than squeeze. The nearest-windows panel is collapsed by default and accessible by its button.
- Week displays connected overlapping intervals as one full-column presentation group (actual union of timestamps), with counts, preview, and anchored list. Adjacent intervals remain separate. The list preserves all individual dates, times, names, trainers, horses, status and payment; clicking a record opens its original detail. No grouping is persisted to the backend.


### Client profile V2

The profile uses the approved schedule/cash palette and a 1076px centered modal with 12px section radii, compact two-column overview, membership summary band, and five labelled tabs. At narrow widths the card becomes full-width and stacks sections; all five tabs may wrap rather than disappear. The overview previews three latest bookings and payments; the full loaded histories remain in their corresponding tabs. Notes are expandable, with an explicit indicator for medical notes. Status colors supplement readable labels, not replace them.


### Horse catalog and profile V2

The horse catalog shares the 215px shell, cream neutral backgrounds, 12px card radii and compact action bar. At 1440px the four-column grid fits 15 ordinary cards on a 900px display with short names. The selected workload date uses the existing Moscow-time daily workload endpoint; filters show status and type on the loaded page and explicitly label page-local counts when pagination applies. An unavailable or missing workload is not presented as a free slot or invented zero. Responsive layouts reduce the column count; existing table mode and column settings remain available.

The 1076px profile mirrors Client V2: compact overview with identity, workload, rest, upcoming record, location and ownership, health, direction badges and feeding preview. On narrow screens the owner/location and health blocks follow identity. Full detail is available through five keyboard-accessible tabs with existing controls; print is in the additional actions menu.

### Dashboard V2

The administrator workspace uses the shared 215px shell, warm neutral surfaces, compact 28px heading, one wrapping row of quick actions and four permission-filtered daily cards. The dispatch list remains on the left with today/week, trainer and arena filters; overdue marking and pending leads share the right column, which moves ahead of the dispatch list on phones. Display a compact preview of the daily list and six highest-loaded horses, with explicit controls to expand the entire loaded list. Retain the original clickable KPI overview, monthly financial breakdown and collapsible shift journal below the operational area. Mobile includes the existing navigation and payment drawer in a compact top bar, and a labelled bottom navigation. No financial or workload values are invented on a missing response.


## Сезонная тема «Новый год 2027» (31.12.2026)
Утверждённый референс V2: хвойное меню #203E33, основной акцент #315447, золото #E9C67F и бордовый #89443F, светлый тёпло-зелёный фон #F5F5EE, тёмный #17231E. Декор только в общей оболочке: гирлянда, ёлочка в свободной области сайдбара, поздравление на дашборде (компактное на телефоне). Геометрия карточек, статусы, финансовые цвета и доступы не изменены. Векторные ресурсы локальные; мягкое мерцание только у огней, отключено при prefers-reduced-motion. Сайдбар остаётся 215/80 px, декор скрывается при нехватке свободной высоты. Обычная тема по умолчанию, включение из «Настройки → Темы». CSS и логика: frontend/src/seasonal/.
