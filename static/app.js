/* =========================================================
   Новогодний киноклуб — app.js
   Чистый Vanilla JS. Все данные — через REST API /api/movies
   ========================================================= */

(function () {
  'use strict';

  /* =========================================================
     1. Константы и утилиты
     ========================================================= */

  var API_URL = '/api/movies';
  var REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var $  = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function esc(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pad3(num) {
    var s = String(num);
    while (s.length < 3) { s = '0' + s; }
    return s;
  }

  /* =========================================================
     2. Состояние
     ========================================================= */

  var state = {
    movies: [],
    filter: 'all',        // all | planned | watched
    query: '',
    snowOn: !REDUCED_MOTION,
    loading: true,
    editingId: null,
    pendingDeleteId: null,
    busy: {}
  };

  /* =========================================================
     3. Ссылки на DOM
     ========================================================= */

  var els = {
    tickets:      $('#tickets'),
    empty:        $('#empty'),
    emptyTitle:   $('#emptyTitle'),
    emptyText:    $('#emptyText'),

    statTotal:    $('#statTotal'),
    statWatched:  $('#statWatched'),
    statPlanned:  $('#statPlanned'),

    cntAll:       $('#cntAll'),
    cntPlanned:   $('#cntPlanned'),
    cntWatched:   $('#cntWatched'),

    searchInput:  $('#searchInput'),
    filters:      $$('.filter'),

    addForm:      $('#addForm'),
    addSubmit:    $('#addSubmit'),

    editModal:    $('#editModal'),
    editForm:     $('#editForm'),
    editSubmit:   $('#editSubmit'),

    confirmModal: $('#confirmModal'),
    confirmText:  $('#confirmText'),
    confirmDelete: $('#confirmDelete'),

    snowToggle:   $('#snowToggle'),
    toasts:       $('#toasts'),
    garland:      $('#garland')
  };

  /* =========================================================
     4. Тосты
     ========================================================= */

  var TOAST_ICONS = { success: '★', error: '✕', info: '✦' };

  function toast(message, type) {
    type = type || 'success';
    if (!els.toasts) { return; }

    var el = document.createElement('div');
    el.className = 'toast toast--' + type;
    el.innerHTML =
      '<span class="toast__icon" aria-hidden="true">' + (TOAST_ICONS[type] || '★') + '</span>' +
      '<span class="toast__text">' + esc(message) + '</span>';

    els.toasts.appendChild(el);

    requestAnimationFrame(function () {
      requestAnimationFrame(function () { el.classList.add('is-in'); });
    });

    var removed = false;
    function dismiss() {
      if (removed) { return; }
      removed = true;
      el.classList.remove('is-in');
      setTimeout(function () {
        if (el.parentNode) { el.parentNode.removeChild(el); }
      }, 340);
    }

    setTimeout(dismiss, 4200);
    el.addEventListener('click', dismiss);
  }

  /* =========================================================
     5. REST-слой
     ========================================================= */

  function api(path, options) {
    options = options || {};

    var config = {
      method: options.method || 'GET',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json'
      },
      cache: 'no-store'
    };

    if (options.body !== undefined) {
      config.body = JSON.stringify(options.body);
    }

    return fetch(path, config).then(function (res) {
      if (!res.ok) {
        return res.text().then(function (text) {
          var message = 'Сервер ответил ' + res.status;
          if (text) {
            try {
              var data = JSON.parse(text);
              if (data && (data.message || data.error)) {
                message = data.message || data.error;
              }
            } catch (e) {
              /* текст не JSON — оставляем статус */
            }
          }
          var err = new Error(message);
          err.status = res.status;
          throw err;
        });
      }

      if (res.status === 204) { return null; }

      return res.text().then(function (text) {
        if (!text) { return null; }
        try { return JSON.parse(text); } catch (e) { return null; }
      });
    }).catch(function (err) {
      if (err && err.status) { throw err; }
      throw new Error('нет связи с сервером');
    });
  }

  /* =========================================================
     6. Нормализация данных
     ========================================================= */

  function normalize(raw) {
    if (!raw || typeof raw !== 'object') { raw = {}; }

    var rating = Number(raw.rating);
    var year = Number(raw.year);

    return {
      id: raw.id !== undefined && raw.id !== null ? raw.id : ('tmp-' + Date.now() + '-' + Math.random()),
      title: raw.title ? String(raw.title) : 'Без названия',
      genre: raw.genre ? String(raw.genre) : '',
      year: isFinite(year) && year > 0 ? Math.round(year) : null,
      rating: isFinite(rating) && rating > 0 ? Math.min(10, Math.max(1, Math.round(rating))) : null,
      mood: raw.mood ? String(raw.mood) : '',
      watched: raw.watched === true || raw.watched === 1 || raw.watched === 'true' || raw.watched === '1'
    };
  }

  function extractList(data) {
    if (Array.isArray(data)) { return data; }
    if (data && Array.isArray(data.movies)) { return data.movies; }
    if (data && Array.isArray(data.items)) { return data.items; }
    return [];
  }

  function toPayload(movie) {
    return {
      title: movie.title,
      genre: movie.genre,
      year: movie.year,
      rating: movie.rating,
      mood: movie.mood,
      watched: !!movie.watched
    };
  }

  /* =========================================================
     7. Рендер
     ========================================================= */

  function getVisibleMovies() {
    var q = state.query.trim().toLowerCase();

    return state.movies.filter(function (m) {
      if (state.filter === 'watched' && !m.watched) { return false; }
      if (state.filter === 'planned' && m.watched) { return false; }

      if (q) {
        var haystack = (m.title + ' ' + m.genre + ' ' + m.mood + ' ' + (m.year || '')).toLowerCase();
        if (haystack.indexOf(q) === -1) { return false; }
      }
      return true;
    });
  }

  function ticketHTML(movie, index) {
    var watched = !!movie.watched;
    var ratingText = movie.rating ? '★ ' + movie.rating : '★ —';
    var yearText = movie.year ? String(movie.year) : '—';

    return '' +
      '<div class="ticket-wrap" style="--i:' + index + '">' +
        '<article class="ticket' + (watched ? ' is-watched' : '') + '" data-id="' + esc(movie.id) + '">' +

          '<div class="ticket__stub">' +
            '<span class="ticket__no">№ ' + pad3(index + 1) + '</span>' +
            '<span class="ticket__vertical">Киноклуб</span>' +
            '<span class="ticket__rating">' + esc(ratingText) + '</span>' +
            '<span class="ticket__year">' + esc(yearText) + '</span>' +
          '</div>' +

          '<div class="ticket__body">' +
            '<div class="ticket__top">' +
              '<span class="chip">' + esc(movie.genre || 'жанр не указан') + '</span>' +
              (watched ? '' : '<span class="ticket__state">Ждёт вечера</span>') +
            '</div>' +

            '<h3 class="ticket__title">' + esc(movie.title) + '</h3>' +

            (movie.mood ? '<p class="ticket__note">' + esc(movie.mood) + '</p>' : '') +

            '<div class="ticket__actions">' +
              '<button type="button" class="btn btn--sm ' + (watched ? 'btn--line' : 'btn--gold') + '" data-action="toggle">' +
                (watched ? 'Вернуть в планы' : 'Отметить просмотренным') +
              '</button>' +
              '<button type="button" class="btn btn--sm btn--line" data-action="edit">Редактировать</button>' +
              '<button type="button" class="btn btn--sm btn--ruby-line" data-action="delete">Удалить</button>' +
            '</div>' +
          '</div>' +

          (watched ? '<span class="stamp" aria-hidden="true">ПОСМОТРЕНО ★</span>' : '') +

        '</article>' +
      '</div>';
  }

  function render() {
    var total = state.movies.length;
    var watchedCount = state.movies.filter(function (m) { return m.watched; }).length;
    var plannedCount = total - watchedCount;

    if (els.statTotal)   { els.statTotal.textContent = total; }
    if (els.statWatched) { els.statWatched.textContent = watchedCount; }
    if (els.statPlanned) { els.statPlanned.textContent = plannedCount; }

    if (els.cntAll)     { els.cntAll.textContent = total; }
    if (els.cntPlanned) { els.cntPlanned.textContent = plannedCount; }
    if (els.cntWatched) { els.cntWatched.textContent = watchedCount; }

    if (state.loading) {
      els.tickets.hidden = true;
      els.tickets.innerHTML = '';
      els.empty.hidden = false;
      els.emptyTitle.textContent = 'Зажигаем гирлянды…';
      els.emptyText.textContent = 'Подгружаем вашу коллекцию билетов.';
      return;
    }

    var visible = getVisibleMovies();

    if (!visible.length) {
      els.tickets.hidden = true;
      els.tickets.innerHTML = '';
      els.empty.hidden = false;

      if (total === 0) {
        els.emptyTitle.textContent = 'Зал пока пуст';
        els.emptyText.textContent = 'Ни одного билета в коллекции. Добавьте первый фильм — и гирлянды зажгутся.';
      } else {
        els.emptyTitle.textContent = 'Ничего не нашлось';
        els.emptyText.textContent = 'Смените фильтр или попробуйте другой запрос.';
      }
      return;
    }

    var indexMap = {};
    state.movies.forEach(function (m, i) { indexMap[String(m.id)] = i; });

    els.empty.hidden = true;
    els.tickets.hidden = false;
    els.tickets.innerHTML = visible.map(function (m) {
      return ticketHTML(m, indexMap[String(m.id)] || 0);
    }).join('');
  }

  /* =========================================================
     8. CRUD
     ========================================================= */

  function loadMovies(silent) {
    if (!silent) {
      state.loading = true;
      render();
    }

    return api(API_URL).then(function (data) {
      state.movies = extractList(data).map(normalize);
      state.loading = false;
      render();
    }).catch(function (err) {
      state.loading = false;
      state.movies = [];
      render();
      toast('Не удалось загрузить коллекцию: ' + err.message, 'error');
    });
  }

  function createMovie(payload) {
    return api(API_URL, { method: 'POST', body: payload }).then(function (created) {
      if (created && created.id !== undefined && created.id !== null) {
        state.movies.push(normalize(created));
        render();
      } else {
        return loadMovies(true);
      }
    });
  }

  function updateMovie(id, payload) {
    var url = API_URL + '/' + encodeURIComponent(id);

    return api(url, { method: 'PUT', body: payload }).then(function (updated) {
      var idx = -1;
      for (var i = 0; i < state.movies.length; i++) {
        if (String(state.movies[i].id) === String(id)) { idx = i; break; }
      }

      if (updated && typeof updated === 'object' && updated.id !== undefined && updated.id !== null) {
        if (idx !== -1) { state.movies[idx] = normalize(updated); }
        else { state.movies.push(normalize(updated)); }
      } else if (idx !== -1) {
        var merged = {};
        for (var key in state.movies[idx]) {
          if (Object.prototype.hasOwnProperty.call(state.movies[idx], key)) {
            merged[key] = state.movies[idx][key];
          }
        }
        for (var k in payload) {
          if (Object.prototype.hasOwnProperty.call(payload, k)) { merged[k] = payload[k]; }
        }
        state.movies[idx] = normalize(merged);
      }

      render();
    });
  }

  function deleteMovie(id) {
    var url = API_URL + '/' + encodeURIComponent(id);

    return api(url, { method: 'DELETE' }).then(function () {
      state.movies = state.movies.filter(function (m) {
        return String(m.id) !== String(id);
      });
      render();
    });
  }

  /* =========================================================
     9. Действия над билетами
     ========================================================= */

  function findMovie(id) {
    for (var i = 0; i < state.movies.length; i++) {
      if (String(state.movies[i].id) === String(id)) { return state.movies[i]; }
    }
    return null;
  }

  function toggleWatched(id, button) {
    var movie = findMovie(id);
    if (!movie) { return; }

    var next = !movie.watched;
    var payload = toPayload(movie);
    payload.watched = next;

    if (button) { button.disabled = true; }

    updateMovie(id, payload).then(function () {
      toast(next ? 'Сеанс закрыт — фильм отмечен просмотренным' : 'Фильм снова ждёт вечера', 'success');
    }).catch(function (err) {
      toast('Не удалось обновить билет: ' + err.message, 'error');
    }).then(function () {
      if (button && button.parentNode) { button.disabled = false; }
    });
  }

  function openEdit(id) {
    var movie = findMovie(id);
    if (!movie) { return; }

    state.editingId = id;

    var f = els.editForm;
    f.elements.title.value = movie.title || '';
    f.elements.genre.value = movie.genre || '';
    f.elements.year.value = movie.year !== null && movie.year !== undefined ? movie.year : '';
    f.elements.rating.value = movie.rating || 8;
    f.elements.mood.value = movie.mood || '';
    f.elements.watched.checked = !!movie.watched;

    syncRatingOutput(f);
    openModal(els.editModal, f.elements.title);
  }

  function openConfirm(id) {
    var movie = findMovie(id);
    if (!movie) { return; }

    state.pendingDeleteId = id;

    els.confirmText.innerHTML =
      'Билет на «<strong>' + esc(movie.title) + '</strong>» будет вырван из коллекции. ' +
      'Это действие нельзя отменить.';

    openModal(els.confirmModal, els.confirmDelete);
  }

  /* =========================================================
     10. Формы
     ========================================================= */

  function syncRatingOutput(form) {
    var range = form.querySelector('input[type="range"][name="rating"]');
    var out = form.querySelector('[data-rating-out]');
    if (range && out) { out.textContent = range.value; }
  }

  function readForm(form) {
    var d = form.elements;

    var title = String(d.title.value || '').trim();
    var genre = String(d.genre.value || '').trim();
    var mood = String(d.mood.value || '').trim();
    var yearRaw = String(d.year.value || '').trim();
    var ratingRaw = String(d.rating.value || '').trim();

    var year = yearRaw ? parseInt(yearRaw, 10) : null;
    if (year !== null && (!isFinite(year) || year < 1895 || year > 2100)) { year = null; }

    var rating = ratingRaw ? parseInt(ratingRaw, 10) : 8;
    if (!isFinite(rating)) { rating = 8; }
    rating = Math.min(10, Math.max(1, rating));

    return {
      title: title,
      genre: genre,
      year: year,
      rating: rating,
      mood: mood,
      watched: !!d.watched.checked
    };
  }

  function validateTitle(form) {
    var input = form.elements.title;
    var ok = String(input.value || '').trim().length > 0;

    if (ok) {
      input.classList.remove('is-invalid');
      input.removeAttribute('aria-invalid');
    } else {
      input.classList.add('is-invalid');
      input.setAttribute('aria-invalid', 'true');
      input.focus();
    }
    return ok;
  }

  /* ---------- Добавление ---------- */
  if (els.addForm) {
    els.addForm.addEventListener('input', function (e) {
      if (e.target && e.target.name === 'rating') { syncRatingOutput(els.addForm); }
      if (e.target && e.target.name === 'title') {
        e.target.classList.remove('is-invalid');
        e.target.removeAttribute('aria-invalid');
      }
    });

    els.addForm.addEventListener('submit', function (e) {
      e.preventDefault();

      if (!validateTitle(els.addForm)) {
        toast('Введите название фильма', 'error');
        return;
      }

      var payload = readForm(els.addForm);
      var btn = els.addSubmit;
      var originalText = btn.textContent;

      btn.disabled = true;
      btn.textContent = 'Бронируем…';

      createMovie(payload).then(function () {
        els.addForm.reset();
        els.addForm.elements.rating.value = 8;
        syncRatingOutput(els.addForm);
        toast('Билет добавлен в киноклуб', 'success');
      }).catch(function (err) {
        toast('Не удалось добавить билет: ' + err.message, 'error');
      }).then(function () {
        btn.disabled = false;
        btn.textContent = originalText;
      });
    });
  }

  /* ---------- Редактирование ---------- */
  if (els.editForm) {
    els.editForm.addEventListener('input', function (e) {
      if (e.target && e.target.name === 'rating') { syncRatingOutput(els.editForm); }
      if (e.target && e.target.name === 'title') {
        e.target.classList.remove('is-invalid');
        e.target.removeAttribute('aria-invalid');
      }
    });

    els.editForm.addEventListener('submit', function (e) {
      e.preventDefault();

      if (!validateTitle(els.editForm)) {
        toast('Название не может быть пустым', 'error');
        return;
      }

      var id = state.editingId;
      if (id === null || id === undefined) { return; }

      var payload = readForm(els.editForm);
      var btn = els.editSubmit;
      var originalText = btn.textContent;

      btn.disabled = true;
      btn.textContent = 'Сохраняем…';

      updateMovie(id, payload).then(function () {
        closeModal(els.editModal);
        state.editingId = null;
        toast('Изменения сохранены', 'success');
      }).catch(function (err) {
        toast('Не удалось сохранить: ' + err.message, 'error');
      }).then(function () {
        btn.disabled = false;
        btn.textContent = originalText;
      });
    });
  }

  /* ---------- Удаление ---------- */
  if (els.confirmDelete) {
    els.confirmDelete.addEventListener('click', function () {
      var id = state.pendingDeleteId;
      if (id === null || id === undefined) { return; }

      var btn = els.confirmDelete;
      var originalText = btn.textContent;

      btn.disabled = true;
      btn.textContent = 'Удаляем…';

      deleteMovie(id).then(function () {
        closeModal(els.confirmModal);
        state.pendingDeleteId = null;
        toast('Билет удалён из коллекции', 'success');
      }).catch(function (err) {
        toast('Не удалось удалить: ' + err.message, 'error');
      }).then(function () {
        btn.disabled = false;
        btn.textContent = originalText;
      });
    });
  }

  /* =========================================================
     11. Делегирование кликов по билетам
     ========================================================= */

  if (els.tickets) {
    els.tickets.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('button[data-action]') : null;
      if (!btn) { return; }

      var card = btn.closest('.ticket');
      if (!card) { return; }

      var id = card.getAttribute('data-id');
      var action = btn.getAttribute('data-action');

      if (action === 'toggle') {
        toggleWatched(id, btn);
      } else if (action === 'edit') {
        openEdit(id);
      } else if (action === 'delete') {
        openConfirm(id);
      }
    });
  }

  /* =========================================================
     12. Поиск и фильтры
     ========================================================= */

  if (els.searchInput) {
    var searchTimer = null;

    els.searchInput.addEventListener('input', function () {
      var value = els.searchInput.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        state.query = value;
        render();
      }, 140);
    });

    els.searchInput.addEventListener('search', function () {
      state.query = els.searchInput.value;
      render();
    });
  }

  els.filters.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var filter = btn.getAttribute('data-filter');
      if (!filter || filter === state.filter) { return; }

      state.filter = filter;
      els.filters.forEach(function (b) { b.classList.toggle('is-active', b === btn); });
      render();
    });
  });

  /* =========================================================
     13. Модальные окна
     ========================================================= */

  var lastFocused = null;

  function openModal(modal, focusTarget) {
    if (!modal) { return; }

    lastFocused = document.activeElement;
    modal.hidden = false;
    document.body.classList.add('is-locked');

    var target = focusTarget || modal.querySelector('input, textarea, button');
    if (target) {
      setTimeout(function () { try { target.focus(); } catch (e) {} }, 80);
    }
  }

  function closeModal(modal) {
    if (!modal || modal.hidden) { return; }

    modal.hidden = true;

    var anyOpen = $$('.modal').some(function (m) { return !m.hidden; });
    if (!anyOpen) { document.body.classList.remove('is-locked'); }

    if (lastFocused && typeof lastFocused.focus === 'function') {
      try { lastFocused.focus(); } catch (e) {}
    }
    lastFocused = null;
  }

  $$('.modal').forEach(function (modal) {
    modal.addEventListener('click', function (e) {
      if (e.target.closest('[data-close]')) {
        closeModal(modal);
        if (modal === els.editModal) { state.editingId = null; }
      }
      if (e.target.closest('[data-confirm-close]')) {
        closeModal(modal);
        state.pendingDeleteId = null;
      }
    });
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') { return; }

    var open = $$('.modal').filter(function (m) { return !m.hidden; });
    if (!open.length) { return; }

    var top = open[open.length - 1];
    closeModal(top);

    if (top === els.editModal) { state.editingId = null; }
    if (top === els.confirmModal) { state.pendingDeleteId = null; }
  });

  /* =========================================================
     14. Гирлянда
     ========================================================= */

  function buildGarland() {
    if (!els.garland) { return; }

    var SVG_NS = 'http://www.w3.org/2000/svg';
    var W = 1000;
    var H = 44;
    var SAG_STEP = 190;

    function sagY(x) {
      return 7 + 9 * Math.abs(Math.sin((Math.PI * x) / SAG_STEP));
    }

    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('aria-hidden', 'true');

    var d = '';
    for (var x = 0; x <= W; x += 8) {
      d += (x === 0 ? 'M' : 'L') + x + ' ' + sagY(x).toFixed(2) + ' ';
    }

    var path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('class', 'wire');
    svg.appendChild(path);

    els.garland.appendChild(svg);

    var count = window.innerWidth < 640 ? 14 : 26;

    for (var i = 0; i < count; i++) {
      var pct = (i + 0.5) / count;
      var bx = pct * W;

      var bulb = document.createElement('span');
      bulb.className = 'bulb' + (Math.random() > 0.72 ? ' bulb--white' : '');
      bulb.style.left = (pct * 100).toFixed(3) + '%';
      bulb.style.top = (sagY(bx) + 3).toFixed(2) + 'px';
      bulb.style.setProperty('--delay', (Math.random() * 4.5).toFixed(2) + 's');

      els.garland.appendChild(bulb);
    }
  }

  /* =========================================================
     15. Снегопад на canvas
     ========================================================= */

  var Snow = (function () {
    var canvas = document.getElementById('snow');
    var ctx = canvas ? canvas.getContext('2d') : null;

    var flakes = [];
    var raf = null;
    var running = false;
    var width = 0;
    var height = 0;
    var dpr = 1;

    function resize() {
      if (!ctx) { return; }

      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;

      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function makeFlake(spread) {
      var r = Math.random() * 1.8 + 0.6;
      return {
        x: Math.random() * width,
        y: spread ? Math.random() * height : -10 - Math.random() * 40,
        r: r,
        vy: r * 0.26 + Math.random() * 0.36,
        vx: (Math.random() - 0.5) * 0.28,
        phase: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.012,
        alpha: Math.random() * 0.5 + 0.22
      };
    }

    function fill() {
      var target = Math.min(150, Math.max(40, Math.round(width / 11)));

      flakes = [];
      for (var i = 0; i < target; i++) {
        flakes.push(makeFlake(true));
      }
    }

    function frame() {
      if (!ctx) { return; }

      ctx.clearRect(0, 0, width, height);

      for (var i = 0; i < flakes.length; i++) {
        var f = flakes[i];

        f.phase += f.spin;
        f.x += f.vx + Math.sin(f.phase) * 0.45;
        f.y += f.vy;

        if (f.y - f.r > height) {
          f.y = -f.r * 3;
          f.x = Math.random() * width;
        }
        if (f.x < -12) { f.x = width + 12; }
        if (f.x > width + 12) { f.x = -12; }

        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 246, 226, ' + f.alpha.toFixed(3) + ')';
        ctx.fill();
      }

      raf = requestAnimationFrame(frame);
    }

    function start() {
      if (!ctx || running) { return; }
      running = true;
      raf = requestAnimationFrame(frame);
    }

    function stop() {
      running = false;
      if (raf) { cancelAnimationFrame(raf); raf = null; }
      if (ctx) { ctx.clearRect(0, 0, width, height); }
    }

    function setEnabled(enabled) {
      if (!canvas) { return; }

      canvas.classList.toggle('is-off', !enabled);

      if (enabled) {
        resize();
        if (!flakes.length) { fill(); }
        start();
      } else {
        stop();
      }
    }

    var resizeTimer = null;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        if (!running) { return; }
        resize();
        fill();
      }, 200);
    });

    return {
      init: function () {
        if (!canvas) { return; }
        resize();
        fill();
        setEnabled(state.snowOn);
      },
      setEnabled: setEnabled
    };
  })();

  /* =========================================================
     16. Переключатель снега
     ========================================================= */

  if (els.snowToggle) {
    els.snowToggle.setAttribute('aria-pressed', String(state.snowOn));

    els.snowToggle.addEventListener('click', function () {
      state.snowOn = !state.snowOn;
      els.snowToggle.setAttribute('aria-pressed', String(state.snowOn));
      Snow.setEnabled(state.snowOn);
    });
  }

  /* =========================================================
     17. Инициализация
     ========================================================= */

  function init() {
    buildGarland();
    Snow.init();

    els.filters.forEach(function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-filter') === state.filter);
    });

    if (els.addForm) { syncRatingOutput(els.addForm); }
    if (els.editForm) { syncRatingOutput(els.editForm); }

    loadMovies(false);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();