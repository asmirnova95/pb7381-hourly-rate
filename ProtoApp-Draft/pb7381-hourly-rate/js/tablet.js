/* ============================================================
   PB-7381 · ПЛАНШЕТ 1024×768: карточка услуги «Бильярд»,
   вкладка «Повременная тарификация».

   Отличие от веб-версии (js/web.js) — только каркас:
     • шапка кадра 64: заголовок услуги;
     • настройки времени убраны из постоянной правой колонки в панель
       справа (drawer): вход — кнопка «Настройки» в строке над сеткой
       (рядом с тумблером «Включена» и выбором ресторана), выход —
       «Готово», затемнение и Esc (крестика нет — правило владельца
       для шторок и панелей); в панели те же контролы, что в веб-карточке
       «Настройки»: два селекта, «Округлять время до» и «Минимальное время»;
     • сетка прокручивается внутри карточки (подвал кадра прибит);
     • под сеткой — полоса выделения: сводка, чипы тарифов, «Сбросить».

   Логика та же, что в вебе: выделение «день-час» (тап, протяжка,
   столбец дня, строка часа), применение тарифа чипом со снэкбаром
   и «Отменить», фейковое сохранение со снэкбаром.

   Зависит от js/core.js (PB7381_DATA → PB7381_SCHED → PB7381_SEL).

   DOM-контракт: #tb-frame, #tb-tabs, #tb-enabled, #tb-enabled-title,
   #tb-rest-btn, #tb-rest-name, #tb-rest-menu, #tb-board, #tb-sel,
   #tb-tariffs, #tb-reset, #tb-open-settings, #tb-scrim, #tb-drawer,
   #tb-drawer-done, #tb-mode, #tb-mode-menu, #tb-price, #tb-price-menu,
   #tb-rounding-hours/-minutes, #tb-mintime-on, #tb-mintime-fields,
   #tb-mintime-hours/-minutes, #tb-cancel, #tb-save, #tb-save-label,
   #tb-save-close, #tb-snackbar.
   ============================================================ */

window.PB7381_TABLET = (function () {
  'use strict';

  var D = window.PB7381_DATA;
  var S = window.PB7381_SCHED;
  var SEL = window.PB7381_SEL;

  var DAYS = 7;
  var HOURS = 24;

  var el = {};
  var state = { saving: false };
  /* настройки на момент загрузки и последнего сохранения: к этому снимку
     возвращает «Закрыть» в подвале кадра (аналог «Отмены» в вебе) */
  var savedSettings = null;

  var drag = null;
  var snackTimer = null;
  var lastFocused = null;

  var ICON = {
    info: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 7h2v2h-2zm0 4h2v6h-2zm1-9a10 10 0 1 0 0 20 10 10 0 0 0 0-20z"/></svg>'
  };

  /* ── Утилиты ────────────────────────────────────────────── */
  function byId(id) { return document.getElementById(id); }

  function esc(value) {
    return String(value).replace(/[&<>"]/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch];
    });
  }

  function plural(n, forms) {
    var abs = Math.abs(n) % 100;
    var last = abs % 10;
    if (abs > 10 && abs < 20) { return forms[2]; }
    if (last > 1 && last < 5) { return forms[1]; }
    if (last === 1) { return forms[0]; }
    return forms[2];
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  /* «ч:мм» из настроек → строка «чч:мм» */
  function hhmm(hours, minutes) { return pad(hours) + ':' + pad(minutes); }

  /* Строка «чч:мм» → {hours, minutes}; мусор и выход за границы обрезаем */
  function parseHHMM(text, fallback) {
    var m = /^(\d{1,2}):(\d{1,2})$/.exec(String(text).trim());
    if (!m) { return fallback; }
    var h = Math.min(Math.max(parseInt(m[1], 10), 0), 23);
    var mi = Math.min(Math.max(parseInt(m[2], 10), 0), 59);
    return { hours: h, minutes: mi };
  }

  /* ── Таблица расписания ──────────────────────────────────── */
  /* Цена подписью — «100,00 ₽»: тот же формат, что в сводке и чипах,
     единицы измерения не дописываем (заказчик 13.11.2026). */
  function cellPrice(tariffId) {
    return S.formatPrice(S.priceOf(tariffId));
  }

  /* Ячейка: цена (12 / regular / Text primary) сверху, название тарифа
     (Caption S 8/10 / Text secondary) снизу — каждая строка одна,
     с многоточием (заказчик 14.11.2026). */
  function cellHtml(day, hour) {
    var key = S.makeKey(day, hour);
    var tariff = S.tariff(S.get(day, hour));
    var on = SEL.has(key);
    var price = cellPrice(tariff.id);
    return '<button type="button" class="tb-cell' + (on ? ' tb-cell--on' : '') + '"' +
      ' data-key="' + key + '" aria-pressed="' + on + '"' +
      ' aria-label="' + esc(D.DAYS_LONG[day] + ', ' + S.timeRange(hour) + ', ' +
        tariff.name + ', ' + price) + '"' +
      ' style="--tb-cell-bg: var(' + tariff.colorVar + ');' +
        ' --tb-cell-ink: var(' + tariff.inkVar + ')">' +
      '<span class="tb-cell__price">' + esc(price) + '</span>' +
      '<span class="tb-cell__name">' + esc(tariff.name) + '</span>' +
    '</button>';
  }

  /* Шапка дней и колонка часов — такие же переключатели: день выделяет
     весь столбец, время — весь час во всех семи днях */
  function gridHtml() {
    var head = '<div class="tb-grid__corner" aria-hidden="true"></div>';
    head += D.DAYS_SHORT.map(function (label, day) {
      var full = SEL.isDayFull(day);
      return '<button type="button" class="tb-grid__day' + (full ? ' tb-grid__day--on' : '') + '"' +
        ' data-daycol="' + day + '" aria-pressed="' + full + '"' +
        ' aria-label="' + esc(D.DAYS_LONG[day] + ' — выделить весь день') + '">' + label + '</button>';
    }).join('');

    var rows = '';
    for (var h = 0; h < HOURS; h++) {
      var hourFull = SEL.isHourFull(h);
      /* подпись часа — интервал двумя строками: начало над концом
         («00:00» / «01:00», заказчик 12.11.2026); по центру колонки */
      rows += '<button type="button" class="tb-grid__time' + (hourFull ? ' tb-grid__time--on' : '') + '"' +
        ' data-hourrow="' + h + '" aria-pressed="' + hourFull + '"' +
        ' aria-label="' + esc('Все дни, ' + S.timeRange(h) + ' — выделить час') + '">' +
        '<span class="tb-grid__time-first">' + esc(S.hourLabel(h)) + ':00</span>' +
        '<span class="tb-grid__time-second">' + esc(S.hourLabel(h + 1)) + ':00</span>' +
      '</button>';
      for (var d = 0; d < DAYS; d++) { rows += cellHtml(d, h); }
    }

    return '<div class="tb-grid" role="group" aria-label="Расписание 7 дней на 24 часа">' + head + rows + '</div>';
  }

  /* Выключенное состояние рисует не сетка, а подпись под тумблером
     (body.tb-off, css/tablet.css), поэтому в доске всегда расписание. */
  function renderBoard() {
    if (!el.board) { return; }
    el.board.innerHTML = gridHtml();
    syncSelection();
  }

  /* ── Сводка выделения и список тарифов ───────────────────── */
  function summaryLines(keys) {
    var n = keys.length;
    var first = S.parseKey(keys[0]);
    var last = S.parseKey(keys[n - 1]);
    var line1;
    if (n === 1) {
      /* только день: интервал идёт второй строкой (timeRange), иначе
         «Пн, 00:00-01:00» дублировался бы дважды */
      line1 = D.DAYS_SHORT[first.day];
    } else if (n === 168) {
      line1 = 'Все интервалы · ' + n;
    } else if (first.day === last.day) {
      line1 = n + ' ' + plural(n, ['интервал', 'интервала', 'интервалов']) + ' · ' +
        D.DAYS_SHORT[first.day];
    } else {
      line1 = n + ' ' + plural(n, ['интервал', 'интервала', 'интервалов']) + ' · ' +
        D.DAYS_SHORT[first.day] + '–' + D.DAYS_SHORT[last.day];
    }
    /* интервал — «01:00-02:00»: дефис, а не тире (заказчик 13.11.2026) */
    var line2 = S.hourLabel(first.hour) + ':00-' + S.hourLabel(last.hour + 1) + ':00';
    return [line1, line2];
  }

  function selectionHtml() {
    var keys = SEL.list();
    if (!keys.length) {
      return '<span class="tb-summary__line">Выделите интервалы, чтобы изменить тариф</span>';
    }
    var lines = summaryLines(keys);
    return '<span class="tb-summary__line tb-summary__line--strong">' + esc(lines[0]) + '</span>' +
      '<span class="tb-summary__line">' + esc(lines[1]) + '</span>';
  }

  /* Тарифы в полосе — чипы Chips ДС (Size M / Filled): фон чипа — цвет
     тарифа (тот же colorVar, что заливка ячейки), слева название, справа
     цена, точки нет (заказчик 12.11.2026). Чип применённого тарифа
     дополнительно получает контур акцента 1 px: видно, какой тариф стоит
     во всех выделенных интервалах. */
  function tariffChipsHtml() {
    var uniform = null;
    var keys = SEL.list();
    if (keys.length) {
      var first = S.parseKey(keys[0]);
      var base = S.get(first.day, first.hour);
      uniform = keys.every(function (key) {
        var p = S.parseKey(key);
        return S.get(p.day, p.hour) === base;
      }) ? base : null;
    }
    return D.TARIFFS.map(function (tariff) {
      var on = uniform === tariff.id;
      return '<button type="button" class="ds-chips ds-chips--filled tb-chip' +
          (on ? ' tb-chip--on' : '') + '"' +
        ' data-tariff="' + tariff.id + '" aria-pressed="' + on + '"' +
        ' style="--tb-chip-bg: var(' + tariff.colorVar + ');' +
          ' --tb-chip-ink: var(' + tariff.inkVar + ')">' +
        '<span class="ds-chips__chip-container">' +
          '<span class="ds-chips__chip-text">' + esc(tariff.name) + '</span>' +
          '<span class="ds-chips__chip-text tb-chip__price">' + esc(cellPrice(tariff.id)) + '</span>' +
        '</span>' +
      '</button>';
    }).join('');
  }

  /* Тарифы видны только при выделении (заказчик 13.11.2026): без
     выделения в полосе остаётся одна подсказка сводки. */
  function renderTariffs() {
    if (!el.tariffs) { return; }
    var empty = !SEL.size();
    var appeared = !empty && el.tariffs.hidden;
    /* перерисовка идёт на каждое изменение выделения (в том числе на
       протяжке): без переноса scrollLeft строка чипов возвращалась бы
       в начало, и дотянуться до дальнего тарифа было бы нельзя */
    var keep = el.tariffs.scrollLeft;
    el.tariffs.hidden = empty;
    el.tariffs.innerHTML = empty ? '' : tariffChipsHtml();
    el.tariffs.scrollLeft = empty ? 0 : keep;
    /* Первый показ полосы: элемент только что сняли с `hidden`, и
       метрики раскладки в этом же тике могут быть ещё нулевыми —
       поэтому прокрутку и «применённый чип» доводим и в следующем кадре. */
    if (appeared) { revealAppliedChip(); }
    syncRatesScroll();
    window.requestAnimationFrame(function () {
      if (appeared) { revealAppliedChip(); }
      syncRatesScroll();
    });
  }

  /* ── Прокрутка полосы тарифов ────────────────────────────────
     Чипы — однотипные элементы, поэтому при переполнении строка
     листается (свайп на планшете родной), а не прячет часть чипов.
     Полоса прокрутки скрыта, её роль играют гаснущие края
     (`--more-left` / `--more-right`) и курсор-«лапка», который
     появляется только когда строку действительно есть куда тянуть. */
  function syncRatesScroll() {
    var box = el.tariffs;
    if (!box || box.hidden) { return; }
    var max = box.scrollWidth - box.clientWidth;
    var more = max > 1;
    box.classList.toggle('tb-rates__chips--scroll', more);
    box.classList.toggle('tb-rates__chips--more-left', more && box.scrollLeft > 1);
    box.classList.toggle('tb-rates__chips--more-right', more && box.scrollLeft < max - 1);
  }

  /* Применённый тариф показываем целиком, когда полоса только появилась:
     на узком кадре третий чип иначе остаётся за краем. */
  function revealAppliedChip() {
    var box = el.tariffs;
    if (!box || box.hidden) { return; }
    var chip = box.querySelector('.tb-chip--on');
    if (!chip) { return; }
    var c = chip.getBoundingClientRect();
    var b = box.getBoundingClientRect();
    var pad = parseFloat(getComputedStyle(box).paddingRight) || 0;
    if (c.left < b.left) {
      box.scrollLeft -= b.left - c.left;
    } else if (c.right > b.right - pad) {
      box.scrollLeft += c.right - (b.right - pad);
    }
  }

  /* Мышь не умеет инерционный свайп: строку тянем за «лапку».
     Протяжка двигает scrollLeft; после неё клик по чипу не применяет
     тариф (иначе прокрутка заканчивалась бы случайной сменой тарифа). */
  var chipDrag = null;

  function bindRatesScroll() {
    var box = el.tariffs;
    if (!box) { return; }

    box.addEventListener('scroll', function () {
      window.requestAnimationFrame(syncRatesScroll);
    });

    box.addEventListener('pointerdown', function (event) {
      if (event.pointerType !== 'mouse' || event.button !== 0) { return; }
      if (box.scrollWidth - box.clientWidth <= 1) { return; }
      chipDrag = { id: event.pointerId, x: event.clientX, from: box.scrollLeft };
    });

    box.addEventListener('pointermove', function (event) {
      if (!chipDrag || event.pointerId !== chipDrag.id) { return; }
      var dx = event.clientX - chipDrag.x;
      if (!chipDrag.moved && Math.abs(dx) < 4) { return; }   /* это клик, не протяжка */
      chipDrag.moved = true;
      box.classList.add('tb-rates__chips--drag');
      box.scrollLeft = chipDrag.from - dx;
      if (event.cancelable) { event.preventDefault(); }
    });

    function endDrag(event) {
      if (!chipDrag || (event && event.pointerId !== chipDrag.id)) { return; }
      var moved = chipDrag.moved;
      chipDrag = null;
      box.classList.remove('tb-rates__chips--drag');
      if (!moved) { return; }
      /* гасим ровно один клик — тот, что следует за протяжкой */
      box.addEventListener('click', function stop(ev) {
        box.removeEventListener('click', stop, true);
        ev.stopPropagation();
        ev.preventDefault();
      }, true);
      syncRatesScroll();
    }
    box.addEventListener('pointerup', endDrag);
    box.addEventListener('pointercancel', endDrag);
    box.addEventListener('pointerleave', endDrag);

    /* Колесо над строкой листает её по горизонтали: страница кадра
       не прокручивается, конфликта нет */
    box.addEventListener('wheel', function (event) {
      if (box.scrollWidth - box.clientWidth <= 1) { return; }
      var delta = Math.abs(event.deltaX) > Math.abs(event.deltaY)
        ? event.deltaX : event.deltaY;
      if (!delta) { return; }
      box.scrollLeft += delta;
      event.preventDefault();
    }, { passive: false });
  }

  /* «Сбросить» показывается только при выделении (заказчик 13.11.2026) */
  function syncReset() {
    if (!el.reset) { return; }
    var off = !SEL.size();
    el.reset.hidden = off;
    el.reset.disabled = off;
    el.reset.classList.toggle('ds-btn--disabled', off);
  }

  function renderSelection() {
    if (el.sel) { el.sel.innerHTML = selectionHtml(); }
    renderTariffs();
    syncReset();
  }

  /* Подсветка без перерисовки: прокрутка сетки не сбрасывается */
  function syncSelection() {
    if (!el.board) { return; }
    var cells = el.board.querySelectorAll('[data-key]');
    for (var i = 0; i < cells.length; i++) {
      var on = SEL.has(cells[i].getAttribute('data-key'));
      cells[i].classList.toggle('tb-cell--on', on);
      cells[i].setAttribute('aria-pressed', String(on));
    }
    var days = el.board.querySelectorAll('[data-daycol]');
    for (var j = 0; j < days.length; j++) {
      var full = SEL.isDayFull(Number(days[j].getAttribute('data-daycol')));
      days[j].classList.toggle('tb-grid__day--on', full);
      days[j].setAttribute('aria-pressed', String(full));
    }
    var hours = el.board.querySelectorAll('[data-hourrow]');
    for (var k = 0; k < hours.length; k++) {
      var hourFull = SEL.isHourFull(Number(hours[k].getAttribute('data-hourrow')));
      hours[k].classList.toggle('tb-grid__time--on', hourFull);
      hours[k].setAttribute('aria-pressed', String(hourFull));
    }
    renderSelection();
  }

  /* ── Применение тарифа ───────────────────────────────────── */
  function appliedText(name, keys) {
    var n = keys.length;
    if (n === 1) {
      var one = S.parseKey(keys[0]);
      return 'Тариф «' + name + '» применён: ' + D.DAYS_SHORT[one.day] + ', ' + S.timeRange(one.hour);
    }
    return 'Тариф «' + name + '» применён: ' + n + ' ' +
      plural(n, ['интервал', 'интервала', 'интервалов']);
  }

  function applyTariff(id) {
    var keys = SEL.list();
    if (!keys.length) {
      /* список тарифов без выделения скрыт, поэтому подсказываем, к чему
         тариф можно применить */
      showSnack('Выделите интервалы в расписании — тариф применится к ним', '', null, 3500);
      return;
    }
    var before = S.snapshot();
    keys.forEach(function (key) {
      var point = S.parseKey(key);
      S.set(point.day, point.hour, id);
    });
    /* выделение после применения тарифа сбрасывается (заказчик 12.11.2026):
       тариф применён — интервалы больше не «в работе» */
    SEL.clear();
    renderBoard();
    var tariff = S.tariff(id);
    showSnack(appliedText(tariff.name, keys), 'Отменить', function () {
      S.restore(before);
      renderBoard();
    }, 6000);
  }

  /* ── Снэкбар ────────────────────────────────────────────── */
  function hideSnack() {
    clearTimeout(snackTimer);
    if (!el.snackbar) { return; }
    el.snackbar.hidden = true;
    el.snackbar.innerHTML = '';
  }

  /* Снэкбар ДС (single / dark) — по центру экрана, 32 от нижнего края
     (положение задаёт обёртка .tb-snackbar в css/tablet.css) */
  function showSnack(text, actionText, onAction, duration) {
    if (!el.snackbar) { return; }
    clearTimeout(snackTimer);
    el.snackbar.hidden = false;
    el.snackbar.innerHTML = '<div class="ds-snackbar ds-snackbar--single ds-snackbar--dark">' +
        '<div class="ds-snackbar__body">' +
          '<span class="ds-snackbar__icon">' + ICON.info + '</span>' +
          '<span class="ds-snackbar__label">' + esc(text) + '</span>' +
          (actionText
            ? '<span class="ds-snackbar__content">' +
              '<button type="button" class="ds-btn ds-btn--s ds-btn--neutral ds-btn--text"' +
              ' data-snack-action><span class="ds-btn__label">' + esc(actionText) + '</span></button>' +
              '</span>'
            : '') +
        '</div>' +
      '</div>';
    var action = el.snackbar.querySelector('[data-snack-action]');
    if (action && onAction) {
      action.addEventListener('click', function () {
        hideSnack();
        onAction();
      });
    }
    snackTimer = setTimeout(hideSnack, duration || 4000);
  }

  /* ── Панель настроек справа (drawer) ──────────────────────
     Своего компонента панели в ДС нет (пробел ДС, как в variant-1/2):
     панель собрана на токенах, затемнение — Backdrop ДС. Панель и
     затемнение живут внутри кадра 1024×768, поэтому absolute, а не fixed.
     Контролы внутри — те же, что в веб-версии в карточке «Настройки». */
  function isDrawerOpen() { return !!(el.drawer && !el.drawer.hidden); }

  function openDrawer() {
    if (!el.drawer || !el.scrim) { return; }
    closeMenus();
    lastFocused = document.activeElement;
    el.scrim.hidden = false;
    el.drawer.hidden = false;
    if (el.openSettings) { el.openSettings.setAttribute('aria-expanded', 'true'); }
    syncSettings();
    if (el.drawerDone) { el.drawerDone.focus(); }
  }

  /* Закрытие панели сохраняет правки настроек: «Готово», затемнение и Esc —
     это подтверждение, а откат делает «Закрыть» в подвале кадра. Крестика
     в панели нет: правило владельца для шторок и панелей (25.09.2026,
     повторено 11.11.2026). Выделение интервалов панель НЕ снимает
     (§3.1, §4.2: выделение живёт до явного действия). */
  function closeDrawer() {
    if (!el.drawer || !el.scrim) { return; }
    readSettings();
    hideDrawer();
  }

  /* Спрятать панель без чтения полей — для отката правок */
  function hideDrawer() {
    if (!el.drawer || !el.scrim) { return; }
    closeMenus();
    el.scrim.hidden = true;
    el.drawer.hidden = true;
    if (el.openSettings) { el.openSettings.setAttribute('aria-expanded', 'false'); }
    if (lastFocused && lastFocused.focus) { lastFocused.focus(); }
    lastFocused = null;
  }

  function closeMenus() {
    if (isRestOpen()) { closeRest(); }
    if (isModeOpen()) { closeMode(); }
    if (isPriceOpen()) { closePrice(); }
  }

  /* ── Ресторан: дропдаун на Menu item ─────────────────────── */
  function renderRestMenu() {
    el.restMenu.innerHTML = D.RESTAURANT.list.map(function (name) {
      var on = name === D.RESTAURANT.current;
      return '<button type="button" class="ds-menu-item" data-restaurant="' + esc(name) + '"' +
        ' role="menuitemradio" aria-checked="' + on + '">' +
        '<span class="ds-menu-item__content">' +
          '<span class="ds-menu-item__label">' + esc(name) + '</span>' +
        '</span>' +
        '<span class="ds-menu-item__element-right">' +
          '<span class="ds-menu-item__icon tb-menu__check"' + (on ? '' : ' hidden') + '>' +
            '<span class="material-icons" aria-hidden="true">check</span>' +
          '</span>' +
        '</span>' +
      '</button>';
    }).join('');
  }

  function syncRest() {
    if (el.restName) { el.restName.textContent = D.RESTAURANT.current; }
    el.restBtn.setAttribute('aria-label', 'Ресторан: ' + D.RESTAURANT.current + '. Изменить');
  }

  function isRestOpen() { return !!(el.restMenu && !el.restMenu.hidden); }

  function openRest() {
    el.restMenu.hidden = false;
    el.restBtn.setAttribute('aria-expanded', 'true');
  }

  function closeRest() {
    el.restMenu.hidden = true;
    el.restBtn.setAttribute('aria-expanded', 'false');
  }

  /* ── Режим тарификации: селект в панели настроек ─────────── */
  var MODES = [
    { value: 'absolute', label: 'По абсолютному времени' },
    { value: 'relative', label: 'По времени относительно запуска' }
  ];

  /* Галки `check` у выбранного пункта нет (заказчик 13.11.2026): выбор
     виден в самом поле селекта. В меню ресторана галка остаётся —
     это единственный выбор в списке. */
  function renderModeMenu() {
    el.modeMenu.innerHTML = MODES.map(function (mode) {
      var on = D.SERVICE.mode === mode.value;
      return '<button type="button" class="ds-menu-item" data-mode="' + mode.value + '"' +
        ' role="option" aria-selected="' + on + '">' +
        '<span class="ds-menu-item__content">' +
          '<span class="ds-menu-item__label">' + esc(mode.label) + '</span>' +
        '</span>' +
      '</button>';
    }).join('');
  }

  function isModeOpen() { return !!(el.modeMenu && !el.modeMenu.hidden); }

  function openMode() {
    renderModeMenu();
    el.modeMenu.hidden = false;
    el.mode.setAttribute('aria-expanded', 'true');
  }

  function closeMode() {
    el.modeMenu.hidden = true;
    el.mode.setAttribute('aria-expanded', 'false');
  }

  /* ── Режим отображения цены: второй селект панели ──────────
     Подписи — как в макете: «Цена за час» / «Цена за минуту» */
  var PRICES = [
    { value: 'hour', label: 'Цена за час' },
    { value: 'minute', label: 'Цена за минуту' }
  ];

  function priceLabel(value) {
    for (var i = 0; i < PRICES.length; i++) {
      if (PRICES[i].value === value) { return PRICES[i].label; }
    }
    return PRICES[0].label;
  }

  function renderPriceMenu() {
    el.priceMenu.innerHTML = PRICES.map(function (price) {
      var on = D.SERVICE.priceDisplay === price.value;
      return '<button type="button" class="ds-menu-item" data-price="' + price.value + '"' +
        ' role="option" aria-selected="' + on + '">' +
        '<span class="ds-menu-item__content">' +
          '<span class="ds-menu-item__label">' + esc(price.label) + '</span>' +
        '</span>' +
      '</button>';
    }).join('');
  }

  function isPriceOpen() { return !!(el.priceMenu && !el.priceMenu.hidden); }

  function openPrice() {
    renderPriceMenu();
    el.priceMenu.hidden = false;
    el.price.setAttribute('aria-expanded', 'true');
  }

  function closePrice() {
    el.priceMenu.hidden = true;
    el.price.setAttribute('aria-expanded', 'false');
  }

  /* ── Настройки: значения модели → контролы панели ───────────
     В вебе и макете каждое время — пара полей: «Часы» и «Минуты»
     (Figma «Настройки»), поэтому в модели часы и минуты раскладываем
     по отдельным Input ДС. */
  function syncSettings() {
    var modeLabel = D.SERVICE.mode === 'relative'
      ? 'По времени относительно запуска'
      : 'По абсолютному времени';
    var modeNode = el.mode.querySelector('[data-value="mode"]');
    if (modeNode) { modeNode.textContent = modeLabel; }

    var priceNode = el.price ? el.price.querySelector('[data-value="price"]') : null;
    if (priceNode) { priceNode.textContent = priceLabel(D.SERVICE.priceDisplay); }

    var round = parseHHMM(D.SERVICE.rounding, { hours: 0, minutes: 1 });
    el.roundingHours.value = pad(round.hours);
    el.roundingMinutes.value = pad(round.minutes);

    el.minTimeOn.checked = !!D.SERVICE.minTime.on;
    el.minTimeHours.value = pad(D.SERVICE.minTime.hours);
    el.minTimeMinutes.value = pad(D.SERVICE.minTime.minutes);
    syncMinTimeFields();
  }

  /* Поля «Минимальное время» появляются только при включённом тумблере
     (заказчик 12.11.2026): пока он снят, блока полей нет в раскладке. */
  function syncMinTimeFields() {
    var on = !!(el.minTimeOn && el.minTimeOn.checked);
    if (!el.minTimeFields) { return; }
    el.minTimeFields.hidden = !on;
  }

  /* ── Тумблер «Включена» ─────────────────────────────────────
     Выключенное состояние — тумблер «Выключена» и подпись под ним:
     класс body.tb-off прячет ресторан, сетку и полосу выделения,
     подпись .tb-offnote показывает (css/tablet.css). */
  function syncEnabledUi() {
    var on = !!D.SERVICE.enabled;
    el.enabled.checked = on;
    if (el.enabledTitle) { el.enabledTitle.textContent = on ? 'Включена' : 'Выключена'; }
    document.body.classList.toggle('tb-off', !on);
  }

  /* Снимок настроек: к нему возвращает «Закрыть» в подвале кадра. */
  function settingsSnapshot() {
    return {
      mode: D.SERVICE.mode,
      priceDisplay: D.SERVICE.priceDisplay,
      rounding: D.SERVICE.rounding,
      minTime: {
        on: D.SERVICE.minTime.on,
        hours: D.SERVICE.minTime.hours,
        minutes: D.SERVICE.minTime.minutes
      }
    };
  }

  /* «Закрыть» в подвале кадра — откат правок к последнему сохранению
     (в вебе это «Отмена»): настройки, выделение и снэкбар сбрасываются. */
  function cancelEdits() {
    if (savedSettings) {
      D.SERVICE.mode = savedSettings.mode;
      D.SERVICE.priceDisplay = savedSettings.priceDisplay;
      D.SERVICE.rounding = savedSettings.rounding;
      D.SERVICE.minTime = {
        on: savedSettings.minTime.on,
        hours: savedSettings.minTime.hours,
        minutes: savedSettings.minTime.minutes
      };
      syncSettings();
      renderBoard();
    }
    closeMenus();
    hideSnack();
    if (isDrawerOpen()) { hideDrawer(); }
    SEL.clear();
  }

  /* Демо-ошибка сохранения: ?save=error в адресе страницы */
  function saveWillFail() {
    return new URLSearchParams(window.location.search).get('save') === 'error';
  }

  /* Фейковое сохранение (`after` — что сделать после успеха):
     «Сохранить и закрыть» на планшете закрывает панель настроек —
     самой карточки услуги здесь нет, она и есть кадр. */
  function save(after) {
    if (state.saving) { return; }
    readSettings();
    state.saving = true;
    el.saveBtn.disabled = true;
    el.saveBtn.classList.add('ds-btn--disabled');
    el.saveLabel.textContent = 'Сохранение…';
    window.setTimeout(function () {
      state.saving = false;
      el.saveBtn.disabled = false;
      el.saveBtn.classList.remove('ds-btn--disabled');
      el.saveLabel.textContent = 'Сохранить';
      if (saveWillFail()) {
        showSnack(D.TEXTS.saveError, 'Повторить', function () { save(after); }, 6000);
        return;
      }
      savedSettings = settingsSnapshot();   /* к этому снимку возвращает «Закрыть» */
      SEL.clear();
      showSnack(D.TEXTS.saved, '', null, 3000);
      if (after) { after(); }
    }, 700);
  }

  /* ── Выделение: тап, протяжка прямоугольником ───────────────
     Логика та же, что в вебе: порог 8 px, мышью протяжка всегда
     выделяет, на тач-экране вертикаль без выделения остаётся скроллом. */
  function onPointerDown(event) {
    if (event.button !== 0 && event.button !== undefined) { return; }
    var cell = event.target.closest ? event.target.closest('[data-key]') : null;
    if (!cell) { return; }
    drag = {
      key: cell.getAttribute('data-key'),
      x: event.clientX,
      y: event.clientY,
      pointerType: event.pointerType,
      active: false,
      cancelled: false,
      last: cell.getAttribute('data-key')
    };
  }

  function onPointerMove(event) {
    if (!drag) { return; }
    if (!drag.active && !drag.cancelled) {
      var dx = Math.abs(event.clientX - drag.x);
      var dy = Math.abs(event.clientY - drag.y);
      if (dx < 8 && dy < 8) { return; }
      if (drag.pointerType !== 'mouse' && SEL.size() === 0 && dy > dx) {
        drag.cancelled = true;
        return;
      }
      drag.active = true;
      SEL.add(drag.key);
    }
    if (!drag.active) { return; }
    var under = document.elementFromPoint(event.clientX, event.clientY);
    var cell = under && under.closest ? under.closest('[data-key]') : null;
    if (cell && cell.getAttribute('data-key') !== drag.last) {
      drag.last = cell.getAttribute('data-key');
      SEL.rectangle(drag.key, drag.last);
    }
    if (event.cancelable) { event.preventDefault(); }
  }

  function onPointerUp() {
    if (!drag) { return; }
    var wasTap = !drag.active && !drag.cancelled;
    var key = drag.key;
    drag = null;
    if (wasTap) { SEL.toggle(key); }
  }

  /* Пара полей «Часы / Минуты» → {hours, minutes}. Мусор и выход за
     границы обрезаем: 0–23 часа, 0–59 минут. */
  function inputHHMM(hoursNode, minutesNode, fallback) {
    var h = parseInt(String(hoursNode.value).replace(/\D/g, ''), 10);
    var m = parseInt(String(minutesNode.value).replace(/\D/g, ''), 10);
    if (isNaN(h)) { h = fallback.hours; }
    if (isNaN(m)) { m = fallback.minutes; }
    return {
      hours: Math.min(Math.max(h, 0), 23),
      minutes: Math.min(Math.max(m, 0), 59)
    };
  }

  /* контролы → модель (по изменению, как форма на стенде);
     «Режим отображения цены» пишется моделью сразу из меню селекта */
  function readSettings() {
    var round = inputHHMM(el.roundingHours, el.roundingMinutes,
      parseHHMM(D.SERVICE.rounding, { hours: 0, minutes: 1 }));
    if (round.hours || round.minutes) {          /* «00:00» запрещено (§5) */
      D.SERVICE.rounding = hhmm(round.hours, round.minutes);
    }
    var min = inputHHMM(el.minTimeHours, el.minTimeMinutes,
      { hours: D.SERVICE.minTime.hours, minutes: D.SERVICE.minTime.minutes });
    if (!min.hours && !min.minutes) {            /* «00:00» запрещено (§5) */
      min = { hours: D.SERVICE.minTime.hours, minutes: D.SERVICE.minTime.minutes };
    }
    D.SERVICE.minTime = { on: !!el.minTimeOn.checked, hours: min.hours, minutes: min.minutes };
  }

  /* «Сбросить» в полосе выделения: выделение снимается целиком */
  function resetSelection() {
    if (!SEL.size()) { return; }
    SEL.clear();
  }

  /* ── Клики: одна точка входа на весь кадр ───────────────────
     Разметка доски перерисовывается целиком, поэтому слушатели висят
     на document, а не на ячейках. */
  function closest(target, selector) {
    return target && target.closest ? target.closest(selector) : null;
  }

  function handleClick(event) {
    var t = event.target;

    var cell = closest(t, '[data-key]');
    if (cell) {
      /* мышь и тач отработали в pointerup; здесь — только клавиатура
         (detail === 0 у клика, вызванного Enter/Space) */
      if (event.detail === 0) { SEL.toggle(cell.getAttribute('data-key')); }
      return;
    }
    var dayCol = closest(t, '[data-daycol]');
    if (dayCol) { SEL.toggleDay(Number(dayCol.getAttribute('data-daycol'))); return; }
    var hourRow = closest(t, '[data-hourrow]');
    if (hourRow) { SEL.toggleHour(Number(hourRow.getAttribute('data-hourrow'))); return; }

    var chip = closest(t, '[data-tariff]');
    if (chip) { applyTariff(chip.getAttribute('data-tariff')); return; }

    if (closest(t, '#tb-reset')) { resetSelection(); return; }

    var restItem = closest(t, '[data-restaurant]');
    if (restItem) {
      D.RESTAURANT.current = restItem.getAttribute('data-restaurant');
      renderRestMenu();
      syncRest();
      closeRest();
      el.restBtn.focus();
      return;
    }
    if (closest(t, '#tb-rest-btn')) {
      if (isRestOpen()) { closeRest(); } else { closeMenus(); openRest(); }
      return;
    }

    var modeItem = closest(t, '[data-mode]');
    if (modeItem) {
      D.SERVICE.mode = modeItem.getAttribute('data-mode');
      syncSettings();
      closeMode();
      return;
    }
    if (closest(t, '#tb-mode')) {
      if (isModeOpen()) { closeMode(); } else { closeMenus(); openMode(); }
      return;
    }

    var priceItem = closest(t, '[data-price]');
    if (priceItem) {
      D.SERVICE.priceDisplay = priceItem.getAttribute('data-price');
      syncSettings();
      closePrice();
      renderBoard();                 /* цена в ячейках зависит от режима */
      return;
    }
    if (closest(t, '#tb-price')) {
      if (isPriceOpen()) { closePrice(); } else { closeMenus(); openPrice(); }
      return;
    }

    if (closest(t, '#tb-open-settings')) { openDrawer(); return; }
    if (closest(t, '#tb-drawer-done') || closest(t, '#tb-scrim')) {
      closeDrawer();
      return;
    }
    if (closest(t, '#tb-save')) { save(null); return; }
    if (closest(t, '#tb-save-close')) { save(hideDrawer); return; }
    if (closest(t, '#tb-cancel')) { cancelEdits(); return; }
  }

  /* Клик мимо меню закрывает его. Слушатель добавлен после handleClick,
     поэтому открытие меню в этом же клике не отменяется. */
  function onDocumentClick(event) {
    var t = event.target;
    if (closest(t, '.tb-menu') || closest(t, '#tb-rest-btn') ||
        closest(t, '#tb-mode') || closest(t, '#tb-price')) { return; }
    closeMenus();
  }

  /* Esc: меню → панель → выделение. Псевдоселекты (div с role="button")
     открываются Enter и Space, как кнопки. */
  function onKeyDown(event) {
    if (event.key === 'Escape') {
      if (isRestOpen() || isModeOpen() || isPriceOpen()) { closeMenus(); return; }
      if (isDrawerOpen()) { closeDrawer(); return; }
      if (SEL.size()) { resetSelection(); }
      return;
    }
    if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') { return; }
    var fake = closest(event.target, '[role="button"][tabindex="0"]');
    if (fake) {
      event.preventDefault();
      fake.click();
    }
  }

  /* Активная вкладка «Повременная тарификация» — последняя и в 1024
     не влезает: полосу вкладок прокручиваем так, чтобы она была видна.
     Считаем по прямоугольникам: `scrollLeft = scrollWidth` на момент rAF
     давал недокрут — полоса вкладок ещё не была финальной по ширине
     (шрифт, иконки), и после догрузки активная вкладка оставалась
     обрезанной справа. */
  function scrollTabsToActive() {
    if (!el.tabs) { return; }
    var active = el.tabs.querySelector('.ds-tab--active') ||
      el.tabs.querySelector('[aria-selected="true"]');
    if (!active) { return; }
    var a = active.getBoundingClientRect();
    var t = el.tabs.getBoundingClientRect();
    if (a.right > t.right) {
      el.tabs.scrollLeft += a.right - t.right;
    } else if (a.left < t.left) {
      el.tabs.scrollLeft -= t.left - a.left;
    }
  }

  /* ── Инициализация ──────────────────────────────────────── */
  function cache() {
    el = {
      tabs: byId('tb-tabs'),
      enabled: byId('tb-enabled'),
      enabledTitle: byId('tb-enabled-title'),
      restBtn: byId('tb-rest-btn'),
      restName: byId('tb-rest-name'),
      restMenu: byId('tb-rest-menu'),
      board: byId('tb-board'),
      sel: byId('tb-sel'),
      tariffs: byId('tb-tariffs'),
      reset: byId('tb-reset'),
      openSettings: byId('tb-open-settings'),
      scrim: byId('tb-scrim'),
      drawer: byId('tb-drawer'),
      drawerDone: byId('tb-drawer-done'),
      mode: byId('tb-mode'),
      modeMenu: byId('tb-mode-menu'),
      price: byId('tb-price'),
      priceMenu: byId('tb-price-menu'),
      roundingHours: byId('tb-rounding-hours'),
      roundingMinutes: byId('tb-rounding-minutes'),
      minTimeOn: byId('tb-mintime-on'),
      minTimeFields: byId('tb-mintime-fields'),
      minTimeHours: byId('tb-mintime-hours'),
      minTimeMinutes: byId('tb-mintime-minutes'),
      saveBtn: byId('tb-save'),
      saveLabel: byId('tb-save-label'),
      snackbar: byId('tb-snackbar')
    };
  }

  function bind() {
    cache();
    bindRatesScroll();

    document.addEventListener('click', handleClick);
    document.addEventListener('click', onDocumentClick);
    document.addEventListener('keydown', onKeyDown);

    /* Выделение — pointer-события на document: протяжка продолжается,
       даже если палец ушёл за пределы доски */
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', onPointerUp);

    /* Тумблер «Включена»: модель пишется из самого тумблера, как в вебе
       (js/web.js). Без этой записи syncEnabledUi читал бы модель и
       возвращал галку в прежнее положение — тумблер «не переключался». */
    if (el.enabled) {
      el.enabled.addEventListener('change', function () {
        D.SERVICE.enabled = !!el.enabled.checked;
        if (!D.SERVICE.enabled) { SEL.clear(); closeMenus(); }
        syncEnabledUi();
      });
    }

    if (el.minTimeOn) {
      el.minTimeOn.addEventListener('change', function () {
        syncMinTimeFields();
        readSettings();
      });
    }

    [el.roundingHours, el.roundingMinutes, el.minTimeHours, el.minTimeMinutes]
      .forEach(function (node) {
        if (!node) { return; }
        node.addEventListener('change', readSettings);
        /* мусор и «00:00» возвращаем к модели: поле не должно оставаться
           в невалидном виде (§5) */
        node.addEventListener('blur', syncSettings);
      });

    window.addEventListener('resize', scrollTabsToActive);
    window.addEventListener('resize', syncRatesScroll);
    /* Ширина полосы вкладок зависит от шрифта: до его загрузки прокрутка
       не доезжает до конца — повторяем после load и после fonts.ready */
    window.addEventListener('load', scrollTabsToActive);
    window.addEventListener('load', syncRatesScroll);
    if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
      document.fonts.ready.then(scrollTabsToActive);
      document.fonts.ready.then(syncRatesScroll);
    }
  }

  function init() {
    bind();
    S.reset();                 /* демо-расписание из PB7381_DATA.PERIODS (§6) */
    SEL.clear();
    SEL.onChange(syncSelection);
    syncEnabledUi();
    renderRestMenu();
    syncRest();
    renderBoard();
    window.requestAnimationFrame(scrollTabsToActive);
    /* «Закрыть» в подвале кадра возвращает настройки к этому снимку */
    savedSettings = settingsSnapshot();
  }

  /* Автозапуска в модуле нет — как в js/web.js: страница сама зовёт init()
     по DOMContentLoaded (tablet.html). Раньше init() вызывался и здесь,
     и из страницы: слушатели вешались дважды, и тап по дню/часу
     переключал столбец два раза — то есть не переключал вовсе. */
  return {
    init: init,
    renderBoard: renderBoard,
    openSettings: openDrawer,
    closeSettings: closeDrawer
  };
})();
