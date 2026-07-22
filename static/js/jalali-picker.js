/* ==========================================================================
   تقویم جلالی (شمسی) — date picker سفارشی، بدون فریم‌ورک
   از کتابخانهٔ jalaali-js (window.jalaali) برای تبدیل تاریخ استفاده می‌کند.
   روی همهٔ inputهای با کلاس jdate به‌صورت خودکار فعال می‌شود.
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

    function changeMonth(delta) {
      var jm = view.jm + delta;
      var jy = view.jy;
      if (jm > 12) { jm = 1; jy += 1; }
      if (jm < 1) { jm = 12; jy -= 1; }
      view = { jy: jy, jm: jm, jd: 1 };
    }
    function changeYear(delta) {
      view = { jy: view.jy + delta, jm: view.jm, jd: 1 };
    }

    function render() {
      var jy = view.jy, jm = view.jm;
      var daysInMonth = jal.jalaaliMonthLength(jy, jm);
      var firstWd = persianWeekday(jy, jm, 1);
      var today = todayJalali();
      var h = '';

      // سرصفحه: ناوبری سال و ماه (در RTL راست=قبلی، چپ=بعدی)
      h += '<div class="jpicker-head">';
      h += '<span class="jpicker-nav-group">';
      h += '<button type="button" class="jpicker-nav" data-nav="prev-year" title="سال قبل">»</button>';
      h += '<button type="button" class="jpicker-nav" data-nav="prev-month" title="ماه قبل">›</button>';
      h += '</span>';
      h += '<span class="jpicker-title">' + MONTHS[jm - 1] + ' ' + toFa(jy) + '</span>';
      h += '<span class="jpicker-nav-group">';
      h += '<button type="button" class="jpicker-nav" data-nav="next-month" title="ماه بعد">‹</button>';
      h += '<button type="button" class="jpicker-nav" data-nav="next-year" title="سال بعد">«</button>';
      h += '</span>';
      h += '</div>';

      // جدول روزها
      h += '<div class="jpicker-grid">';
      for (var w = 0; w < 7; w++) {
        h += '<span class="jpicker-wd">' + WEEKDAYS[w] + '</span>';
      }
      for (var b = 0; b < firstWd; b++) {
        h += '<span class="jpicker-blank"></span>';
      }
      for (var d = 1; d <= daysInMonth; d++) {
        var cls = 'jpicker-day';
        if (today.jy === jy && today.jm === jm && today.jd === d) { cls += ' today'; }
        if (selected && selected.jy === jy && selected.jm === jm && selected.jd === d) { cls += ' selected'; }
        h += '<button type="button" class="' + cls + '" data-day="' + d + '">' + toFa(d) + '</button>';
      }
      h += '</div>';

      // پانوشت
      h += '<div class="jpicker-foot">';
      h += '<button type="button" class="btn btn-small jpicker-btn" data-act="today">امروز</button>';
      h += '<button type="button" class="btn btn-small btn-outline jpicker-btn" data-act="clear">پاک کردن</button>';
      h += '</div>';

      popup.innerHTML = h;
    }

    function open() {
      view = parseValue(input.value) || todayJalali();
      selected = parseValue(input.value);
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

    // کلیک داخل پاپ‌آپ.
    // نکتهٔ کلیدی: e.stopPropagation() تا این کلیک به document listener
    // (که پاپ‌آپ را می‌بندد) نرسد — وگرنه بعد از هر بار render() که innerHTML
    // را عوض می‌کند و دکمهٔ کلیک‌شده از DOM حذف می‌شود، پاپ‌آپ اشتباهاً بسته می‌شد.
    popup.addEventListener('click', function (e) {
      e.stopPropagation();
      var target = e.target;
      if (!target || !target.closest) { return; }

      var navBtn = target.closest('[data-nav]');
      if (navBtn) {
        var nav = navBtn.getAttribute('data-nav');
        if (nav === 'prev-month') { changeMonth(-1); }
        else if (nav === 'next-month') { changeMonth(1); }
        else if (nav === 'prev-year') { changeYear(-1); }
        else if (nav === 'next-year') { changeYear(1); }
        render();
        return;
      }

      var dayBtn = target.closest('[data-day]');
      if (dayBtn) {
        selectDay(view.jy, view.jm, +dayBtn.getAttribute('data-day'));
        return;
      }

      var actBtn = target.closest('[data-act]');
      if (actBtn) {
        var act = actBtn.getAttribute('data-act');
        if (act === 'today') {
          var td = todayJalali();
          view = { jy: td.jy, jm: td.jm, jd: 1 };
          selectDay(td.jy, td.jm, td.jd);
        } else if (act === 'clear') {
          input.value = '';
          selected = null;
          close();
          input.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
    });

    // بستن با کلیک بیرون — robust حتی اگر target از DOM حذف شده باشد
    document.addEventListener('click', function (e) {
      if (!isOpen()) { return; }
      var t = e.target;
      if (!(t && t.closest && t.closest('.jpicker-wrap'))) {
        close();
      }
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
