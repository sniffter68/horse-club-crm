// Pure shared schema: imported by the CRM, landing and Nest backend. No server-only dependencies.
export type SiteRow = Record<string, string>;
export type SiteValue = string | SiteRow[];
export type SiteFieldKind = 'text' | 'textarea' | 'image' | 'url' | 'phone' | 'number' | 'list';
export interface SiteColumn { key:string; label:string; kind:Exclude<SiteFieldKind,'list'>; optional?:boolean }
export interface SiteField { key:string; section:string; label:string; kind:SiteFieldKind; optional?:boolean; columns?:SiteColumn[]; minRows?:number; maxRows?:number }
export interface SiteSection { id:string; label:string; description:string; required?:boolean }
export interface SiteContent { schemaVersion:1; order:string[]; enabled:Record<string,boolean>; values:Record<string,SiteValue> }

export const SITE_SECTIONS: SiteSection[] = [
  {
    "id": "hero",
    "label": "Первый экран",
    "description": "Заголовок и фото",
    "required": true
  },
  {
    "id": "about",
    "label": "О клубе",
    "description": "Карточки преимуществ"
  },
  {
    "id": "services",
    "label": "Услуги",
    "description": "Каталог CRM и дополнительные форматы"
  },
  {
    "id": "gifts",
    "label": "Сертификаты",
    "description": "Номиналы и условия"
  },
  {
    "id": "horses",
    "label": "Лошади",
    "description": "Каталог CRM"
  },
  {
    "id": "trainers",
    "label": "Тренеры",
    "description": "Каталог CRM"
  },
  {
    "id": "firstLesson",
    "label": "Первое занятие",
    "description": "Шаги и подготовка"
  },
  {
    "id": "reviews",
    "label": "Отзывы",
    "description": "Тексты и ссылки"
  },
  {
    "id": "faq",
    "label": "FAQ",
    "description": "Вопросы и ответы"
  },
  {
    "id": "contacts",
    "label": "Контакты и запись",
    "description": "Форма заявки",
    "required": true
  }
];
export const SITE_GROUPS: SiteSection[] = [
  {
    "id": "hero",
    "label": "Первый экран",
    "description": "Заголовок и фото",
    "required": true
  },
  {
    "id": "about",
    "label": "О клубе",
    "description": "Карточки преимуществ"
  },
  {
    "id": "services",
    "label": "Услуги",
    "description": "Каталог CRM и дополнительные форматы"
  },
  {
    "id": "gifts",
    "label": "Сертификаты",
    "description": "Номиналы и условия"
  },
  {
    "id": "horses",
    "label": "Лошади",
    "description": "Каталог CRM"
  },
  {
    "id": "trainers",
    "label": "Тренеры",
    "description": "Каталог CRM"
  },
  {
    "id": "firstLesson",
    "label": "Первое занятие",
    "description": "Шаги и подготовка"
  },
  {
    "id": "reviews",
    "label": "Отзывы",
    "description": "Тексты и ссылки"
  },
  {
    "id": "faq",
    "label": "FAQ",
    "description": "Вопросы и ответы"
  },
  {
    "id": "contacts",
    "label": "Контакты и запись",
    "description": "Форма заявки",
    "required": true
  },
  {
    "id": "chrome",
    "label": "Меню и подвал",
    "description": "Бренд, ссылки и контакты",
    "required": true
  },
  {
    "id": "seo",
    "label": "SEO",
    "description": "Метаданные",
    "required": true
  }
];
export const SITE_FIELDS: SiteField[] = [
  {
    "key": "hero.title",
    "section": "hero",
    "label": "Заголовок",
    "kind": "text"
  },
  {
    "key": "hero.description",
    "section": "hero",
    "label": "Описание",
    "kind": "textarea"
  },
  {
    "key": "hero.cta",
    "section": "hero",
    "label": "Текст основной кнопки",
    "kind": "text"
  },
  {
    "key": "hero.secondary",
    "section": "hero",
    "label": "Текст второй кнопки",
    "kind": "text"
  },
  {
    "key": "hero.benefits",
    "section": "hero",
    "label": "Преимущества",
    "kind": "list",
    "columns": [
      {
        "key": "text",
        "label": "Текст преимущества",
        "kind": "text"
      }
    ],
    "minRows": 1,
    "maxRows": 8
  },
  {
    "key": "hero.location",
    "section": "hero",
    "label": "Краткий адрес",
    "kind": "text"
  },
  {
    "key": "hero.photo",
    "section": "hero",
    "label": "Фото первого экрана",
    "kind": "image"
  },
  {
    "key": "hero.alt",
    "section": "hero",
    "label": "Описание изображения (alt)",
    "kind": "text"
  },
  {
    "key": "about.cards",
    "section": "about",
    "label": "Карточки преимуществ",
    "kind": "list",
    "columns": [
      {
        "key": "category",
        "label": "Категория",
        "kind": "text"
      },
      {
        "key": "title",
        "label": "Заголовок",
        "kind": "text"
      },
      {
        "key": "description",
        "label": "Описание",
        "kind": "textarea"
      },
      {
        "key": "metricLabel",
        "label": "Подпись",
        "kind": "text"
      },
      {
        "key": "metricValue",
        "label": "Акцент",
        "kind": "text"
      },
      {
        "key": "tag",
        "label": "Плашка",
        "kind": "text"
      }
    ],
    "minRows": 1,
    "maxRows": 12
  },
  {
    "key": "about.eyebrow",
    "section": "about",
    "label": "Надзаголовок",
    "kind": "text"
  },
  {
    "key": "about.title",
    "section": "about",
    "label": "Заголовок",
    "kind": "text"
  },
  {
    "key": "about.description",
    "section": "about",
    "label": "Описание",
    "kind": "textarea"
  },
  {
    "key": "about.calloutTitle",
    "section": "about",
    "label": "Заголовок плашки",
    "kind": "text"
  },
  {
    "key": "about.calloutDescription",
    "section": "about",
    "label": "Описание плашки",
    "kind": "textarea"
  },
  {
    "key": "about.cta",
    "section": "about",
    "label": "Текст кнопки",
    "kind": "text"
  },
  {
    "key": "services.starters",
    "section": "services",
    "label": "Дополнительные форматы заявки (не тарифы CRM)",
    "kind": "list",
    "columns": [
      {
        "key": "title",
        "label": "Название",
        "kind": "text"
      },
      {
        "key": "category",
        "label": "Категория",
        "kind": "text"
      },
      {
        "key": "price",
        "label": "Цена на сайте",
        "kind": "text"
      },
      {
        "key": "description",
        "label": "Описание",
        "kind": "textarea"
      },
      {
        "key": "photo",
        "label": "Фото",
        "kind": "image"
      },
      {
        "key": "duration",
        "label": "Длительность, мин",
        "kind": "number",
        "optional": true
      },
      {
        "key": "format",
        "label": "Формат",
        "kind": "text",
        "optional": true
      }
    ],
    "minRows": 0,
    "maxRows": 16
  },
  {
    "key": "services.title",
    "section": "services",
    "label": "Заголовок",
    "kind": "text"
  },
  {
    "key": "services.subtitle",
    "section": "services",
    "label": "Подзаголовок",
    "kind": "text"
  },
  {
    "key": "services.cta",
    "section": "services",
    "label": "Текст кнопок",
    "kind": "text"
  },
  {
    "key": "gifts.benefits",
    "section": "gifts",
    "label": "Преимущества сертификатов",
    "kind": "list",
    "columns": [
      {
        "key": "title",
        "label": "Заголовок",
        "kind": "text"
      },
      {
        "key": "description",
        "label": "Описание",
        "kind": "textarea"
      }
    ],
    "minRows": 0,
    "maxRows": 12
  },
  {
    "key": "gifts.amounts",
    "section": "gifts",
    "label": "Номиналы, рубли",
    "kind": "list",
    "columns": [
      {
        "key": "amount",
        "label": "Номинал",
        "kind": "number"
      }
    ],
    "minRows": 1,
    "maxRows": 15
  },
  {
    "key": "gifts.title",
    "section": "gifts",
    "label": "Заголовок",
    "kind": "text"
  },
  {
    "key": "gifts.description",
    "section": "gifts",
    "label": "Описание",
    "kind": "textarea"
  },
  {
    "key": "gifts.amountLabel",
    "section": "gifts",
    "label": "Подпись номинала",
    "kind": "text"
  },
  {
    "key": "gifts.note",
    "section": "gifts",
    "label": "Условия",
    "kind": "textarea"
  },
  {
    "key": "gifts.cta",
    "section": "gifts",
    "label": "Текст кнопки",
    "kind": "text"
  },
  {
    "key": "horses.eyebrow",
    "section": "horses",
    "label": "Надзаголовок",
    "kind": "text"
  },
  {
    "key": "horses.title",
    "section": "horses",
    "label": "Заголовок",
    "kind": "text"
  },
  {
    "key": "horses.description",
    "section": "horses",
    "label": "Описание",
    "kind": "textarea"
  },
  {
    "key": "horses.details",
    "section": "horses",
    "label": "Текст кнопки карточки",
    "kind": "text"
  },
  {
    "key": "horses.cta",
    "section": "horses",
    "label": "Кнопка записи",
    "kind": "text"
  },
  {
    "key": "trainers.eyebrow",
    "section": "trainers",
    "label": "Надзаголовок",
    "kind": "text"
  },
  {
    "key": "trainers.title",
    "section": "trainers",
    "label": "Заголовок",
    "kind": "text"
  },
  {
    "key": "trainers.description",
    "section": "trainers",
    "label": "Описание",
    "kind": "textarea"
  },
  {
    "key": "trainers.details",
    "section": "trainers",
    "label": "Текст кнопки карточки",
    "kind": "text"
  },
  {
    "key": "trainers.cta",
    "section": "trainers",
    "label": "Кнопка записи",
    "kind": "text"
  },
  {
    "key": "firstLesson.steps",
    "section": "firstLesson",
    "label": "Этапы первого занятия",
    "kind": "list",
    "columns": [
      {
        "key": "title",
        "label": "Заголовок",
        "kind": "text"
      },
      {
        "key": "duration",
        "label": "Подпись",
        "kind": "text"
      },
      {
        "key": "description",
        "label": "Описание",
        "kind": "textarea"
      }
    ],
    "minRows": 1,
    "maxRows": 12
  },
  {
    "key": "firstLesson.preparation",
    "section": "firstLesson",
    "label": "Как подготовиться",
    "kind": "list",
    "columns": [
      {
        "key": "title",
        "label": "Заголовок",
        "kind": "text"
      },
      {
        "key": "description",
        "label": "Описание",
        "kind": "textarea"
      }
    ],
    "minRows": 0,
    "maxRows": 12
  },
  {
    "key": "firstLesson.title",
    "section": "firstLesson",
    "label": "Заголовок",
    "kind": "text"
  },
  {
    "key": "firstLesson.description",
    "section": "firstLesson",
    "label": "Описание",
    "kind": "textarea"
  },
  {
    "key": "firstLesson.prepTitle",
    "section": "firstLesson",
    "label": "Заголовок подготовки",
    "kind": "text"
  },
  {
    "key": "firstLesson.cta",
    "section": "firstLesson",
    "label": "Текст кнопки",
    "kind": "text"
  },
  {
    "key": "faq.questions",
    "section": "faq",
    "label": "Вопросы и ответы",
    "kind": "list",
    "columns": [
      {
        "key": "question",
        "label": "Вопрос",
        "kind": "text"
      },
      {
        "key": "answer",
        "label": "Ответ",
        "kind": "textarea"
      }
    ],
    "minRows": 1,
    "maxRows": 40
  },
  {
    "key": "faq.title",
    "section": "faq",
    "label": "Заголовок",
    "kind": "text"
  },
  {
    "key": "reviews.title",
    "section": "reviews",
    "label": "Заголовок",
    "kind": "text"
  },
  {
    "key": "reviews.description",
    "section": "reviews",
    "label": "Описание",
    "kind": "textarea"
  },
  {
    "key": "reviews.cta",
    "section": "reviews",
    "label": "Текст кнопки",
    "kind": "text"
  },
  {
    "key": "reviews.link",
    "section": "reviews",
    "label": "Ссылка на отзывы",
    "kind": "url"
  },
  {
    "key": "contacts.formHeadline",
    "section": "contacts",
    "label": "Заголовок формы",
    "kind": "text"
  },
  {
    "key": "contacts.formIntro",
    "section": "contacts",
    "label": "Описание формы",
    "kind": "textarea"
  },
  {
    "key": "contacts.formNote",
    "section": "contacts",
    "label": "Подпись формы",
    "kind": "text"
  },
  {
    "key": "contacts.eyebrow",
    "section": "contacts",
    "label": "Надзаголовок",
    "kind": "text"
  },
  {
    "key": "contacts.title",
    "section": "contacts",
    "label": "Заголовок",
    "kind": "text"
  },
  {
    "key": "contacts.description",
    "section": "contacts",
    "label": "Описание",
    "kind": "textarea"
  },
  {
    "key": "contacts.address",
    "section": "contacts",
    "label": "Адрес",
    "kind": "text"
  },
  {
    "key": "contacts.parking",
    "section": "contacts",
    "label": "Описание подъезда",
    "kind": "textarea"
  },
  {
    "key": "contacts.news",
    "section": "contacts",
    "label": "Описание соцсетей",
    "kind": "text"
  },
  {
    "key": "contacts.phone",
    "section": "contacts",
    "label": "Основной телефон",
    "kind": "phone"
  },
  {
    "key": "contacts.hours",
    "section": "contacts",
    "label": "Режим работы для сайта",
    "kind": "text"
  },
  {
    "key": "contacts.vk",
    "section": "contacts",
    "label": "ВКонтакте",
    "kind": "url"
  },
  {
    "key": "contacts.max",
    "section": "contacts",
    "label": "MAX",
    "kind": "url"
  },
  {
    "key": "contacts.map",
    "section": "contacts",
    "label": "Яндекс Карты",
    "kind": "url"
  },
  {
    "key": "contacts.map2",
    "section": "contacts",
    "label": "2ГИС",
    "kind": "url"
  },
  {
    "key": "contacts.submit",
    "section": "contacts",
    "label": "Текст кнопки отправки",
    "kind": "text"
  },
  {
    "key": "chrome.brand",
    "section": "chrome",
    "label": "Название клуба",
    "kind": "text"
  },
  {
    "key": "chrome.logo",
    "section": "chrome",
    "label": "Логотип сайта",
    "kind": "image"
  },
  {
    "key": "chrome.cta",
    "section": "chrome",
    "label": "Текст кнопки записи",
    "kind": "text"
  },
  {
    "key": "chrome.nav_about",
    "section": "chrome",
    "label": "Название ссылки: О клубе",
    "kind": "text"
  },
  {
    "key": "chrome.nav_services",
    "section": "chrome",
    "label": "Название ссылки: Услуги",
    "kind": "text"
  },
  {
    "key": "chrome.nav_horses",
    "section": "chrome",
    "label": "Название ссылки: Лошади",
    "kind": "text"
  },
  {
    "key": "chrome.nav_trainers",
    "section": "chrome",
    "label": "Название ссылки: Тренеры",
    "kind": "text"
  },
  {
    "key": "chrome.nav_contacts",
    "section": "chrome",
    "label": "Название ссылки: Контакты",
    "kind": "text"
  },
  {
    "key": "chrome.nav_firstLesson",
    "section": "chrome",
    "label": "Название ссылки: Подготовка к визиту",
    "kind": "text"
  },
  {
    "key": "chrome.nav_reviews",
    "section": "chrome",
    "label": "Название ссылки: Отзывы",
    "kind": "text"
  },
  {
    "key": "chrome.nav_faq",
    "section": "chrome",
    "label": "Название ссылки: FAQ",
    "kind": "text"
  },
  {
    "key": "chrome.nav_booking",
    "section": "chrome",
    "label": "Название ссылки: Онлайн-запись",
    "kind": "text"
  },
  {
    "key": "chrome.footerServices",
    "section": "chrome",
    "label": "Подвал: название ссылки услуг",
    "kind": "text"
  },
  {
    "key": "chrome.footerName",
    "section": "chrome",
    "label": "Подвал: полное название",
    "kind": "text"
  },
  {
    "key": "chrome.copyright",
    "section": "chrome",
    "label": "Подвал: права",
    "kind": "text"
  },
  {
    "key": "seo.title",
    "section": "seo",
    "label": "Заголовок страницы (title)",
    "kind": "text"
  },
  {
    "key": "seo.description",
    "section": "seo",
    "label": "Описание страницы (description)",
    "kind": "textarea"
  },
  {
    "key": "seo.ogTitle",
    "section": "seo",
    "label": "Заголовок для социальных сетей",
    "kind": "text"
  },
  {
    "key": "seo.ogDescription",
    "section": "seo",
    "label": "Описание для социальных сетей",
    "kind": "textarea"
  },
  {
    "key": "seo.ogImage",
    "section": "seo",
    "label": "Фото для социальных сетей",
    "kind": "image"
  },
  {
    "key": "seo.ogAlt",
    "section": "seo",
    "label": "Описание фото соцсетей",
    "kind": "text"
  }
];
export const DEFAULT_SITE: SiteContent = {
  "schemaVersion": 1,
  "order": [
    "hero",
    "about",
    "services",
    "gifts",
    "horses",
    "trainers",
    "firstLesson",
    "reviews",
    "faq",
    "contacts"
  ],
  "enabled": {
    "hero": true,
    "about": true,
    "services": true,
    "gifts": true,
    "horses": true,
    "trainers": true,
    "firstLesson": true,
    "reviews": true,
    "faq": true,
    "contacts": true
  },
  "values": {
    "hero.title": "Ваш первый шаг к лошадям — без страха и суеты",
    "hero.description": "Спокойные лошади, внимательные тренеры рядом на каждом шагу и забота о безопасности с первых минут в манеже.",
    "hero.cta": "Попробовать первое занятие",
    "hero.secondary": "О клубе",
    "hero.benefits": [
      {
        "text": "Лошадь держит тренер — вы всё время вместе"
      },
      {
        "text": "Шлем и экипировку выдаём бесплатно"
      },
      {
        "text": "Начинаем со спокойного шага, в вашем темпе"
      }
    ],
    "hero.location": "Тамбов · ул. Бастионная, 22АС2",
    "hero.photo": "/images/first-meeting.jpg",
    "hero.alt": "Улыбающийся ребёнок гладит спокойную лошадь, тренер рядом держит повод",
    "about.cards": [
      {
        "category": "Поддержка",
        "title": "Лошадь держит тренер",
        "description": "Новичка не оставляем одного ни на секунду. Тренер всё время держит лошадь под уздцы, объясняет, что делать, и помогает почувствовать себя увереннее.",
        "metricLabel": "На первом занятии",
        "metricValue": "Всегда рядом",
        "tag": "Вы не одни"
      },
      {
        "category": "Экипировка",
        "title": "Шлем и экипировку выдаём бесплатно",
        "description": "Ничего покупать заранее не нужно. Подберём шлем по размеру, поможем надеть и проверим посадку перед занятием.",
        "metricLabel": "Для первого визита",
        "metricValue": "Всё подберём",
        "tag": "Без лишних покупок"
      },
      {
        "category": "Ваш темп",
        "title": "Занятия в спокойном шаговом ритме",
        "description": "Первый урок — знакомство и спокойная прогулка. Никакой спешки: переходим на рысь только когда всадник сам готов. Можно остановиться и сделать паузу.",
        "metricLabel": "Начинаем",
        "metricValue": "Со шага",
        "tag": "Без спешки"
      },
      {
        "category": "Знакомство",
        "title": "Специально обученные, добрые лошади",
        "description": "Учебные лошади проходят отбор по характеру и привыкли к детям и первым шагам. Тренер покажет, как подойти, погладить и предложить угощение.",
        "metricLabel": "Основа общения",
        "metricValue": "Доверие",
        "tag": "Привыкли к новичкам"
      }
    ],
    "about.eyebrow": "Первый раз в клубе",
    "about.title": "С заботой о вашем спокойствии",
    "about.description": "Волноваться перед первым занятием нормально. Расскажите нам о своих опасениях — познакомимся с лошадьми в удобном для вас темпе.",
    "about.calloutTitle": "Можно начать просто с общения",
    "about.calloutDescription": "Приезжайте всей семьёй: погладим лошадь, угостим морковкой с разрешения тренера и сделаем фото. Садиться в седло сразу необязательно.",
    "about.cta": "Приехать на экскурсию ↗",
    "services.starters": [
      {
        "title": "Первое знакомство с лошадью и пробное занятие",
        "category": "Обучение",
        "price": "2 000 ₽",
        "description": "Опыт не требуется. Спокойный шаг и базовое управление. Тренер всё время держит лошадь под уздцы и помогает освоиться.",
        "photo": "/images/horse.jpg",
        "duration": "45",
        "format": "Индивидуально / манеж"
      },
      {
        "title": "Катание на пони для самых маленьких",
        "category": "Для детей",
        "price": "1 500 ₽",
        "description": "Для детей от 3–4 лет, по готовности ребёнка. Опыт не требуется. Тренер всё время держит пони под уздцы, а малыш знакомится с движением в спокойном шаговом ритме.",
        "photo": "/images/horse.jpg",
        "duration": "20",
        "format": "Катание в поводу с инструктором"
      },
      {
        "title": "Семейный визит и экскурсия по конюшне",
        "category": "Для всей семьи",
        "price": "по запросу",
        "description": "Опыт не требуется. Погладьте лошадь, угостите морковкой с разрешения тренера и сделайте фото вместе. Во время знакомства тренер держит лошадь под уздцы.",
        "photo": "/images/first-meeting-fallback.jpg",
        "duration": "",
        "format": ""
      }
    ],
    "services.title": "Услуги",
    "services.subtitle": "Начните со знакомства — опыт не требуется",
    "services.cta": "Выбрать этот формат",
    "gifts.benefits": [
      {
        "title": "На любую услугу или сумму",
        "description": "Подарите занятие, прогулку или сертификат на выбранную сумму — получатель сможет выбрать подходящее впечатление."
      },
      {
        "title": "Бумажный или электронный",
        "description": "Выберите бумажный сертификат для личного вручения или электронный, который удобно отправить близкому человеку."
      },
      {
        "title": "Срок действия — 6 месяцев",
        "description": "У получателя будет шесть месяцев, чтобы выбрать удобное время для визита и знакомства с лошадьми."
      }
    ],
    "gifts.amounts": [
      {
        "amount": "2000"
      },
      {
        "amount": "4000"
      },
      {
        "amount": "6000"
      }
    ],
    "gifts.title": "Подарочные сертификаты",
    "gifts.description": "Подарите время рядом с лошадьми — для первого знакомства или нового шага в верховой езде.",
    "gifts.amountLabel": "Желаемый номинал",
    "gifts.note": "Стоимость равна номиналу. Доступность номинала и способ оплаты подтвердит администратор.",
    "gifts.cta": "Купить сертификат",
    "horses.eyebrow": "Команда клуба",
    "horses.title": "Лошади клуба",
    "horses.description": "Для первых шагов подбираем специально обученных, добрых лошадей, привыкших к детям и новичкам. Познакомиться поможет тренер.",
    "horses.details": "Подробнее",
    "horses.cta": "Записаться",
    "trainers.eyebrow": "Команда клуба",
    "trainers.title": "Тренеры и наставники",
    "trainers.description": "Объясняем простыми словами и поддерживаем на каждом шагу. На первом занятии тренер держит лошадь под уздцы; вы всегда можете попросить паузу.",
    "trainers.details": "Подробнее",
    "trainers.cta": "Записаться",
    "firstLesson.steps": [
      {
        "title": "Обсудите занятие",
        "duration": "До поездки",
        "description": "Можно честно сказать: «Я боюсь» или «Я никогда не пробовал». Обсудим ваши пожелания и подберём нагрузку, даже если вы не занимались спортом."
      },
      {
        "title": "Прибытие за 15 минут",
        "duration": "15 мин до занятия",
        "description": "Приезжайте заранее, чтобы спокойно освоиться. Шлем и экипировку выдаём бесплатно, подберём размер и объясним простые правила безопасности."
      },
      {
        "title": "Знакомство с лошадью",
        "duration": "С тренером",
        "description": "Тренер познакомит вас с доброй учебной лошадью, привыкшей к детям и новичкам. Покажет, как подойти и погладить. Угощать можно с его разрешения."
      },
      {
        "title": "Посадка в седло",
        "duration": "Первый шаг",
        "description": "Поможем сесть в седло. Тренер всё время держит лошадь под уздцы, не оставляя вас одних. Начнём со спокойного шага; к рыси перейдём только когда вы сами будете готовы."
      }
    ],
    "firstLesson.preparation": [
      {
        "title": "Одежда",
        "description": "Обычные удобные штаны или леггинсы, закрывающие ноги. Покупать специальную форму заранее не нужно."
      },
      {
        "title": "Обувь и шлем",
        "description": "Кроссовки без выраженного протектора подойдут для первого раза. Обувь на гладкой подошве с небольшим каблуком тоже подходит. Шлем подберём на месте бесплатно. Избегайте платформы, высокого каблука и открытой обуви."
      },
      {
        "title": "Лакомство",
        "description": "По желанию — мытая морковь или яблоки, нарезанные дольками."
      }
    ],
    "firstLesson.title": "Первое знакомство — шаг за шагом, вместе с тренером",
    "firstLesson.description": "Опыт верховой езды не нужен. Мы бережно проведём вас через первое знакомство с лошадью.",
    "firstLesson.prepTitle": "Что надеть и как подготовиться",
    "firstLesson.cta": "Попробовать первое занятие",
    "faq.questions": [
      {
        "question": "А если лошадь испугается или понесёт?",
        "answer": "Наши учебные лошади проходят специальный отбор по характеру, они привыкли к новичкам, а тренер всё занятие контролирует движение и держит лошадь под уздцы. Начинаем со спокойного шага и объясняем правила общения с лошадью."
      },
      {
        "question": "Смогу ли я, если никогда не занимался спортом?",
        "answer": "Да, нагрузка подбирается индивидуально. Первый урок — это спокойная прогулка и радость общения. Никуда не спешим, переходим на рысь только когда вы сами готовы."
      },
      {
        "question": "С какого возраста можно детям?",
        "answer": "Катание в поводу доступно детям от 3 лет. Возраст, готовность ребёнка и формат занятия обсудите с администратором; для несовершеннолетнего заявку оставляет родитель или законный представитель."
      },
      {
        "question": "Есть ли ограничения по весу?",
        "answer": "Допустимую нагрузку определяет тренер с учётом лошади и формата занятия. Уточните возможность записи у администратора до визита."
      },
      {
        "question": "Что надеть, если нет специальной формы?",
        "answer": "Обычные удобные штаны или леггинсы и кроссовки без выраженного протектора. Шлем подберём на месте, экипировку выдаём бесплатно. Покупать что-либо заранее не нужно."
      },
      {
        "question": "Нужна ли медицинская справка?",
        "answer": "Требования зависят от формата занятий. До записи уточните у администратора, нужна ли справка. При сомнениях о допустимости нагрузки посоветуйтесь с врачом."
      },
      {
        "question": "Как перенести или отменить занятие?",
        "answer": "Свяжитесь с администратором по телефону или в мессенджере как можно раньше. Условия переноса и отмены уточните при подтверждении записи."
      }
    ],
    "faq.title": "Частые вопросы",
    "reviews.title": "Отзывы гостей клуба",
    "reviews.description": "Гости делятся впечатлениями о занятиях и знакомстве с лошадьми в нашем сообществе ВКонтакте.",
    "reviews.cta": "Читать отзывы ВКонтакте",
    "reviews.link": "https://vk.ru/reviews-226780791",
    "contacts.formHeadline": "Запись на первое занятие",
    "contacts.formIntro": "Оставьте контактные данные — администратор клуба перезвонит вам и поможет подобрать удобное время",
    "contacts.formNote": "Перезвоним или напишем в течение 15 минут",
    "contacts.eyebrow": "Связь и бронирование",
    "contacts.title": "Визит в клуб",
    "contacts.description": "Расскажите, кто приедет и что вас волнует. Поможем выбрать спокойный формат знакомства и согласуем время визита.",
    "contacts.address": "Тамбов, ул. Бастионная, 22АС2",
    "contacts.parking": "Удобный подъезд с закрытой охраняемой парковкой для гостей клуба.",
    "contacts.news": "События и жизнь клуба",
    "contacts.phone": "+7 (915) 672-00-30",
    "contacts.hours": "Ежедневно с 09:00 до 19:00 (по предварительной записи)",
    "contacts.vk": "https://vk.com/soyuz68ru",
    "contacts.max": "https://max.ru/join/Evl2Mp0moqVwQAeBIPaY5ozOrE6rs83dO45_5SrqAvo",
    "contacts.map": "https://yandex.ru/maps/?text=Тамбов+ул+Бастионная+22АС2",
    "contacts.map2": "https://2gis.ru/tambov",
    "contacts.submit": "Оставить заявку на первое занятие",
    "chrome.brand": "СЛКС Тамбов",
    "chrome.logo": "/images/slks-logo-transparent.png",
    "chrome.cta": "Записаться",
    "chrome.nav_about": "О клубе",
    "chrome.nav_services": "Услуги",
    "chrome.nav_horses": "Лошади",
    "chrome.nav_trainers": "Тренеры",
    "chrome.nav_contacts": "Контакты",
    "chrome.nav_firstLesson": "Подготовка к визиту",
    "chrome.nav_reviews": "Отзывы",
    "chrome.nav_faq": "FAQ",
    "chrome.nav_booking": "Онлайн-запись",
    "chrome.footerServices": "Услуги клуба",
    "chrome.footerName": "КСК «Союз любителей конного спорта»",
    "chrome.copyright": "© КСК «СЛКС». Все права защищены.",
    "seo.title": "СЛКС Тамбов — верховая езда для детей и взрослых",
    "seo.description": "Бережное знакомство с лошадьми для детей и взрослых в Тамбове. Спокойный шаг, тренер рядом и бесплатный шлем. Попробуйте первое занятие в СЛКС.",
    "seo.ogTitle": "СЛКС Тамбов — верховая езда для детей и взрослых",
    "seo.ogDescription": "Первый шаг к лошадям — без страха и суеты. Спокойные лошади, внимательные тренеры и знакомство в вашем темпе.",
    "seo.ogImage": "/images/first-meeting-fallback.jpg",
    "seo.ogAlt": "Ребёнок знакомится со спокойной лошадью рядом с тренером"
  }
};

export const SITE_BUILTIN_IMAGES: string[] = [
  "/images/club-plan.png",
  "/images/first-meeting-fallback.jpg",
  "/images/first-meeting.jpg",
  "/images/hero-jump.jpg",
  "/images/hero-rider.webp",
  "/images/horse.jpg",
  "/images/rider-cutout.webp",
  "/images/slks-logo-transparent.png",
  "/images/slks-logo.webp"
];
