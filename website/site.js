// BILLFORCE website: small progressive enhancements. Every page works without this file.
(function () {
  'use strict';

  // Report tabs (arrow keys move between them).
  var tabs = Array.prototype.slice.call(document.querySelectorAll('[role="tab"]'));
  function select(tab, focus) {
    tabs.forEach(function (t) {
      var on = t === tab;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
    });
    if (focus) tab.focus();
  }
  tabs.forEach(function (tab, i) {
    tab.addEventListener('click', function () { select(tab, false); });
    tab.addEventListener('keydown', function (e) {
      var next = e.key === 'ArrowRight' ? tabs[(i + 1) % tabs.length] : e.key === 'ArrowLeft' ? tabs[(i - 1 + tabs.length) % tabs.length] : null;
      if (next) { e.preventDefault(); select(next, true); }
    });
  });

  // Click a screenshot to see it full size.
  var viewer = document.getElementById('viewer');
  if (viewer && viewer.showModal) {
    var big = viewer.querySelector('img');
    document.querySelectorAll('img.screen, .paper img').forEach(function (img) {
      img.addEventListener('click', function () {
        big.src = img.currentSrc || img.src;
        big.alt = img.alt;
        viewer.showModal();
      });
    });
    viewer.addEventListener('click', function () { viewer.close(); });
  }

  // The phone menu closes when a link in it is chosen, or on a click outside it.
  var menu = document.querySelector('.menu');
  if (menu) {
    menu.addEventListener('click', function (e) { if (e.target.closest('a')) menu.open = false; });
    document.addEventListener('click', function (e) { if (menu.open && !menu.contains(e.target)) menu.open = false; });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && menu.open) { menu.open = false; menu.querySelector('summary').focus(); } });
  }

  // On phones, a "Start billing free" bar appears once the first call to action has scrolled away.
  var bar = document.querySelector('[data-mobile-cta]');
  var firstCta = document.querySelector('.hero .actions');
  if (bar && firstCta && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      bar.classList.toggle('show', !entries[0].isIntersecting && entries[0].boundingClientRect.top < 0);
    }).observe(firstCta);
  }

  // Sections ease in as they scroll into view.
  var reveals = document.querySelectorAll('.reveal');
  if (reveals.length && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } });
    }, { rootMargin: '0px 0px -8% 0px' });
    reveals.forEach(function (el) { io.observe(el); });
  } else {
    reveals.forEach(function (el) { el.classList.add('in'); });
  }

  // A "Copy" button on each block of Terminal commands.
  if (navigator.clipboard) {
    document.querySelectorAll('pre').forEach(function (pre) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'copy';
      btn.textContent = 'Copy';
      btn.addEventListener('click', function () {
        navigator.clipboard.writeText(pre.querySelector('code').textContent).then(function () {
          btn.textContent = 'Copied';
          setTimeout(function () { btn.textContent = 'Copy'; }, 1500);
        });
      });
      pre.appendChild(btn);
    });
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
