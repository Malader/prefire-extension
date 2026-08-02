import type { Message } from "../index";

/**
 * RU is the KEY SOURCE: keys are `keyof typeof ru`, and these values are the
 * fallback for any language missing a key. The values are transferred
 * BYTE-FOR-BYTE from the original code, and unit tests assert exact strings, so
 * do not "improve" the wording here.
 */
export const ru = {
  // ── common ──
  "common.close": "Закрыть",
  "common.settings": "Настройки",
  "common.retry": "Повторить",
  "common.loadError": "Ошибка загрузки",
  "common.profileBuilding": "Профиль собирается",

  // ── status pill ──
  "status.idle": "загрузка",
  "status.loading": "загрузка…",
  "status.maps": "карты…",
  "status.noConnection": "нет связи",
  "status.noData": "нет данных",
  "status.error": "ошибка",
  "status.building": "собирается",

  // ── overlay shell ──
  "shell.dockToLeft": "Переместить панель влево",
  "shell.dockToRight": "Переместить панель вправо",

  // ── maps / beta gate ──
  "maps.soonTip": "Эта карта появится позже, в бете доступен только Mirage",

  // ── aggression meter ──
  "agg.word.none": "нет данных",
  "agg.word.calm": "спокойный",
  "agg.word.mid": "умеренный",
  "agg.word.hot": "агрессивный",
  "agg.ariaNoData": "Opening-агрессия: нет данных",
  "agg.ariaValue": "Opening-агрессия {pct}%, {word} стиль",

  // ── level ring ──
  "level.aria": "FACEIT уровень {n}",

  // ── player card ──
  "card.stat.matches": "матчи",
  "card.stat.confidence": "увер.",
  "card.stat.na": "н/д",
  "card.stat.aggression": "агрессия",
  "card.stat.updated": "обновл.",
  "card.topZones": "Топ-зоны опенинга",
  "card.lowSample": {
    one: "Низкая выборка · профиль построен на {n} матче, рекомендуется минимум 20.",
    few: "Низкая выборка · профиль построен на {n} матчах, рекомендуется минимум 20.",
    many: "Низкая выборка · профиль построен на {n} матчах, рекомендуется минимум 20.",
    other: "Низкая выборка · профиль построен на {n} матчах, рекомендуется минимум 20.",
  },

  // ── backend profile warnings (humanised) ──
  "warn.limitedMatches": "Профиль построен на небольшом числе матчей",
  "warn.crossMap": "Использованы данные с других карт, точность ниже",
  "warn.oldMatches": "Большинство матчей в выборке давние",

  // ── profile status / progress ──
  "profile.progressBuilding": "Профиль: {used} из {window} матчей",
  "profile.pendingProcessing": {
    one: "ещё {n} матч в обработке",
    few: "ещё {n} матча в обработке",
    many: "ещё {n} матчей в обработке",
    other: "ещё {n} матчей в обработке",
  },

  // ── humanised errors ──
  "err.contextInvalidated": "Расширение обновилось, обнови страницу.",
  "err.disabled": "Расширение выключено в настройках.",
  "err.profileNotFound": "Профиль не найден.",
  "err.notFound": "Данные не найдены.",
  "err.tooManyRequests": "Слишком много запросов, попробуй чуть позже.",
  "err.serviceUnavailable": "Сервис недоступен, попробуй позже.",
  "err.fetchFailed": "Не удалось получить данные, попробуй позже.",
  "err.generic": "Что-то пошло не так, попробуй позже.",

  // ── controls (phase / side) ──
  "controls.phase": "Фаза",
  "controls.side": "Сторона",
  "controls.both": "Обе",
  "controls.bothShort": "ОБЕ",

  // ── teams ──
  "team.team1": "Команда 1",
  "team.team2": "Команда 2",
  "team.patternAggressive":
    "{count} из {total} игроков предпочитают агрессивный опенинг, жди раннего контакта",
  "team.patternTopOpener": "Самый агрессивный опенер: {name} ({pct}%)",
  // The badge label; CSS applies the capitalisation.
  "team.eloBadgeLabel": "Avg Elo",
  "team.eloTitle":
    "Средний ELO команды по видимым в лобби значениям: {known} из {total} игроков",

  "streak.winTitle": "Серия побед: {n}",
  "streak.lossTitle": "Серия поражений: {n}",

  // ── replay / tactical map ──
  "replay.tacticalMap": "Тактическая карта",
  "replay.matchesCount": {
    one: "{n} матч",
    few: "{n} матча",
    many: "{n} матчей",
    other: "{n} матча",
  },
  "replay.hide": "Скрыть",
  "replay.expand": "Развернуть",
  "replay.collapse": "Свернуть",
  "replay.expandAria": "Развернуть тактическую карту",
  "replay.collapseAria": "Свернуть тактическую карту",
  "replay.loadingTitle": "Загружаем демки и строим карту…",
  "replay.loadingBody": "Первый раз для игрока это занимает несколько секунд.",
  "replay.serviceUnavailableTitle": "Сервис недоступен",
  "replay.serviceUnavailableBody":
    "Не удалось подключиться к сервису Prefire. Проверь, что он запущен, или обратись в поддержку.",

  // ── room replay panel ──
  "panel.pickPlayerPrompt":
    "Выбери игрока выше, чтобы увидеть его <b>дефолт за T и CT</b> по последним 5 матчам.",
  "panel.chipTitle": "Показать дефолт {name} за T/CT (последние 5 матчей)",
  "panel.unsupportedNotice":
    "<b>{map}</b> пока не поддерживается.<br>Интерактивная карта в бете работает только на <b>Mirage</b>. Эту карту добавим позже.",

  // ── inline roster strip ──
  "inline.scoutTitle":
    "Opening-агрессия по нашим демкам (доля раундов с ранним контактом)",
  "inline.building": "собирается",
  "inline.buildingTitle": "Профиль собирается, демки ещё обрабатываются",
  "inline.noData": "нет данных",
  "inline.noDataTitle": "нет информации об игроке",
  "inline.confLabel": "матчи",
  "inline.confTitle":
    "Проанализировано матчей этого игрока на карте для оценки агрессии: {matches} из {window} рекомендуемых. Чем больше, тем надёжнее статистика",
  "inline.mapBtn": "Карта",
  "inline.mapBtnTitle":
    "Тактическая карта: как играет за CT/T и какие кидает гранаты (последние 5 матчей)",
  "inline.more": "Подробнее ›",
  "inline.moreTitle": "Открыть скаут-панель",
  // Stats cell labels are esports terms and are identical in both languages.
  "inline.statsTitle": "Последние {n} матчей FACEIT (5v5)",
  "inline.statsCaption": "Последние {n} матчей",
  "inline.stMatches": "Matches",
  "inline.stWinrate": "Win rate",
  "inline.stKills": "Kills",
  "inline.stKd": "K/D",
  "inline.stKr": "K/R",
  "inline.stAdr": "ADR",
  "inline.stRws": "RWS",
  "inline.stRating": "Rating",
  // ── the "FACEIT is rate-limiting this session" notice ──
  "limit.title": "FACEIT ограничивает вашу сессию",
  "limit.body":
    "«Action failed» значит, что FACEIT получил слишком много запросов от этой сессии. Так бывает, когда несколько расширений опрашивают FACEIT одновременно. Отключи другие FACEIT-расширения или выключи часть функций Prefire (например, статистику игроков в лобби) в настройках.",
  "limit.settings": "Настройки Prefire",
  "limit.close": "Закрыть",

  // ── "Have we met?" (card badge plus popover) ──
  // {name} and {pct} are substituted by the UI module itself, which receives
  // these strings as parameters.
  "hwm.ariaFor": "Совместные матчи с {name}",
  "hwm.with": "Вместе",
  "hwm.against": "Против",
  // The noun only: the number in the popover header is a separate element, a
  // monospaced figure next to an uppercase micro-label.
  "hwm.matchesNoun": {
    one: "матч",
    few: "матча",
    many: "матчей",
    other: "матча",
  },
  "hwm.winRate": "{pct}% побед",
  "hwm.now": "сейчас",
  "hwm.agoMin": "{n}м",
  "hwm.agoHour": "{n}ч",
  "hwm.agoDay": "{n}д",
  "hwm.agoWeek": "{n}нед",
  "hwm.agoMonth": "{n}мес",

  // ── room extras (connect-copy toast + map predictor) ──
  "room.connectToastTitle": "IP сервера скопирован",
  "room.connectToastSub": "Команда connect уже в буфере, вставь её в консоль CS2",
  "predict.killsCaption": "киллы",
  "predict.samples": {
    one: "{n} матч",
    few: "{n} матча",
    many: "{n} матчей",
    other: "{n} матча",
  },

  // ── room overlay ──
  "room.title": "Prefire скаут",
  "room.matchScout": "Скаут матча",
  "room.serviceDownHeatmaps":
    "Сервис Prefire недоступен, хитмапы не загрузятся. Попробуй позже.",
  "room.quickActions": "Быстрые действия",
  "room.openProfile": "Открыть профиль игрока",
  "room.teamHeat": "Хитмапа команды",
  "room.teamHeatWithMap": "Хитмапа команды · {map}",
  "room.teamPatterns": "{team} · паттерны команды",
  "room.teamPatternsEmpty": "Профили загружаются или данных пока нет.",
  "room.err.matchLoadTitle": "Не удалось загрузить матч",
  "room.err.matchNotFoundTitle": "Матч не найден",
  "room.err.matchNotFoundBody":
    "FACEIT не вернул данные по этому матчу. Попробуй обновить страницу.",
  "room.empty.pickPlayerTitle": "Выбери игрока",
  "room.empty.pickPlayerBody": "Кликни на чип игрока выше.",
  "room.empty.noPlayerInfo": "Нет информации об игроке: {name}",
  "room.empty.notEnoughMatches": "Недостаточно матчей на {map} для профиля.",
  "room.empty.serviceOrNoMap": "Сервис недоступен или карта не выбрана.",
  "room.heat.pickPlayer": "Выбери игрока выше.",
  "room.heat.loading": "Профиль загружается…",
  "room.heat.noData": "Нет данных для хитмапы.",
  "room.heat.building": "Профиль собирается…",
  "room.heat.noPhaseData": "Нет {phase}-данных за {side} на этой карте.",

  // ── profile overlay ──
  "profile.err.faceitLoad": "Не удалось получить данные FACEIT",
  "profile.err.playerNotFoundTitle": "Игрок не найден",
  "profile.err.playerNotFoundBody": "FACEIT не нашёл игрока с этим ником.",
  "profile.err.serviceTitle": "Сервис Prefire недоступен",
  "profile.err.loadFailedTitle": "Не удалось загрузить",
  "profile.pickMapTitle": "Выбери карту",
  "profile.pickMapBody": "Кликни на карту выше, чтобы загрузить профиль игрока для неё.",
  "profile.otherSideSuffix": " (другая сторона)",
  "profile.noMapDataTitle": "Нет данных по этой карте",
  "profile.noMapDataBody":
    "Игрок ещё не сыграл достаточно матчей на {map} для построения профиля. Минимум 5 матчей (окно: последние 30).",

  // ── profile chip ──
  "chip.label": "Prefire: открыть скаут-панель игрока {name}",

  // ── auto-accept prompt ──
  "autoAccept.ariaLabel": "Авто-принятие матча",
  "autoAccept.matchFound": "Матч найден",
  "autoAccept.acceptingIn": "Принимаю через {n} с…",
  "autoAccept.cancel": "Отменить",
  "autoAccept.accepted": "Матч принят",
  "autoAccept.cancelled": "Отменено",
  "autoAccept.automatic": "Автоматически",
  "autoAccept.notAccepted": "Матч не принят",

  // ── launcher / settings drawer ──
  "launcher.settingsTitle": "Настройки Prefire",

  // ── options page ──
  "options.pageTitle": "Настройки Prefire",
  "options.rail.extension": "Расширение",
  "options.rail.matchmaking": "Матчмейкинг",
  "options.rail.general": "Общие",
  "options.rail.profile": "Профиль игрока",
  "options.rail.match": "Комната матча",
  "options.rail.account": "Аккаунт",
  "options.rail.help": "Помощь",
  "options.social.site": "Сайт Prefire",
  "options.social.telegram": "Наш Telegram",
  "options.social.github": "Исходный код на GitHub",
  "options.social.discord": "Наш Discord",
  "options.social.discordSoon": "Discord (скоро)",
  "options.master.title": "Расширение включено",
  "options.master.desc":
    "Главный выключатель Prefire. Пока выключен, на FACEIT ничего не показывается и не грузится.",
  "options.mm.h": "Авто-принятие матча",
  "options.mm.note": "Работает на любой странице FACEIT, пока ты в очереди.",
  "options.mm.autoAcceptTitle": "Автопринятие матча",
  "options.mm.autoAcceptDesc":
    "Как только найдётся матч, сам нажмёт «Готов». На любой вкладке FACEIT.",
  "options.mm.delayTitle": "Задержка перед принятием",
  "options.mm.delayDesc":
    "Сколько ждать после «Матч найден», прежде чем нажать «Готов». Пока идёт отсчёт, приём можно отменить. «Сразу» жмёт без окна отмены.",
  "options.mm.caution":
    "Матч примется, даже когда ты отошёл от компа. Если тебя нет рядом, лучше выключи.",
  "options.general.hideAdsTitle": "Скрывать рекламу FACEIT",
  "options.general.hideAdsDesc":
    "Прячет баннеры «Go premium» и другую рекламу FACEIT на всех страницах, включая матчмейкинг и комнату матча.",
  "options.profile.h": "Оверлей профиля игрока",
  "options.profile.enableTitle": "Оверлей на странице игрока",
  "options.profile.enableDesc":
    "Открывает аналитику справа, когда заходишь на страницу игрока (<code>faceit.com/players/…</code>).",
  "options.profile.defaultStateTitle": "Вид по умолчанию",
  "options.profile.defaultStateDesc": "Открывать полной панелью или начинать с мини-чипа",
  "options.profile.stateSidebar": "Панель",
  "options.profile.stateChip": "Мини-чип",
  "options.profile.stateHidden": "Скрыто",
  "options.profile.defaultSideTitle": "Сторона по умолчанию",
  "options.profile.defaultSideDesc": "Какую сторону показывать первой на хитмапе",
  "options.match.h": "Скаут команды в комнате",
  "options.match.autoShowTitle": "Автопоказ скаута в комнате матча",
  "options.match.autoShowDesc":
    "Показывает скаут команды сам, как только откроешь комнату матча.",
  "options.match.statsTitle": "Статистика игроков в лобби",
  "options.match.statsDesc":
    "Строка по каждому игроку: матчи, винрейт, килы, K/D, K/R, ADR, RWS и рейтинг за последние 30 матчей FACEIT.",
  "options.match.metTitle": "«Мы встречались?»",
  "options.match.metDesc":
    "Показывает, играли ли вы раньше вместе или друг против друга, по последним матчам обоих.",
  "options.match.teamEloTitle": "Средний ELO команд",
  "options.match.teamEloDesc":
    "Бейдж со средним ELO и уровнем каждой команды у её названия в шапке комнаты.",
  "options.match.copyIpTitle": "Авто-копирование IP сервера",
  "options.match.copyIpDesc":
    "Как только сервер матча готов, команда connect попадает в буфер обмена, останется вставить её в консоль CS2.",
  "options.match.flagTitle": "Флаг региона",
  "options.match.flagDesc":
    "Флажок страны игрока перед его ником на карточке в лобби.",
  "options.match.predictTitle": "Предикт карт",
  "options.match.predictDesc":
    "Оценка преимущества команды по карте на основе последних 30 матчей каждого игрока.",
  "options.match.pickerTitle": "Быстрый пикер позиций",
  "options.match.pickerDesc":
    "Отправлять сохранённое сообщение в командный чат после выбора карты.",
  "options.match.pickerMapsTitle": "Сообщения по картам",
  "options.match.pickerMapsDesc":
    "Оставь карту пустой, чтобы пропустить её. Сообщение отправляется один раз за матч.",
  "options.match.pickerMsgPlaceholder": "Сообщение",
  "options.help.h": "Помощь и о расширении",
  "options.help.title": "Prefire, скаутинг-оверлей",
  "options.help.desc":
    "Разбор соперников прямо поверх faceit.com: как играют в агрессию, где держат позиции, хитмапы и тактическая карта. Всё ещё до начала матча.",
  "options.help.privacy": "Политика конфиденциальности",
  "options.help.version": "версия {v}",
  "options.language.title": "Язык",
  "options.language.desc": "Язык интерфейса Prefire. По умолчанию берётся из языка браузера.",
  "options.delay.now": "Сразу",
  "options.delay.sec": "{n} сек",
} satisfies Record<string, Message>;
