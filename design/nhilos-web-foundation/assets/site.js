/* NHILOS POS - comportamiento compartido del sitio.
   Reveal al scroll, progreso del hilo, navegacion y foco.
   Extraido del artboard 05-home-geo.html el 2026-11-18, contenido identico. */

    // ==========================================================================
    // NHILOS motion orchestration (v2, elevated)
    // Coreografía por fases: carga -> hero secuenciado -> media arranca ->
    // scroll -> reveals en cascada + hilo que se dibuja + progreso de lectura.
    // Toda animación se apaga con prefers-reduced-motion (CSS + guard aquí).
    // ==========================================================================
    (function () {
      var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      var docEl = document.documentElement;

      /* ---- Stagger index: cascada determinista por orden de DOM ---- */
      function assignStagger(scope) {
        var parents = scope.querySelectorAll('.stagger');
        for (var p = 0; p < parents.length; p++) {
          var kids = parents[p].children;
          for (var i = 0; i < kids.length; i++) {
            kids[i].style.setProperty('--stagger-i', Math.min(i, 7));
          }
        }
        var steps = scope.querySelectorAll('.hilo-step');
        for (var s = 0; s < steps.length; s++) {
          steps[s].style.setProperty('--stagger-i', s);
        }
      }
      assignStagger(document);

      /* ---- Hero: entrada secuenciada (badge -> h1 -> lead -> ctas -> bezel -> chips) ---- */
      /* ---- Gate de conexión: un video que se va a abortar no arranca nunca ----
         Con saveData o red lenta (2g/slow-2g) el video queda en su poster;
         el usuario puede arrancarlo por su cuenta si la página ya tenía botón. */
      /* nhilos-video-gate:start */
      function nhilosVideoGate(conn) {
        if (!conn) return true;
        if (conn.saveData) return false;
        var et = conn.effectiveType;
        if (et === '2g' || et === 'slow-2g') return false;
        return true;
      }
      /* nhilos-video-gate:end */
      var videoGateOpen = nhilosVideoGate(navigator.connection || navigator.mozConnection || navigator.webkitConnection);

      /* ---- Único punto de arranque: consulta el gate y prefers-reduced-motion ---- */
      function tryPlay(v) {
        if (reduced || !videoGateOpen) return;
        if (v && v.paused) {
          var p = v.play();
          if (p && p.catch) p.catch(function () {});
        }
      }

      var heroVideo = document.querySelector('.hero video');
      function armHeroVideo() {
        // La media arranca cuando su contenedor terminó de entrar: nunca compite con la coreografía.
        setTimeout(function () {
          tryPlay(heroVideo);
        }, 1150);
      }
      if (reduced || !('IntersectionObserver' in window)) {
        docEl.classList.add('hero-ready');
        // Con preferencia de movimiento reducido la media queda quieta en su primer frame.
        if (heroVideo && !reduced) tryPlay(heroVideo);
        if (heroVideo && reduced) heroVideo.pause();
      } else {
        // Doble rAF: garantiza que el estado inicial pintado sea el pre-animación (sin flash).
        requestAnimationFrame(function () {
          requestAnimationFrame(function () {
            docEl.classList.add('hero-ready');
            armHeroVideo();
          });
        });
      }

      /* ---- Scroll reveals: reveal, stagger y el hilo que se dibuja ---- */
      var revealables = document.querySelectorAll('.reveal, .stagger, .hilo');
      if (reduced || !('IntersectionObserver' in window)) {
        revealables.forEach(function (el) { el.classList.add('is-visible', 'is-drawn'); });
      } else {
        var io = new IntersectionObserver(function (entries) {
          entries.forEach(function (entry) {
            if (!entry.isIntersecting) return;
            entry.target.classList.add('is-visible', 'is-drawn');
            io.unobserve(entry.target); // una sola vez: sin re-entradas que cansan
          });
        }, { threshold: 0, rootMargin: '0px 0px -8% 0px' }); // threshold 0: un ratio fijo nunca se alcanza en elementos más altos que el viewport (p. ej. el FAQ en móvil); revela al entrar, una sola vez
        revealables.forEach(function (el) { io.observe(el); });
      }
      // La coreografía llegó al punto en que el contenido ya se revela solo.
      // Si site.js falla antes de esta línea, el inline del <head> añade
      // `reveal-fallback` en DOMContentLoaded y muestra todo sin animación.
      docEl.classList.add("reveal-ready");

      /* ---- Videos: máximo uno activo en toda la página, arranque por intersección ----
         Con preload="none" nada se descarga hasta que el video entra al viewport
         y el gate de conexión lo autoriza. */
      var videos = Array.prototype.slice.call(document.querySelectorAll('video'));
      if (videos.length && 'IntersectionObserver' in window && !reduced) {
        var vio = new IntersectionObserver(function (entries) {
          entries.forEach(function (entry) {
            var v = entry.target;
            if (entry.intersectionRatio >= 0.12) {
              videos.forEach(function (other) { if (other !== v && !other.paused) other.pause(); });
              tryPlay(v);
            } else if (!v.paused) {
              v.pause();
            }
          });
        }, { threshold: [0, 0.12, 0.5] });
        videos.forEach(function (v) { vio.observe(v); });
        document.addEventListener('visibilitychange', function () {
          if (document.hidden) videos.forEach(function (v) { v.pause(); });
        });
      }

      /* ---- El Hilo: progreso de lectura + elevación del header (rAF-throttled) ---- */
      var bar = document.getElementById('hiloProgress');
      var header = document.querySelector('.site-header');
      var ticking = false;
      function onScroll() {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(function () {
          var max = docEl.scrollHeight - window.innerHeight;
          var t = max > 0 ? Math.min(window.scrollY / max, 1) : 0;
          if (bar) bar.style.transform = 'scaleX(' + t.toFixed(4) + ')';
          if (header) header.classList.toggle('is-scrolled', window.scrollY > 8);
          ticking = false;
        });
      }
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();

      /* ---- Menú móvil accesible ---- */
      var menuBtn = document.querySelector('.mobile-menu-btn');
      var nav = document.getElementById('siteNav');
      if (menuBtn && nav) {
        function setMenu(open) {
          nav.classList.toggle('is-open', open);
          menuBtn.setAttribute('aria-expanded', String(open));
          menuBtn.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
          // El menú sostiene la página: sin scroll detrás mientras está abierto
          document.body.classList.toggle('is-menu-locked', open);
        }
        menuBtn.addEventListener('click', function () {
          setMenu(!nav.classList.contains('is-open'));
        });
        nav.addEventListener('click', function (e) {
          if (e.target.closest('a')) setMenu(false);
        });
        document.addEventListener('click', function (e) {
          if (nav.classList.contains('is-open') && !e.target.closest('.site-header')) setMenu(false);
        });
        document.addEventListener('keydown', function (e) {
          if (e.key === 'Escape' && nav.classList.contains('is-open')) { setMenu(false); menuBtn.focus(); }
        });
        window.addEventListener('resize', function () {
          if (window.innerWidth > 900 && nav.classList.contains('is-open')) setMenu(false);
        });
      }

      /* ---- Menú de escritorio: grupos desplegables accesibles ----
         La etiqueta es un botón real: Enter o Espacio alternan (clic del botón),
         Escape cierra y devuelve el foco al botón, y el estado (is-open + aria-expanded)
         sincroniza con el hover para que el chevron y los lectores de pantalla nunca
         mientan. Sin manejadores inline: la CSP va por hash. */
      var navGroups = Array.prototype.slice.call(document.querySelectorAll('.nav-group'));
      function setGroupOpen(group, open) {
        group.classList.toggle('is-open', open);
        var label = group.querySelector('.nav-group-label');
        if (label) label.setAttribute('aria-expanded', String(open));
      }
      function isDesktopNav() { return window.innerWidth > 900; }
      navGroups.forEach(function (group) {
        var label = group.querySelector('.nav-group-label');
        if (!label) return;
        label.addEventListener('click', function () {
          // En móvil los grupos son encabezados de sección con panel siempre visible
          if (!isDesktopNav()) return;
          var willOpen = !group.classList.contains('is-open');
          navGroups.forEach(function (other) {
            if (other !== group && other.classList.contains('is-open')) setGroupOpen(other, false);
          });
          setGroupOpen(group, willOpen);
        });
        // El hover abre como hoy; la clase de estado lo refleja para chevron y aria
        group.addEventListener('mouseenter', function () {
          if (!isDesktopNav()) return;
          setGroupOpen(group, true);
        });
        group.addEventListener('mouseleave', function () {
          if (!isDesktopNav()) return;
          setGroupOpen(group, false);
        });
        group.addEventListener('focusout', function (e) {
          if (!isDesktopNav()) return;
          if (!e.relatedTarget || !group.contains(e.relatedTarget)) setGroupOpen(group, false);
        });
        document.addEventListener('keydown', function (e) {
          if (e.key === 'Escape' && isDesktopNav() && group.classList.contains('is-open') && group.contains(document.activeElement)) {
            setGroupOpen(group, false);
            label.focus();
          }
        });
      });
      function syncGroupsToViewport() {
        var desktop = isDesktopNav();
        navGroups.forEach(function (group) {
          if (desktop) {
            // Volviendo a escritorio ningún grupo queda abierto de una sesión móvil
            if (group.classList.contains('is-open')) setGroupOpen(group, false);
          } else {
            // En móvil los paneles son siempre visibles: el estado real es abierto
            setGroupOpen(group, true);
          }
        });
      }
      if (!isDesktopNav()) syncGroupsToViewport();
      window.addEventListener('resize', syncGroupsToViewport);
    })();

    /* ---- Spine: índice tipo libro (ubicación + navegación) ---- */
    (function () {
      var spine = document.getElementById('spineNav');
      var progress = document.getElementById('spineProgress');
      var links = Array.prototype.slice.call(spine.querySelectorAll('a[data-target]'));
      var sections = links.map(function (a) { return document.getElementById(a.getAttribute('data-target')); }).filter(Boolean);

      // Visibilidad: aparece al pasar el hero, se oculta al volver arriba
      var spineShown = false;
      function updateSpineVisibility() {
        var should = window.scrollY > window.innerHeight * 0.55;
        if (should !== spineShown) {
          spineShown = should;
          spine.classList.toggle('is-visible', should);
        }
      }

      function setCurrent(id) {
        links.forEach(function (a) {
          a.classList.toggle('is-current', a.getAttribute('data-target') === id);
        });
      }

      if ('IntersectionObserver' in window) {
        var sio = new IntersectionObserver(function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) setCurrent(entry.target.id);
          });
        }, { rootMargin: '-38% 0px -46% 0px' });
        sections.forEach(function (s) { sio.observe(s); });
      }

      // Progress dentro del track (según sección visible relativa a la lista)
      var ticking = false;
      window.addEventListener('scroll', function () {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(function () {
          var viewportMid = window.scrollY + window.innerHeight * 0.45;
          var idx = 0;
          for (var i = 0; i < sections.length; i++) {
            if (sections[i].offsetTop <= viewportMid) idx = i;
          }
          if (progress) progress.style.transform = 'scaleY(' + ((idx + 1) / sections.length).toFixed(3) + ')';
          updateSpineVisibility();
          ticking = false;
        });
      }, { passive: true });
      updateSpineVisibility();

      // Volver arriba desde el spine
      var topLink = spine.querySelector('.spine-top');
      if (topLink) topLink.addEventListener('click', function (e) {
        e.preventDefault();
        window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      });
    })();

    /* ---- Back to top flotante ---- */
    (function () {
      var btn = document.getElementById('backTop');
      var shown = false;
      function update() {
        var should = window.scrollY > window.innerHeight * 0.9;
        if (should !== shown) {
          shown = should;
          btn.classList.toggle('is-visible', should);
        }
      }
      var ticking = false;
      window.addEventListener('scroll', function () {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(function () { update(); ticking = false; });
      }, { passive: true });
      update();
      btn.addEventListener('click', function () {
        window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      });
    })();

    /* ---- Formulario de demo: validación accesible + WhatsApp handoff ---- */
    (function () {
      var form = document.getElementById('nhilosDemoForm');
      if (!form) return;

      function showError(input, show) {
        if (!input) return;
        var err = form.querySelector('[data-error-for="' + input.id + '"]');
        if (err) err.hidden = !show;
        input.classList.toggle('is-invalid', show);
        input.setAttribute('aria-invalid', show ? 'true' : 'false');
      }

      function groupOk(name, errKey) {
        var any = form.querySelector('input[name="' + name + '"]');
        if (!any) return true;
        var chosen = form.querySelector('input[name="' + name + '"]:checked');
        var err = form.querySelector('[data-error-for="' + errKey + '"]');
        if (err) err.hidden = !!chosen;
        return !!chosen;
      }

      var BASE_VALIDATED = { contactName: true, businessName: true, contactPhone: true, contactEmail: true };
      var BASE_MSG_KEYS = {
        businessName: true,
        businessType: true,
        terminalCount: true,
        demoPriority: true,
        contactName: true,
        contactPhone: true,
        contactEmail: true
      };

      function getExtraRequiredInputs() {
        var reqs = Array.prototype.slice.call(form.querySelectorAll('[required]'));
        return reqs.filter(function (el) {
          return el.type !== 'radio' && !BASE_VALIDATED[el.name];
        });
      }

      function validate() {
        var ok = true;
        var btOk = groupOk('businessType', 'businessType'); ok = ok && btOk;
        var prOk = groupOk('demoPriority', 'demoPriority'); ok = ok && prOk;
        var name = form.contactName, biz = form.businessName, phone = form.contactPhone, email = form.contactEmail;
        if (name) {
          var nameOk = name.value.trim().length >= 2;
          showError(name, !nameOk); ok = ok && nameOk;
        }
        if (biz) {
          var bizOk = biz.value.trim().length >= 2;
          showError(biz, !bizOk); ok = ok && bizOk;
        }
        if (phone) {
          var digits = phone.value.replace(/\D/g, '');
          var phoneOk = digits.length >= 8;
          showError(phone, !phoneOk); ok = ok && phoneOk;
        }
        if (email) {
          var emailOk = !email.value.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim());
          showError(email, !emailOk); ok = ok && emailOk;
        }
        getExtraRequiredInputs().forEach(function (input) {
          var valid = input.value.trim().length >= 2;
          showError(input, !valid);
          ok = ok && valid;
        });
        return ok;
      }

      ['contactName', 'businessName', 'contactPhone', 'contactEmail'].forEach(function (id) {
        var input = form[id];
        if (!input) return;
        input.addEventListener('input', function () {
          if (input.classList.contains('is-invalid')) validate();
        });
      });
      getExtraRequiredInputs().forEach(function (input) {
        input.addEventListener('input', function () {
          if (input.classList.contains('is-invalid')) validate();
        });
      });

      function handleSubmit(e) {
        e.preventDefault();
        if (!validate()) {
          var firstBad = form.querySelector('.is-invalid') || form.querySelector('input[name="businessType"]');
          if (firstBad) firstBad.focus();
          return;
        }
        var data = new FormData(form);
        var msg = 'Hola NHILOS, quiero solicitar una demo.\n' +
          'Negocio: ' + data.get('businessName') + ' (' + data.get('businessType') + ')\n' +
          'Terminales: ' + (data.get('terminalCount') || '1 terminal') + '\n' +
          'Prioridad: ' + data.get('demoPriority') + '\n' +
          'Nombre: ' + data.get('contactName') + '\n' +
          'Teléfono: ' + data.get('contactPhone') +
          (data.get('contactEmail') ? '\nCorreo: ' + data.get('contactEmail') : '');
        var extra = {};
        data.forEach(function (value, key) {
          if (BASE_MSG_KEYS[key]) return;
          var clean = String(value == null ? '' : value).trim();
          if (!clean) return;
          var el = form[key] || form.querySelector('[name="' + key + '"]');
          var label = (el && el.getAttribute && el.getAttribute('data-msg-label')) || key;
          msg += '\n' + label + ': ' + clean;
          extra[key] = clean;
        });
        if (typeof window.__nhilosTrackLead === 'function') {
          window.__nhilosTrackLead({
            businessName: data.get('businessName'),
            businessType: data.get('businessType'),
            terminalCount: data.get('terminalCount') || '1 terminal',
            demoPriority: data.get('demoPriority'),
            contactName: data.get('contactName'),
            contactPhone: data.get('contactPhone'),
            contactEmail: data.get('contactEmail') || '',
            extra: extra
          });
        }
        window.open('https://wa.me/50581948526?text=' + encodeURIComponent(msg), '_blank', 'noopener');
      }
      // El submit nativo queda bloqueado también vía Enter (con JS activo) y el
      // remitente ya no es un botón de submit: con JS desactivado el formulario
      // no navega y solo queda el enlace directo dentro de <noscript>.
      form.addEventListener('submit', handleSubmit);
      var sendBtn = form.querySelector('button.form-submit');
      if (sendBtn) sendBtn.addEventListener('click', handleSubmit);
    })();
  

    /* ---- Capturas ampliables: <dialog> nativo ----
       La miniatura del hilo se dibuja a ~286 px y su texto no se lee; el clic abre
       la captura completa. <dialog> da foco atrapado, Escape y backdrop sin JS extra.
       Sin soporte o sin JS el <a href> abre la imagen sola: nunca hay un callejon. */
    (function () {
      var shots = Array.prototype.slice.call(document.querySelectorAll('a.shot[data-shot]'));
      if (!shots.length || typeof document.createElement('dialog').showModal !== 'function') return;
      var docEl = document.documentElement;

      var dlg = document.createElement('dialog');
      dlg.className = 'shot-dialog';
      dlg.setAttribute('aria-label', 'Captura ampliada');
      dlg.innerHTML =
        '<button type="button" class="shot-close" aria-label="Cerrar captura">' +
        '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>' +
        '</button>' +
        '<figure class="shot-figure"><img alt=""><figcaption></figcaption></figure>';
      document.body.appendChild(dlg);

      var img = dlg.querySelector('img');
      var cap = dlg.querySelector('figcaption');
      var closeBtn = dlg.querySelector('.shot-close');
      var lastFocus = null;

      function close() { if (dlg.open) dlg.close(); }

      shots.forEach(function (a) {
        a.addEventListener('click', function (e) {
          e.preventDefault();
          var source = a.querySelector('img');
          lastFocus = a;
          img.src = a.getAttribute('href');
          img.alt = source ? source.alt : (a.getAttribute('data-shot') || '');
          cap.textContent = a.getAttribute('data-shot') || '';
          dlg.showModal();
          // showModal no congela el fondo: se congela aquí para que la captura no se mueva
          docEl.classList.add('shot-open');
        });
      });

      closeBtn.addEventListener('click', close);
      dlg.addEventListener('click', function (e) { if (e.target === dlg) close(); });
      dlg.addEventListener('close', function () {
        docEl.classList.remove('shot-open');
        if (lastFocus) lastFocus.focus();
      });
    })();

    /* ---- FAQ: acordeón donde la retícula se apila (≤900px) ----
       En una columna, diez respuestas abiertas empujan el CTA varias pantallas.
       El JS monta un disclosure por pregunta; el HTML fuente no cambia, así que
       sin JS todas las respuestas siguen visibles y el contenido indexable es el
       mismo. En escritorio se desmonta y queda el grid de dos columnas. */
    (function () {
      var grids = Array.prototype.slice.call(document.querySelectorAll('.faq-cells, .faq-grid'));
      if (!grids.length) return;
      var mq = window.matchMedia ? window.matchMedia('(max-width: 900px)') : null;
      if (!mq) return;
      var mounted = false;
      var seq = 0;

      function mount() {
        if (mounted) return;
        mounted = true;
        grids.forEach(function (grid) {
          grid.classList.add('faq-accordion');
          Array.prototype.forEach.call(grid.children, function (cell, idx) {
            var h3 = cell.querySelector('h3');
            var p = cell.querySelector('p');
            if (!h3 || !p || h3.querySelector('button')) return;
            if (!p.id) p.id = 'faq-a-' + (++seq);
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'faq-q';
            btn.setAttribute('aria-controls', p.id);
            btn.setAttribute('aria-expanded', idx === 0 ? 'true' : 'false');
            while (h3.firstChild) btn.appendChild(h3.firstChild);
            h3.appendChild(btn);
            cell.classList.toggle('is-open', idx === 0);
            btn.addEventListener('click', function () {
              var open = btn.getAttribute('aria-expanded') === 'true';
              btn.setAttribute('aria-expanded', String(!open));
              cell.classList.toggle('is-open', !open);
            });
          });
        });
      }

      function unmount() {
        if (!mounted) return;
        mounted = false;
        grids.forEach(function (grid) {
          grid.classList.remove('faq-accordion');
          Array.prototype.forEach.call(grid.children, function (cell) {
            var btn = cell.querySelector('button.faq-q');
            var h3 = cell.querySelector('h3');
            if (btn && h3) {
              while (btn.firstChild) h3.appendChild(btn.firstChild);
              btn.parentNode.removeChild(btn);
            }
            cell.classList.remove('is-open');
          });
        });
      }

      function sync() { if (mq.matches) mount(); else unmount(); }
      sync();
      if (typeof mq.addEventListener === 'function') mq.addEventListener('change', sync);
      else if (typeof mq.addListener === 'function') mq.addListener(sync);
    })();

    /* ---- Telemetría propia y captura de leads (first-party D1) ---- */
    (function () {
      var UTM_KEY = 'nhilos_utm_v1';
      var utm = { utm_source: '', utm_medium: '', utm_campaign: '' };
      try {
        var saved = sessionStorage.getItem(UTM_KEY);
        if (saved) utm = Object.assign(utm, JSON.parse(saved));
        var params = new URLSearchParams(window.location.search || '');
        var changed = false;
        ['utm_source', 'utm_medium', 'utm_campaign'].forEach(function (k) {
          var v = params.get(k);
          if (v) { utm[k] = v.slice(0, 120); changed = true; }
        });
        if (changed) sessionStorage.setItem(UTM_KEY, JSON.stringify(utm));
      } catch (_) {}

      function deviceType() {
        return window.innerWidth <= 768 ? 'mobile' : 'desktop';
      }

      function sendFirstParty(url, payload) {
        try {
          var body = JSON.stringify(payload);
          if (navigator.sendBeacon) {
            var ok = navigator.sendBeacon(url, new Blob([body], { type: 'application/json' }));
            if (ok) return;
          }
          if (window.fetch) {
            fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: body,
              keepalive: true
            }).catch(function () {});
          }
        } catch (_) {}
      }

      function trackEvent(eventType, ctaLabel, dataEvent) {
        if (navigator.doNotTrack === '1' || window.doNotTrack === '1') return;
        sendFirstParty('/api/events', {
          event_type: eventType,
          path: window.location.pathname || '/',
          referrer: document.referrer || '',
          utm_source: utm.utm_source || '',
          utm_medium: utm.utm_medium || '',
          utm_campaign: utm.utm_campaign || '',
          cta_label: ctaLabel || '',
          device_type: deviceType()
        });
        if (eventType !== 'page_view' && typeof window.gtag === 'function') {
          try {
            window.gtag('event', eventType, {
              cta_label: ctaLabel || '',
              data_event: dataEvent || '',
              page_path: window.location.pathname || '/',
              device_type: deviceType(),
              transport_type: 'beacon'
            });
          } catch (_) {}
        }
      }

      window.__nhilosTrackLead = function (lead) {
        sendFirstParty('/api/leads', Object.assign({}, lead, {
          sourcePath: window.location.pathname || '/',
          referrer: document.referrer || '',
          utm_source: utm.utm_source || '',
          utm_medium: utm.utm_medium || '',
          utm_campaign: utm.utm_campaign || ''
        }));
        trackEvent('demo_form_submit', 'nhilosDemoForm', 'demo_form_submit');
      };

      trackEvent('page_view', '');

      document.addEventListener('click', function (e) {
        var link = e.target && e.target.closest ? e.target.closest('a[href]') : null;
        if (!link) return;
        var href = link.getAttribute('href') || '';
        var label = (link.textContent || '').trim().slice(0, 100);
        var dataEvent = link.getAttribute('data-event') || '';
        if (href.indexOf('wa.me/') !== -1) {
          trackEvent('whatsapp_click', label || 'whatsapp', dataEvent);
        } else if (href === '#demo' || href.indexOf('/demo/') !== -1) {
          trackEvent('demo_cta_click', label || href, dataEvent);
        }
      }, { passive: true });
    })();
