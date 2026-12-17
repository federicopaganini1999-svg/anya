/* =====================================================================
 * ANYA - ponte per la versione WEB (iPhone, ma anche PC e Android da browser)
 *
 * Fa le veci del guscio Android: crea window.AnyaNativo con gli stessi metodi, cosi' anya.js
 * resta identico su tutte le piattaforme.
 *
 *   - Accesso Google: reindirizzamento alla pagina di Google e ritorno (niente popup, che sull'iPhone
 *     installato sulla Home non funzionano bene). Permesso: solo drive.file.
 *   - Selettore file: Google Picker per il web (per unirsi a un foglio condiviso).
 *   - Pagamenti: li porta il comando "Transazione" dell'app Comandi dell'iPhone, che apre
 *     ...?pagamento=1&importo=23,40&negozio=Esselunga
 *
 * Se config.js non ha ancora l'ID client, la pagina parte in MODALITA' PROVA (niente ponte).
 * ===================================================================== */
'use strict';
(function () {
  const C = window.ANYA_WEB || {};
  const AMBITO = 'https://www.googleapis.com/auth/drive.file';
  const qui = location.origin + location.pathname.replace(/index\.html$/, '');

  // ------------------------------------------------------------- pagamento arrivato dal comando iPhone
  function importo(s) {
    s = String(s || '').replace(/[^\d,.-]/g, '');
    if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
    const v = parseFloat(s);
    return v > 0 ? Math.round(v * 100) / 100 : null;
  }
  function leggi(k, d) { try { return JSON.parse(localStorage.getItem(k) || d); } catch (e) { return JSON.parse(d); } }
  function scrivi(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* niente */ } }

  const q = new URLSearchParams(location.search);
  if (q.get('pagamento') && localStorage.getItem('anyaPagSpenti') === '1') {
    sessionStorage.setItem('anyaAvviso', 'I pagamenti Apple Pay automatici sono spenti: questo non l\'ho segnato. Riaccendili nelle Impostazioni.');
    history.replaceState(null, '', qui + location.hash);
  } else if (q.get('pagamento')) {
    const imp = importo(q.get('importo'));
    const neg = (q.get('negozio') || '').trim().slice(0, 40);
    if (imp) {
      scrivi('anyaComandoOk', Date.now());   // il comando funziona: non riproporre la guida
      const coda = leggi('anyaCodaWeb', '[]');
      // il comando a volte parte due volte: lo stesso pagamento entro 5 minuti si conta una volta
      const doppio = coda.some(p => p.importo === imp && p.negozio === neg && Date.now() - p.quando < 5 * 60e3);
      if (!doppio) {
        coda.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 10), quando: Date.now(), app: 'apple-pay', nomeApp: 'Apple Pay' + (q.get('carta') ? ' · ' + q.get('carta') : ''), importo: imp, negozio: neg, fidata: true });
        scrivi('anyaCodaWeb', coda);
      }
    } else {
      sessionStorage.setItem('anyaAvviso', 'Il comando non mi ha passato l\'importo: segna questa spesa a mano.');
    }
    history.replaceState(null, '', qui + location.hash);
  }

  // ------------------------------------------------------------- ritorno dall'accesso Google
  let dopo = '';
  if (location.hash.includes('access_token=') || location.hash.includes('error=')) {
    const h = new URLSearchParams(location.hash.slice(1));
    const stato = h.get('state') || '';
    const atteso = sessionStorage.getItem('anyaStato') || '';
    if (stato && stato === atteso) {
      if (h.get('access_token')) {
        scrivi('anyaTok', { t: h.get('access_token'), scad: Date.now() + (Number(h.get('expires_in')) || 3600) * 1000 - 120e3 });
        dopo = stato.split('.')[0];
      } else if (h.get('error') && stato.split('.')[1] !== 'zitto') {
        sessionStorage.setItem('anyaAvviso', 'Accesso Google non completato.');
      }
    }
    sessionStorage.removeItem('anyaStato');
    history.replaceState(null, '', qui);
  }

  if (!C.clientId) return;          // non ancora configurata: anya.js partira' in modalita' prova

  const tokenValido = () => { const t = leggi('anyaTok', 'null'); return t && t.scad > Date.now() ? t.t : ''; };

  /** Va alla pagina di accesso di Google. dopo = cosa fare al ritorno; zitto = senza schermate se possibile */
  function accedi(azione, zitto) {
    const stato = (azione || 'nulla') + '.' + (zitto ? 'zitto' : 'utente') + '.' + Math.random().toString(36).slice(2);
    sessionStorage.setItem('anyaStato', stato);
    const p = new URLSearchParams({
      client_id: C.clientId, redirect_uri: qui, response_type: 'token', scope: AMBITO,
      include_granted_scopes: 'true', state: stato,
    });
    if (zitto) p.set('prompt', 'none');
    location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + p;
  }

  // ------------------------------------------------------------- selettore file Google (web)
  function carica(src) {
    return new Promise((ok, ko) => {
      if (document.querySelector(`script[src="${src}"]`)) return ok();
      const s = document.createElement('script');
      s.src = src; s.async = true; s.onload = ok; s.onerror = () => ko(new Error('Non riesco a caricare ' + src));
      document.head.appendChild(s);
    });
  }
  async function selettore() {
    await carica('https://apis.google.com/js/api.js');
    await new Promise(ok => window.gapi.load('picker', ok));
    const g = window.google.picker;
    return new Promise(ok => {
      const vista = new g.DocsView(g.ViewId.SPREADSHEETS).setMode(g.DocsViewMode.LIST);
      const p = new g.PickerBuilder()
        .addView(vista)
        .setOAuthToken(tokenValido())
        .setDeveloperKey(C.apiKey || '')
        .setAppId(C.appId || '')
        .setTitle('Scegli il foglio di Anya ("Anya · Spese di …")')
        .setLocale('it')
        .setCallback(d => {
          if (d.action === g.Action.PICKED) ok(d.docs.map(x => x.id).join(','));
          else if (d.action === g.Action.CANCEL) ok('');
        })
        .build();
      p.setVisible(true);
    });
  }

  // ------------------------------------------------------------- il ponte
  const risposta = (fn, ...a) => setTimeout(() => window[fn] && window[fn](...a), 0);

  window.AnyaNativo = {
    piattaforma: 'web',

    token(id) {
      const t = tokenValido();
      risposta('__anyaToken', id, t, t ? '' : 'ACCEDI');
    },
    haToken: () => !!tokenValido(),
    accedi,
    /** cosa fare dopo essere tornati dall'accesso Google (una volta sola) */
    dopo() { const d = dopo; dopo = ''; return d; },
    avvisoIniziale() { const a = sessionStorage.getItem('anyaAvviso') || ''; sessionStorage.removeItem('anyaAvviso'); return a; },

    scegliFoglio(id) {
      if (!tokenValido()) { risposta('__anyaFoglio', id, '', '', 'ACCEDI'); return; }
      selettore()
        .then(f => risposta('__anyaFoglio', id, f, tokenValido(), f ? '' : 'Non hai scelto nessun foglio.'))
        .catch(e => risposta('__anyaFoglio', id, '', '', e.message));
    },

    http(id, metodo, url, intestazioni, corpo) {
      fetch(url, { method: metodo, headers: JSON.parse(intestazioni || '{}'), body: corpo && metodo !== 'GET' ? corpo : undefined })
        .then(r => r.text().then(t => risposta('__anyaRisposta', id, r.status, t)))
        .catch(e => risposta('__anyaRisposta', id, 0, String(e)));
    },

    leggiCoda: () => JSON.stringify(leggi('anyaCodaWeb', '[]')),
    confermaCoda(idsJson) {
      let via = [];
      try { via = JSON.parse(idsJson) || []; } catch (e) { return; }
      scrivi('anyaCodaWeb', leggi('anyaCodaWeb', '[]').filter(p => !via.includes(p.id)));
    },
    svuotaCoda() {
      const c = leggi('anyaCodaWeb', '[]');
      scrivi('anyaCodaWeb', []);
      return JSON.stringify(c);
    },
    simula() {
      const es = [['Esselunga', 23.4], ['Bar Centrale', 4.2], ['Q8 Via Roma', 45]][Math.floor(Math.random() * 3)];
      const c = leggi('anyaCodaWeb', '[]');
      c.push({ id: Math.random().toString(36).slice(2, 10), quando: Date.now(), app: 'apple-pay', nomeApp: 'Apple Pay (prova)', importo: es[1], negozio: es[0], fidata: true, prova: true });
      scrivi('anyaCodaWeb', c);
      risposta('__anyaAggiorna');
    },

    // sul web le notifiche non si leggono: i pagamenti arrivano dal comando iPhone
    ascoltoAttivo: () => true,
    avvisiPermessi: () => true,
    apriPermessoNotifiche() { },
    chiediAvvisi() { },
    impostaApp() { },
    elencoApp: () => '{}',

    pagamentiAccesi: () => localStorage.getItem('anyaPagSpenti') !== '1',
    accendiPagamenti(si) { if (si) localStorage.removeItem('anyaPagSpenti'); else localStorage.setItem('anyaPagSpenti', '1'); },
    comandoFatto: () => Number(leggi('anyaComandoFatto', '0')) || 0,
    segnaComandoFatto(si) { if (si) scrivi('anyaComandoFatto', Date.now()); else localStorage.removeItem('anyaComandoFatto'); },
    comandoCollegato: () => Number(leggi('anyaComandoOk', '0')) || 0,
    linkComando: () => qui + '?pagamento=1&importo=',
    apriLink(url) { if (/^https:\/\//.test(url)) window.open(url, '_blank', 'noopener'); },
  };

  // torna "in primo piano": rileggi (pagamenti arrivati, spese del partner)
  document.addEventListener('visibilitychange', () => { if (!document.hidden && window.__anyaAggiorna) window.__anyaAggiorna(); });

  if ('serviceWorker' in navigator) {
    // quando arriva una versione nuova dell'app, ricarica da sola una volta (solo se c'era gia' quella vecchia)
    const cera = !!navigator.serviceWorker.controller;
    let ricaricata = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (cera && !ricaricata) { ricaricata = true; location.reload(); } });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
      .then(r => { r.update(); document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update(); }); })
      .catch(() => { /* va bene anche senza */ });
  }
})();
