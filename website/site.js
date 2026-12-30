/* BILLFORCE website: small touches around the 3D hero (machine.js). Works without it too. */
(function () {
  'use strict';
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var fine = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  // Header turns solid after the hero; thin progress bar at the top.
  var top = document.querySelector('[data-top]');
  var bar = document.querySelector('[data-progress]');
  var ticking = false;
  function onScroll() {
    ticking = false;
    var y = window.scrollY || 0;
    if (top) top.classList.toggle('solid', y > 40);
    if (bar) {
      var max = document.documentElement.scrollHeight - window.innerHeight;
      bar.style.transform = 'scaleX(' + (max > 0 ? Math.min(1, y / max) : 0) + ')';
    }
  }
  window.addEventListener('scroll', function () {
    if (!ticking) { ticking = true; requestAnimationFrame(onScroll); }
  }, { passive: true });
  onScroll();

  // The menu closes after a link is chosen.
  var menu = document.querySelector('.menu');
  if (menu) {
    menu.addEventListener('click', function (e) {
      if (e.target.closest('a')) menu.removeAttribute('open');
    });
    document.addEventListener('click', function (e) {
      if (menu.open && !menu.contains(e.target)) menu.removeAttribute('open');
    });
  }

  // Sections slide in as they come into view.
  var reveals = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window && !reduce) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        en.target.classList.add('in');
        io.unobserve(en.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    reveals.forEach(function (el, i) {
      var sib = el.parentElement ? Array.prototype.indexOf.call(el.parentElement.children, el) : 0;
      el.style.setProperty('--d', Math.min(sib, 6) * 70 + 'ms');
      io.observe(el);
    });
  } else {
    reveals.forEach(function (el) { el.classList.add('in'); });
  }

  // Cards tilt toward the pointer, with a light glare.
  if (fine && !reduce) {
    document.querySelectorAll('[data-tilt]').forEach(function (card) {
      var raf = 0;
      card.addEventListener('pointermove', function (e) {
        var r = card.getBoundingClientRect();
        var x = (e.clientX - r.left) / r.width;
        var y = (e.clientY - r.top) / r.height;
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(function () {
          card.style.setProperty('--rx', ((0.5 - y) * 8).toFixed(2) + 'deg');
          card.style.setProperty('--ry', ((x - 0.5) * 10).toFixed(2) + 'deg');
          card.style.setProperty('--mx', (x * 100).toFixed(1) + '%');
          card.style.setProperty('--my', (y * 100).toFixed(1) + '%');
          card.classList.add('tilting');
        });
      });
      card.addEventListener('pointerleave', function () {
        cancelAnimationFrame(raf);
        card.style.setProperty('--rx', '0deg');
        card.style.setProperty('--ry', '0deg');
        card.classList.remove('tilting');
      });
    });
  }

  // The ₹0 coin follows the pointer a little.
  var coin = document.querySelector('[data-coin]');
  if (coin && fine && !reduce) {
    document.addEventListener('pointermove', function (e) {
      coin.style.setProperty('--tilt', ((e.clientY / window.innerHeight - 0.5) * -24).toFixed(1) + 'deg');
    }, { passive: true });
  }

  // Terminal lines type themselves out.
  function type(pre) {
    if (!pre) return;
    var full = pre.getAttribute('data-full') || pre.textContent;
    pre.setAttribute('data-full', full);
    if (reduce) { pre.textContent = full; return; }
    clearInterval(pre._t);
    var i = 0;
    pre.textContent = '';
    pre.classList.add('typing');
    pre._t = setInterval(function () {
      i += full.charAt(i) === '\n' ? 1 : 2;
      pre.textContent = full.slice(0, i);
      if (i >= full.length) { clearInterval(pre._t); pre.classList.remove('typing'); }
    }, 28);
  }
  var typed = new WeakSet();
  if ('IntersectionObserver' in window) {
    var tio = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting && !typed.has(en.target)) { typed.add(en.target); type(en.target); }
      });
    }, { threshold: 0.4 });
    document.querySelectorAll('[data-type]').forEach(function (p) { tio.observe(p); });
  }

  // Online / offline switch (arrow keys move between the two).
  var tabs = Array.prototype.slice.call(document.querySelectorAll('[data-tab]'));
  function select(tab, focus) {
    tabs.forEach(function (t) {
      var on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      var panel = document.getElementById(t.getAttribute('aria-controls'));
      if (panel) panel.hidden = !on;
      if (on && panel) type(panel.querySelector('[data-type]'));
    });
    var sw = tab.closest('.switch');
    if (sw) sw.setAttribute('data-on', tab.getAttribute('data-tab'));
    if (focus) tab.focus();
  }
  tabs.forEach(function (t, i) {
    t.addEventListener('click', function () { select(t); });
    t.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        select(tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length], true);
      }
    });
  });
  // Links to #offline / #online open that tab.
  function fromHash() {
    var h = location.hash.replace('#', '');
    var t = tabs.filter(function (x) { return x.getAttribute('data-tab') === h; })[0];
    if (t) { select(t); var s = document.getElementById('start'); if (s) s.scrollIntoView(); }
  }
  window.addEventListener('hashchange', fromHash);
  fromHash();

  // On phones, a small bar with both buttons appears once the hero buttons scroll away.
  var mobileCta = document.querySelector('[data-mobile-cta]');
  var heroActions = document.querySelector('[data-hero-actions]');
  if (mobileCta && heroActions && 'IntersectionObserver' in window) {
    var foot = document.querySelector('.foot-cta');
    var heroGone = false;
    var footIn = false;
    var sync = function () { mobileCta.hidden = !(heroGone && !footIn); };
    new IntersectionObserver(function (e) { heroGone = !e[0].isIntersecting; sync(); }).observe(heroActions);
    if (foot) new IntersectionObserver(function (e) { footIn = e[0].isIntersecting; sync(); }).observe(foot);
  }

  // Show the version, size and date of the latest installer (the static text stays if GitHub cannot be reached).
  var lines = document.querySelectorAll('[data-release]');
  if (lines.length && window.fetch) {
    fetch('https://api.github.com/repos/ajfan6T/billforce-releases/releases/latest', { headers: { Accept: 'application/vnd.github+json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (rel) {
        if (!rel || !rel.assets) return;
        var exe = rel.assets.filter(function (a) { return a.name === 'Billforce-Setup.exe'; })[0];
        if (!exe) return;
        var version = String(rel.tag_name || '').replace(/^v/, '');
        var size = Math.round(exe.size / 1048576) + ' MB';
        var date = new Date(exe.updated_at || rel.published_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
        var text = 'Version ' + version + ' · ' + size + ' · updated ' + date + ' · Windows 10 or 11 (64-bit)';
        for (var i = 0; i < lines.length; i++) lines[i].textContent = text;
      })
      .catch(function () {});
  }
})();
