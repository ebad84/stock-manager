/* ==========================================================================
   تقویم جلالی (شمسی) — date picker سفارشی، بدون فریم‌ورک
   از کتابخانهٔ jalaali-js (window.jalaali) برای تبدیل تاریخ استفاده می‌کند.
   روی همهٔ inputهای با کلاس jdate به‌صورت خودکار فعال می‌شود.

   سه نما دارد:
   - نمای روز: شبکهٔ روزهای یک ماه (با کلیک روی عنوان → نمای ماه)
   - نمای ماه: شبکهٔ ۱۲ ماه به ترتیبِ فروردین…اسفند (با کلیک روی سال → نمای سال)
   - نمای سال: شبکهٔ ۱۲ سال
   ========================================================================== */
(function () {
  'use strict';
  if (!window.jalaali) { return; }
  var jal = window.jalaali;

  var MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
                'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
  var WEEKDAYS = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];  // هفتهٔ ایرانی از شنبه
  var FA = '۰۱۲۳۴۵۶۷۸۹';
  var AR = '٠١٢٣٤٥٦٧٨٩';

  function toFa(s) {
    return String(s).replace(/\d/g, function (d) { return FA[+d]; });
  }
  function toEn(s) {
    return String(s)
      .replace(/[۰-۹]/g, function (c) { return FA.indexOf(c); })
      .replace(/[٠-٩]/g, function (c) { return AR.indexOf(c); });
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function todayJalali() {
    var d = new Date();
    return jal.toJalaali(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }

  function parseValue(str) {
    if (!str) { return null; }
    var m = toEn(str).trim().match(/(\d{4})[\/\-\. ](\d{1,2})[\/\-\. ](\d{1,2})/);
    if (!m) { return null; }
    var jy = +m[1], jm = +m[2], jd = +m[3];
    if (!jal.isValidJalaali(jy, jm, jd)) { return null; }
    return { jy: jy, jm: jm, jd: jd };
  }

  function persianWeekday(jy, jm, jd) {
    var g = jal.toGregorian(jy, jm, jd);
    var dt = new Date(g.gy, g.gm - 1, g.gd);
    return (dt.getDay() + 1) % 7;  // شنبه = ۰
  }

  function formatJalali(jy, jm, jd) {
    return toFa(jy + '/' + pad(jm) + '/' + pad(jd));
  }

  function initPicker(input) {
    if (input.dataset.jpickerInit) { return; }
    input.dataset.jpickerInit = '1';

    var wrap = document.createElement('div');
    wrap.className = 'jpicker-wrap';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    input.classList.add('jpicker-input');
    input.setAttribute('autocomplete', 'off');
    if (!input.placeholder) { input.placeholder = '۱۴۰۵/۰۴/۳۱'; }

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'jpicker-toggle';
    btn.innerHTML = '📅';
    btn.title = 'انتخاب تاریخ';
    wrap.appendChild(btn);

    var popup = document.createElement('div');
    popup.className = 'jpicker-popup';
    wrap.appendChild(popup);

    var view = parseValue(input.value) || todayJalali();
    var selected = parseValue(input.value);
    var viewMode = 'day';            // 'day' | 'month' | 'year'
    var yearRangeStart = view.jy - 5;

    function changeMonth(delta) {
      var jm = view.jm + delta, jy = view.jy;
      if (jm > 12) { jm = 1; jy += 1; }
      if (jm < 1) { jm = 12; jy -= 1; }
      view = { jy: jy, jm: jm, jd: 1 };
    }
    function changeYear(delta) {
      view = { jy: view.jy + delta, jm: view.jm, jd: 1 };
    }

    function renderFoot() {
      return '<div class="jpicker-foot">' +
        '<button type="button" class="btn btn-small jpicker-btn" data-act="today">امروز</button>' +
        '<button type="button" class="btn btn-small btn-outline jpicker-btn" data-act="clear">پاک کردن</button>' +
        '</div>';
    }

    // ---- نمای روز ----
    function renderDay() {
      var jy = view.jy, jm = view.jm;
      var daysInMonth = jal.jalaaliMonthLength(jy, jm);
      var firstWd = persianWeekday(jy, jm, 1);
      var today = todayJalali();
      var h = '<div class="jpicker-head">';
      h += '<button type="button" class="jpicker-nav" data-nav="next-month" title="ماه بعد">›</button>';
      h += '<button type="button" class="jpicker-title" data-goto="month" title="انتخاب ماه و سال">' +
           MONTHS[jm - 1] + ' ' + toFa(jy) + '</button>';
      h += '<button type="button" class="jpicker-nav" data-nav="prev-month" title="ماه قبل">‹</button>';
      h += '</div>';
      h += '<div class="jpicker-grid">';
      for (var w = 0; w < 7; w++) { h += '<span class="jpicker-wd">' + WEEKDAYS[w] + '</span>'; }
      for (var b = 0; b < firstWd; b++) { h += '<span class="jpicker-blank"></span>'; }
      for (var d = 1; d <= daysInMonth; d++) {
        var cls = 'jpicker-day';
        if (today.jy === jy && today.jm === jm && today.jd === d) { cls += ' today'; }
        if (selected && selected.jy === jy && selected.jm === jm && selected.jd === d) { cls += ' selected'; }
        h += '<button type="button" class="' + cls + '" data-day="' + d + '">' + toFa(d) + '</button>';
      }
      h += '</div>';
      h += renderFoot();
      popup.innerHTML = h;
    }

    // ---- نمای ماه (۱۲ ماه به ترتیب فروردین…اسفند) ----
    function renderMonth() {
      var jy = view.jy;
      var today = todayJalali();
      var h = '<div class="jpicker-head">';
      h += '<button type="button" class="jpicker-nav" data-nav="next-year" title="سال بعد">›</button>';
      h += '<button type="button" class="jpicker-title" data-goto="year" title="انتخاب سال">' + toFa(jy) + '</button>';
      h += '<button type="button" class="jpicker-nav" data-nav="prev-year" title="سال قبل">‹</button>';
      h += '</div>';
      h += '<div class="jpicker-grid jpicker-month-grid">';
      for (var m = 1; m <= 12; m++) {
        var cls = 'jpicker-month';
        if (today.jy === jy && today.jm === m) { cls += ' today'; }
        if (view.jm === m) { cls += ' selected'; }
        h += '<button type="button" class="' + cls + '" data-month="' + m + '">' + MONTHS[m - 1] + '</button>';
      }
      h += '</div>';
      h += renderFoot();
      popup.innerHTML = h;
    }

    // ---- نمای سال (۱۲ سال) ----
    function renderYear() {
      var today = todayJalali();
      var start = yearRangeStart;
      var h = '<div class="jpicker-head">';
      h += '<button type="button" class="jpicker-nav" data-nav="next-decade" title="۱۲ سال بعد">›</button>';
      h += '<span class="jpicker-title jpicker-title-static">' + toFa(start) + '–' + toFa(start + 11) + '</span>';
      h += '<button type="button" class="jpicker-nav" data-nav="prev-decade" title="۱۲ سال قبل">‹</button>';
      h += '</div>';
      h += '<div class="jpicker-grid jpicker-year-grid">';
      for (var y = start; y < start + 12; y++) {
        var cls = 'jpicker-year';
        if (today.jy === y) { cls += ' today'; }
        if (view.jy === y) { cls += ' selected'; }
        h += '<button type="button" class="' + cls + '" data-year="' + y + '">' + toFa(y) + '</button>';
      }
      h += '</div>';
      h += renderFoot();
      popup.innerHTML = h;
    }

    function render() {
      if (viewMode === 'day') { renderDay(); }
      else if (viewMode === 'month') { renderMonth(); }
      else { renderYear(); }
    }

    function open() {
      view = parseValue(input.value) || todayJalali();
      selected = parseValue(input.value);
      viewMode = 'day';
      yearRangeStart = view.jy - 5;
      render();
      popup.classList.add('open');
    }
    function close() { popup.classList.remove('open'); }
    function isOpen() { return popup.classList.contains('open'); }

    function selectDay(jy, jm, jd) {
      selected = { jy: jy, jm: jm, jd: jd };
      input.value = formatJalali(jy, jm, jd);
      close();
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (isOpen()) { close(); } else { open(); }
    });
    input.addEventListener('focus', function () { if (!isOpen()) { open(); } });
    input.addEventListener('click', function (e) { e.stopPropagation(); if (!isOpen()) { open(); } });

    // کلیک داخل پاپ‌آپ — stopPropagation تا listenerِ «بستن با کلیک بیرون» trigger نشود
    popup.addEventListener('click', function (e) {
      e.stopPropagation();
      var target = e.target;
      if (!target || !target.closest) { return; }

      // ناوبری با فلش‌ها (ماه / سال / دهه)
      var navBtn = target.closest('[data-nav]');
      if (navBtn) {
        var nav = navBtn.getAttribute('data-nav');
        if (nav === 'prev-month') { changeMonth(-1); }
        else if (nav === 'next-month') { changeMonth(1); }
        else if (nav === 'prev-year') { changeYear(-1); }
        else if (nav === 'next-year') { changeYear(1); }
        else if (nav === 'prev-decade') { yearRangeStart -= 12; }
        else if (nav === 'next-decade') { yearRangeStart += 12; }
        render();
        return;
      }

      // کلیک روی عنوان → رفتن به نمای ماه/سال
      var gotoBtn = target.closest('[data-goto]');
      if (gotoBtn) {
        viewMode = gotoBtn.getAttribute('data-goto');
        if (viewMode === 'year') { yearRangeStart = view.jy - 5; }
        render();
        return;
      }

      // انتخاب روز
      var dayBtn = target.closest('[data-day]');
      if (dayBtn) {
        selectDay(view.jy, view.jm, +dayBtn.getAttribute('data-day'));
        return;
      }

      // انتخاب ماه → برگشت به نمای روز
      var monthBtn = target.closest('[data-month]');
      if (monthBtn) {
        view = { jy: view.jy, jm: +monthBtn.getAttribute('data-month'), jd: 1 };
        viewMode = 'day';
        render();
        return;
      }

      // انتخاب سال → رفتن به نمای ماه
      var yearBtn = target.closest('[data-year]');
      if (yearBtn) {
        view = { jy: +yearBtn.getAttribute('data-year'), jm: view.jm, jd: 1 };
        viewMode = 'month';
        render();
        return;
      }

      // دکمه‌های امروز / پاک کردن
      var actBtn = target.closest('[data-act]');
      if (actBtn) {
        var act = actBtn.getAttribute('data-act');
        if (act === 'today') {
          var td = todayJalali();
          view = { jy: td.jy, jm: td.jm, jd: 1 };
          viewMode = 'day';
          selectDay(td.jy, td.jm, td.jd);
        } else if (act === 'clear') {
          input.value = '';
          selected = null;
          close();
          input.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
    });

    // بستن با کلیک بیرون
    document.addEventListener('click', function (e) {
      if (!isOpen()) { return; }
      var t = e.target;
      if (!(t && t.closest && t.closest('.jpicker-wrap'))) { close(); }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { close(); }
    });

    // اگر فیلد خالی است و data-today دارد، با تاریخ امروزِ جلالی پر شود
    if (!input.value && input.dataset.today !== undefined) {
      var t0 = todayJalali();
      input.value = formatJalali(t0.jy, t0.jm, t0.jd);
    }
  }

  function initAll() {
    var inputs = document.querySelectorAll('input.jdate');
    for (var i = 0; i < inputs.length; i++) { initPicker(inputs[i]); }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAll);
  } else {
    initAll();
  }
})();
