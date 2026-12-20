/* =====================================================================
 * ANYA - spese di casa senza fatica (versione 0.14)
 *
 * Paghi col telefono -> Anya vede la notifica (Wallet, banca) -> "dove la metto?" con i tasti.
 * Tutto si usa DENTRO l'app (oggi, riepilogo del mese, saldo di coppia). Il foglio Google lavora
 * dietro le quinte: e' il backup e il "punto d'incontro" tra due telefoni.
 *
 *   - Ogni spesa si salva PRIMA sul telefono e va in una coda di invio: funziona anche senza rete.
 *   - Sincronizza = invia la coda al foglio, poi rilegge il foglio (cosi' vedi anche le spese del partner).
 *   - Persone e categorie stanno nella scheda nascosta "Anya" del foglio: uguali su tutti i telefoni.
 *   - Il partner si unisce cosi': tu lo inviti (email) -> lui installa Anya -> "Ho già un foglio"
 *     -> sceglie il foglio dal selettore di Google (Anya vede solo quel file).
 *
 * Aperta in un browser (senza il guscio Android) parte in MODALITA' PROVA: niente Google, niente notifiche.
 * ===================================================================== */
'use strict';
(function () {

  const N = window.AnyaNativo || null;
  const PROVA = !N;
  const VERSIONE = '0.14';
  const WEB = !!(N && N.piattaforma === 'web');   // versione web (iPhone): pagamenti dal comando, accesso Google a reindirizzamento
  const $app = document.getElementById('app');

  const CATEGORIE_BASE = [
    ['spesa', '🛒', 'Spesa'], ['bar', '🍽️', 'Ristoranti e bar'], ['benzina', '⛽', 'Benzina'],
    ['casa', '🏠', 'Casa'], ['bollette', '💡', 'Bollette'], ['salute', '💊', 'Salute'],
    ['trasporti', '🚗', 'Auto e trasporti'], ['svago', '🎉', 'Svago'], ['vestiti', '👕', 'Abbigliamento'],
    ['animali', '🐾', 'Animali'], ['regali', '🎁', 'Regali'], ['altro', '📦', 'Altro'],
  ].map(([id, emoji, nome]) => ({ id, emoji, nome, comune: true }));
  const BASE_ATTIVE = ['spesa', 'bar', 'benzina', 'casa', 'bollette', 'salute', 'svago', 'altro'];
  const PAREGGIO = 'Pareggio';
  const INTESTAZIONE = ['ID', 'Data', 'Mese', 'Importo', 'Negozio', 'Categoria', 'Chi', 'Da dove', 'Nota', 'Tipo', 'Da dividere'];

  // ------------------------------------------------------------------ stato salvato sul telefono
  function nuovo() {
    return {
      versione: 2, config: null, attesa: [], movimenti: [], coda: [], abitudini: {}, soglia: 3,
      ultimaSinc: 0, erroreSinc: '',
    };
  }
  let datiRovinati = false;        // i dati sul telefono non si leggevano: ne ho tenuto una copia da parte
  let memoriaPiena = false;        // l'ultimo salvataggio sul telefono non e' riuscito
  function carica() {
    let grezzo = null;
    try { grezzo = localStorage.getItem('anya'); } catch (e) { return nuovo(); }
    try {
      const s = JSON.parse(grezzo || 'null');
      if (!s || !s.versione) return nuovo();
      return Object.assign(nuovo(), s, { versione: 2 });
    } catch (e) {
      // non butto via niente: copia di riserva, poi riparto (nel foglio Google ci sono tutte le spese gia' inviate)
      datiRovinati = true;
      try { localStorage.setItem('anya-riserva', grezzo); localStorage.setItem('anya-riserva-quando', String(Date.now())); } catch (e2) { /* niente spazio */ }
      return nuovo();
    }
  }
  /** Salva sul telefono. Ritorna false (e lo fa vedere) se non ci riesce. */
  function salva() {
    // il testo intero delle notifiche serviva solo a riconoscere il pagamento: non lo tengo
    for (const m of S.movimenti) if (m.origine) { delete m.origine.titolo; delete m.origine.testo; }
    try {
      localStorage.setItem('anya', JSON.stringify(S));
      if (memoriaPiena) { memoriaPiena = false; setTimeout(() => disegna(), 0); }
      return true;
    } catch (e) {
      if (!memoriaPiena) { memoriaPiena = true; setTimeout(() => disegna(), 0); }
      return false;
    }
  }

  let S = carica();
  let vista = 'oggi';                 // oggi | riepilogo | aggiungi | impostazioni
  let passo = S.config && S.config.foglio ? 4 : 0;
  let modo = 'nuovo';                 // nuovo | unisciti (configurazione)
  let impostaAltri = [];
  let erroreRecente = '';             // l'ultimo errore annotato dall'app Android (se si e' chiusa)
  let appenaSegnata = null;            // la spesa appena salvata: la evidenzio un attimo nella lista
  let filtro = { q: '', cats: [], chi: '', cerca: false, da: '', a: '', cal: false };   // filtri dei movimenti nel mese
  let impostaPronte = false;
  let modifica = null;                  // id del pagamento in sospeso o della spesa che sto correggendo
  let nuovaCatPer = null;               // pagamento per cui sto creando una categoria dal "+"
  let rinomina = null;                  // categoria di cui sto cambiando il nome
  let iconaAperta = null;               // categoria di cui sto scegliendo l'icona ('nuova' = quella da aggiungere)
  let iconaNuova = '';
  const ICONE = ['🛒', '🍽️', '☕', '🍕', '🍺', '⛽', '🚗', '🚌', '🅿️', '🏠', '💡', '💧', '🔥', '📱', '🌐', '💊', '🏥', '🦷', '🐶', '🐱',
    '👶', '🧸', '🎉', '🎬', '🎮', '🎵', '📚', '🎓', '🎁', '👕', '👟', '💇', '💄', '🏋️', '⚽', '✈️', '🏖️', '🏨', '💼', '🧾',
    '💳', '🏦', '🔧', '🧹', '🌱', '❤️', '🚬', '🛠️', '🗳️', '📦'];                // persone nelle impostazioni, mentre le modifichi
  let bozza = { nome: '', partner: '', altriCampi: [''], categorie: CATEGORIE_BASE.filter(c => BASE_ATTIVE.includes(c.id)) };
  let manuale = { importo: '', testo: '', cat: null, chi: '' };
  let meseVisto = null;               // 'YYYY-MM' nel riepilogo
  let occupato = false;
  let conferma = null;                // tasti "premi due volte"
  let sincInCorso = false;

  // ------------------------------------------------------------------ piccoli aiuti
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
  const euro = x => fmt.format(Number(x) || 0);
  const due = n => String(n).padStart(2, '0');
  const meseDi = d => `${d.getFullYear()}-${due(d.getMonth() + 1)}`;
  const dataTesto = d => `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())} ${due(d.getHours())}:${due(d.getMinutes())}`;
  // ID lunghi e quasi impossibili da ripetere (anche tra due telefoni): ora + caso
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  const tondo = x => Math.round(Number(x) * 100) / 100;
  const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  const nomeMese = m => { const [a, n] = m.split('-').map(Number); return `${MESI[n - 1]} ${a}`; };
  const spostaMese = (m, d) => { const [a, n] = m.split('-').map(Number); return meseDi(new Date(a, n - 1 + d, 1)); };
  const categorie = () => (S.config && S.config.categorie) || bozza.categorie;
  const cat = id => categorie().find(c => c.id === id);
  // trova anche col nome vecchio: dopo "Rinomina" le spese gia' segnate restano nella stessa categoria
  const catPerNome = nome => categorie().find(c => c.nome === nome) || categorie().find(c => Array.isArray(c.prima) && c.prima.includes(nome));
  const io = () => (S.config && S.config.nome) || '';
  /** Le altre persone con cui dividi (salvate come "Erica, Luca"). */
  const altri = () => String((S.config && S.config.partner) || '').split(',').map(x => x.trim()).filter(Boolean);
  const partner = () => altri().join(', ');                 // testo per le frasi; vuoto = spese solo tue
  const gruppo = () => [io()].concat(altri()).filter(Boolean);
  const elenco = l => l.length < 2 ? (l[0] || '') : l.slice(0, -1).join(', ') + ' e ' + l[l.length - 1];

  function quandoBreve(t) {
    const d = new Date(t), oggi = new Date();
    const ora = `${due(d.getHours())}:${due(d.getMinutes())}`;
    if (d.toDateString() === oggi.toDateString()) return `oggi ${ora}`;
    const ieri = new Date(oggi); ieri.setDate(oggi.getDate() - 1);
    if (d.toDateString() === ieri.toDateString()) return `ieri ${ora}`;
    return `${d.getDate()} ${MESI[d.getMonth()].slice(0, 3)} ${ora}`;
  }
  const quandoDi = m => new Date(String(m.data).replace(' ', 'T')).getTime() || Date.now();

  // ---- la vignetta di Anya: dice come stanno le cose e, per qualche secondo, l'ultima novita'
  let messaggio = null;            // { testo, azione, fn }
  let baseBolla = '';              // cosa dice Anya quando non ha novita' (dipende dalla schermata)
  let timerAvviso = null;
  function avviso(testo, azione, fn) {
    clearTimeout(timerAvviso);
    messaggio = { testo, azione, fn };
    aggiornaBolla();
    timerAvviso = setTimeout(() => { messaggio = null; aggiornaBolla(); }, azione ? 10000 : 6000);
  }
  function bolla() {
    const t = messaggio ? esc(messaggio.testo) : baseBolla;
    if (!t) return '<div id="bolla"></div>';
    const tasto = messaggio && messaggio.azione ? `<div class="bolla-tasto"><button class="piccolo-tasto" data-a="bolla-azione">↩️ ${esc(messaggio.azione)}</button></div>` : '';
    return `<div id="bolla" class="anya${messaggio ? ' parla' : ''}"><div class="avatar" aria-hidden="true"><span class="onde"></span><svg viewBox="0 0 64 64" aria-hidden="true"><defs><clipPath id="anya-k"><circle cx="32" cy="32" r="32"/></clipPath></defs><g clip-path="url(#anya-k)"><rect width="64" height="64" style="fill:var(--accento)"/><path d="M14.5 35C13 18 22 9.5 32.5 9.5C44 9.5 52 18 50.5 35C49.8 44 48 50 45 54L20 54C17 50 15.2 44 14.5 35Z" fill="#E2B35C"/><rect x="28.5" y="42" width="7" height="9" rx="3" fill="#E9B998"/><path d="M8 66C10 55 19 50 32 50C45 50 54 55 56 66Z" style="fill:var(--biglietto)"/><path d="M27.5 50Q32 54.5 36.5 50Z" fill="#E9B998"/><ellipse cx="32" cy="32.5" rx="12.3" ry="13.8" fill="#F7D6BD"/><path d="M19.5 31C18.5 20 25.5 15 32.5 15C40 15 46.5 20 45.6 30.5C43 28.5 38.6 25.5 35.8 21.2C33 26.5 26.5 30 19.5 31Z" fill="#EBC46E"/><path d="M35.8 21.2C38 25 41.5 27.6 45.6 30.5" fill="none" stroke="#C9963F" stroke-width="1" stroke-linecap="round" opacity=".7"/><path d="M20 22C23 15.5 29 13.3 34 13.6" fill="none" stroke="#FFF3C9" stroke-opacity=".7" stroke-width="2.2" stroke-linecap="round"/><path d="M24.6 29.6Q27 28.6 29.2 29.5M34.8 29.5Q37 28.6 39.4 29.6" fill="none" stroke="#B98A3E" stroke-width="1" stroke-linecap="round" opacity=".8"/><ellipse cx="27" cy="33.6" rx="1.65" ry="2.15" fill="#2A1A17"/><ellipse cx="37" cy="33.6" rx="1.65" ry="2.15" fill="#2A1A17"/><circle cx="27.6" cy="32.9" r=".6" fill="#fff"/><circle cx="37.6" cy="32.9" r=".6" fill="#fff"/><circle cx="24.2" cy="38.2" r="2.3" fill="#F29C93" opacity=".5"/><circle cx="39.8" cy="38.2" r="2.3" fill="#F29C93" opacity=".5"/><path d="M29.4 39.9Q32 42.3 34.6 39.9" fill="none" stroke="#B4544A" stroke-width="1.4" stroke-linecap="round"/><circle cx="44.6" cy="38" r="1.1" style="fill:var(--biglietto)"/></g></svg></div><div class="fumetto">${t}${tasto}</div></div>`;
  }
  /** aggiorna solo la vignetta, senza ridisegnare la pagina (non disturba chi sta scrivendo) */
  function aggiornaBolla() {
    const el = document.getElementById('bolla');
    if (el) el.outerHTML = bolla();
  }
  function errore(e) {
    const m = (e && e.message) || String(e);
    avviso(m.replace(/^(CONFIG|SELETTORE):\s*/, '⚙️ '));
  }

  // ------------------------------------------------------------------ ponte con il telefono
  let seq = 0;
  const inAttesa = {};
  function nativo(nome, ...arg) {
    return new Promise(res => {
      const id = nome[0] + (++seq);
      inAttesa[id] = res;
      N[nome](id, ...arg);
    });
  }
  function risolvi(id, valore) {
    const r = inAttesa[id];
    if (r) { delete inAttesa[id]; r(valore); }
  }
  window.__anyaRisposta = (id, status, testo) => risolvi(id, { status, testo });
  window.__anyaToken = (id, token, err) => risolvi(id, { token, errore: err });
  window.__anyaFoglio = (id, file, token, err) => risolvi(id, { file, token, errore: err });

  // ------------------------------------------------------------------ Google
  const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
  const DRIVE = 'https://www.googleapis.com/drive/v3/files';
  const enc = encodeURIComponent;
  let tok = null, tokQuando = 0;

  async function token(forza) {
    if (!forza && tok && Date.now() - tokQuando < 40 * 60e3) return tok;
    const r = await nativo('token');
    if (!r.token) throw new Error(r.errore || 'Accesso Google non riuscito.');
    tok = r.token;
    tokQuando = Date.now();
    return tok;
  }

  async function google(metodo, url, corpo) {
    for (let tentativo = 0; tentativo < 2; tentativo++) {
      const t = await token(tentativo > 0);
      const r = await nativo('http', metodo, url,
        JSON.stringify({ Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }),
        corpo ? JSON.stringify(corpo) : '');
      if (r.status === 401 && tentativo === 0) { tok = null; continue; }
      if (r.status < 200 || r.status >= 300) throw new Error(erroreGoogle(r));
      try { return r.testo ? JSON.parse(r.testo) : {}; } catch (e) { return {}; }
    }
    throw new Error('Google non mi fa entrare: riprova.');
  }

  function erroreGoogle(r) {
    if (!r.status) return 'RETE';
    try {
      const j = JSON.parse(r.testo);
      const m = j.error && j.error.message;
      if (m) {
        if (r.status === 403 && /has not been used|is disabled|not enabled/i.test(m)) {
          const api = /drive/i.test(m) ? 'Google Drive API' : /picker/i.test(m) ? 'Google Picker API' : 'Google Sheets API';
          return `CONFIG: su Google Cloud va attivata la "${api}" (LEGGIMI, passo 2).`;
        }
        if (r.status === 404) return 'Non trovo più il foglio: forse è stato cancellato o non è più condiviso con te.';
        return 'Google: ' + m;
      }
    } catch (e) { /* risposta non JSON */ }
    return `Errore Google (${r.status}).`;
  }

  function colonna(n) {            // 0 -> A, 1 -> B ...
    let s = '';
    n += 1;
    while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }

  // ------------------------------------------------------------------ il foglio
  /** Quello che i telefoni condividono: persone e categorie (scheda nascosta "Anya", cella A1). */
  function configComune() {
    const c = S.config;
    return { versione: 2, persone: [c.nome].concat(altri()).filter(Boolean), categorie: c.categorie };
  }

  async function creaFoglio() {
    if (PROVA) { S.config.foglio = { id: 'prova', url: '', movId: 0, riepId: 1, anno: new Date().getFullYear(), sep: ',' }; salva(); return; }
    const f = await google('POST', SHEETS, {
      properties: { title: 'Anya · Spese' + (S.config.nome ? ' di ' + S.config.nome : ''), locale: 'it_IT', timeZone: 'Europe/Rome' },
      sheets: [
        { properties: { title: 'Movimenti', gridProperties: { frozenRowCount: 1 } } },
        { properties: { title: 'Riepilogo', gridProperties: { frozenRowCount: 1, frozenColumnCount: 1 } } },
        { properties: { title: 'Anya', hidden: true } },
      ],
    });
    S.config.foglio = { id: f.spreadsheetId, url: f.spreadsheetUrl, movId: f.sheets[0].properties.sheetId, riepId: f.sheets[1].properties.sheetId };
    salva();
    const F = S.config.foglio;
    await google('POST', `${SHEETS}/${F.id}/values:batchUpdate`, {
      valueInputOption: 'RAW',
      data: [
        { range: 'Movimenti!A1:K1', values: [INTESTAZIONE] },
        { range: 'Anya!A1', values: [[JSON.stringify(configComune())]] },
        { range: 'Anya!A2', values: [['Impostazioni di Anya (persone e categorie). Non modificare.']] },
      ],
    });
    const valuta = { numberFormat: { type: 'CURRENCY', pattern: '#,##0.00 "€"' } };
    const grassetto = id => ({ repeatCell: { range: { sheetId: id, startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true } } }, fields: 'userEnteredFormat.textFormat.bold' } });
    await google('POST', `${SHEETS}/${F.id}:batchUpdate`, {
      requests: [
        grassetto(F.movId), grassetto(F.riepId),
        { repeatCell: { range: { sheetId: F.movId, startRowIndex: 1, startColumnIndex: 3, endColumnIndex: 4 }, cell: { userEnteredFormat: valuta }, fields: 'userEnteredFormat.numberFormat' } },
        { updateDimensionProperties: { range: { sheetId: F.movId, dimension: 'COLUMNS', startIndex: 0, endIndex: 1 }, properties: { hiddenByUser: true }, fields: 'hiddenByUser' } },
        { updateDimensionProperties: { range: { sheetId: F.movId, dimension: 'COLUMNS', startIndex: 1, endIndex: 11 }, properties: { pixelSize: 130 }, fields: 'pixelSize' } },
        { repeatCell: { range: { sheetId: F.riepId, startRowIndex: 1, startColumnIndex: 1 }, cell: { userEnteredFormat: valuta }, fields: 'userEnteredFormat.numberFormat' } },
      ],
    });
    await scriviRiepilogo();
  }

  /** Scheda Riepilogo del foglio (per chi lo apre): mesi x categorie, con formule. */
  async function scriviRiepilogo(sep) {
    if (PROVA || !S.config.foglio) return;
    const F = S.config.foglio;
    sep = sep || F.sep || ',';
    const anno = new Date().getFullYear();
    const nomi = S.config.categorie.map(c => c.nome);
    const ultima = colonna(nomi.length);
    const righe = [['Mese', ...nomi, 'Totale']];
    for (let m = 1; m <= 12; m++) {
      const r = m + 1;
      righe.push(["'" + `${anno}-${due(m)}`,
        ...nomi.map((_, i) => `=SUMIFS(Movimenti!$D:$D${sep}Movimenti!$C:$C${sep}$A${r}${sep}Movimenti!$F:$F${sep}${colonna(i + 1)}$1)`),
        `=SUM(B${r}:${ultima}${r})`]);
    }
    righe.push(['Totale ' + anno, ...nomi.map((_, i) => `=SUM(${colonna(i + 1)}2:${colonna(i + 1)}13)`), `=SUM(B14:${ultima}14)`]);
    await google('POST', `${SHEETS}/${F.id}/values/${enc('Riepilogo!A1:ZZ200')}:clear`, {});
    await google('PUT', `${SHEETS}/${F.id}/values/${enc('Riepilogo!A1')}?valueInputOption=USER_ENTERED`, { values: righe });
    if (!F.sep) {
      // con alcune impostazioni di lingua le formule vogliono ";" al posto di ","
      if (sep === ',') {
        const v = await google('GET', `${SHEETS}/${F.id}/values/${enc('Riepilogo!B2')}`);
        const x = v.values && v.values[0] && v.values[0][0];
        if (typeof x === 'string' && x.startsWith('#')) return scriviRiepilogo(';');
      }
      F.sep = sep;
    }
    F.anno = anno;
    salva();
  }

  const riga = m => [m.id, m.data, m.mese, m.importo, m.negozio, m.categoria, m.chi || '', m.fonte || '', m.nota || '', m.tipo || 'spesa', m.diviso ? 'sì' : 'no'];

  function daRiga(r) {
    const [id, data, mese, importo, negozio, categoria, chi, fonte, nota, tipo, diviso] = r;
    const c = catPerNome(categoria);
    const t = tipo || 'spesa';
    return {
      id: String(id), data: String(data || ''), mese: String(mese || String(data || '').slice(0, 7)),
      importo: tondo(typeof importo === 'number' ? importo : parseFloat(String(importo).replace(/[^\d,.-]/g, '').replace(',', '.')) || 0),
      negozio: negozio || '', categoria: c && t !== 'pareggio' ? c.nome : (categoria || ''), catId: c ? c.id : '', emoji: t === 'pareggio' ? '🤝' : (c ? c.emoji : '🏷️'),
      chi: chi || '', fonte: fonte || '', nota: nota || '', tipo: t,
      diviso: diviso ? /^s/i.test(String(diviso)) : (c ? c.comune !== false : true),
    };
  }

  async function cancellaRiga(id) {
    const F = S.config.foglio;
    const v = await google('GET', `${SHEETS}/${F.id}/values/${enc('Movimenti!A:A')}`);
    // tutte le righe con questo ID (anche eventuali doppioni), dal basso verso l'alto cosi' gli indici restano giusti,
    // tutte nella stessa richiesta
    const righe = (v.values || []).map((x, i) => (i >= 1 && String(x[0]) === String(id) ? i : -1)).filter(i => i >= 1).sort((a, b) => b - a);
    if (!righe.length) return;         // non c'e' piu' (gia' tolta, anche dall'altro telefono): va bene cosi'
    await google('POST', `${SHEETS}/${F.id}:batchUpdate`,
      { requests: righe.map(i => ({ deleteDimension: { range: { sheetId: F.movId, dimension: 'ROWS', startIndex: i, endIndex: i + 1 } } })) });
  }

  /** Righe finite una colonna a destra (colonna A vuota, ID in B): le rimette a posto nel foglio. */
  async function riparaSpostate(mov) {
    const righe = (mov && mov.values) || [];
    const data = [];
    righe.forEach((x, i) => {
      if (!x[0] && typeof x[1] === 'string' && /^[AP][a-z0-9]{6,}$/.test(x[1])) {
        const giusta = x.slice(1, 12);
        while (giusta.length < 11) giusta.push('');
        righe[i] = giusta;
        data.push({ range: `Movimenti!A${i + 2}:L${i + 2}`, values: [giusta.concat([''])] });
      }
    });
    if (data.length) await google('POST', `${SHEETS}/${S.config.foglio.id}/values:batchUpdate`, { valueInputOption: 'RAW', data });
  }

  // ------------------------------------------------------------------ sincronizzazione
  /** Invia la coda al foglio, poi rilegge foglio e impostazioni comuni. */
  async function sincronizza(forza) {
    if (!S.config || !S.config.foglio || sincInCorso) return;
    if (PROVA) { S.coda = []; S.ultimaSinc = Date.now(); salva(); return; }
    if (!forza && !S.coda.length && Date.now() - S.ultimaSinc < 20e3) return;
    sincInCorso = true;
    disegna();
    const F = S.config.foglio;
    try {
      // 1) invia quello che e' stato fatto sul telefono.
      // Prima guardo quali ID sono gia' nel foglio: se un invio precedente e' arrivato ma la risposta si e' persa,
      // non lo rimando (niente spese doppie)
      let giaNelFoglio = null;
      if (S.coda.some(o => o.op === 'aggiungi')) {
        const v = await google('GET', `${SHEETS}/${F.id}/values/${enc('Movimenti!A:A')}`);
        giaNelFoglio = new Set((v.values || []).map(x => String(x[0])));
      }
      while (S.coda.length) {
        const op = S.coda[0];
        if (op.op === 'aggiungi' && giaNelFoglio && giaNelFoglio.has(String(op.id))) {
          // gia' arrivata: niente da fare
        } else if (op.op === 'aggiungi') {
          // appendCells scrive sempre dalla colonna A (l'"append" dei valori a volte sbagliava colonna)
          const cella = v => (typeof v === 'number' ? { userEnteredValue: { numberValue: v } } : { userEnteredValue: { stringValue: String(v == null ? '' : v) } });
          await google('POST', `${SHEETS}/${F.id}:batchUpdate`,
            { requests: [{ appendCells: { sheetId: F.movId, rows: [{ values: op.riga.map(cella) }], fields: 'userEnteredValue' } }] });
          if (giaNelFoglio) giaNelFoglio.add(String(op.id));
        } else if (op.op === 'togli') {
          await cancellaRiga(op.id);
        } else if (op.op === 'modifica') {
          // riscrivo la riga della spesa (tutte, se ci fossero doppioni); se non c'e' piu' la riaggiungo
          const v = await google('GET', `${SHEETS}/${F.id}/values/${enc('Movimenti!A:A')}`);
          const righe = (v.values || []).map((x, i) => (i >= 1 && String(x[0]) === String(op.id) ? i + 1 : 0)).filter(Boolean);
          if (righe.length) await google('POST', `${SHEETS}/${F.id}/values:batchUpdate`,
            { valueInputOption: 'RAW', data: righe.map(r => ({ range: `Movimenti!A${r}:K${r}`, values: [op.riga] })) });
          else await google('POST', `${SHEETS}/${F.id}:batchUpdate`,
            { requests: [{ appendCells: { sheetId: F.movId, rows: [{ values: op.riga.map(cella) }], fields: 'userEnteredValue' } }] });
        } else if (op.op === 'rinomina') {
          // cambio il nome della categoria in tutte le righe del foglio (colonna F)
          const v = await google('GET', `${SHEETS}/${F.id}/values/${enc('Movimenti!F:F')}`);
          const data = [];
          (v.values || []).forEach((x, i) => { if (i > 0 && x[0] === op.da) data.push({ range: `Movimenti!F${i + 1}`, values: [[op.a]] }); });
          for (let k = 0; k < data.length; k += 500)
            await google('POST', `${SHEETS}/${F.id}/values:batchUpdate`, { valueInputOption: 'RAW', data: data.slice(k, k + 500) });
        } else if (op.op === 'config') {
          await google('PUT', `${SHEETS}/${F.id}/values/${enc('Anya!A1')}?valueInputOption=RAW`, { values: [[JSON.stringify(configComune())]] });
          await scriviRiepilogo();
        }
        S.coda.shift();
        salva();
      }
      // 2) rileggi tutto (anche le spese dell'altro telefono)
      const r = await google('GET', `${SHEETS}/${F.id}/values:batchGet?ranges=${enc('Movimenti!A2:L')}&ranges=${enc('Anya!A1')}&valueRenderOption=UNFORMATTED_VALUE`);
      const [mov, conf] = r.valueRanges || [];
      await riparaSpostate(mov);
      applicaConfig(conf && conf.values && conf.values[0] && conf.values[0][0]);
      const vecchi = Object.fromEntries(S.movimenti.map(m => [m.id, m]));
      // quello che e' stato fatto sul telefono MENTRE leggevo il foglio (ancora in coda) non va perso
      const daAggiungere = new Set(S.coda.filter(o => o.op === 'aggiungi').map(o => o.id));
      const daTogliere = new Set(S.coda.filter(o => o.op === 'togli').map(o => o.id));
      const corrette = {};
      for (const o of S.coda) if (o.op === 'modifica') { const loc = S.movimenti.find(m => m.id === o.id); if (loc) corrette[o.id] = loc; }
      const visti = new Set();
      const dalFoglio = ((mov && mov.values) || []).filter(x => x[0])
        .filter(x => { const k = String(x[0]); if (visti.has(k)) return false; visti.add(k); return true; })   // un doppione conta una volta
        .map(x => {
        const m = daRiga(x);
        const v = vecchi[m.id];
        if (v) { m.auto = v.auto; m.origine = v.origine; }   // cosa sa solo questo telefono
        return corrette[m.id] || m;                          // correzione fatta qui e non ancora inviata
      });
      const nelFoglio = new Set(dalFoglio.map(m => m.id));
      S.movimenti = dalFoglio.concat(S.movimenti.filter(m => daAggiungere.has(m.id) && !nelFoglio.has(m.id)))
        .filter(m => !daTogliere.has(m.id))
        .sort((a, b) => (a.data < b.data ? 1 : -1));
      if (F.anno && F.anno !== new Date().getFullYear()) await scriviRiepilogo();
      S.ultimaSinc = Date.now();
      S.erroreSinc = '';
    } catch (e) {
      if (e.message === 'ACCEDI' && WEB && navigator.onLine && Date.now() - Number(localStorage.getItem('anyaUltimoRitorno') || 0) > 10 * 60e3) {
        // web: l'accesso Google dura un'ora. Lo rinnovo da sola (di solito senza schermate) e torno qui
        localStorage.setItem('anyaUltimoRitorno', String(Date.now()));
        salva();
        N.accedi('sinc', true);
        return;
      }
      S.erroreSinc = e.message === 'RETE' ? 'Sei offline: invio appena torna la rete.' : e.message;
    }
    sincInCorso = false;
    salva();
    disegna();
    // e' arrivato qualcosa mentre aggiornavo? lo mando subito (se non c'e' un errore da sistemare)
    if (S.coda.length && !S.erroreSinc) setTimeout(() => sincronizza(true), 300);
  }

  /** Un'icona valida e' un solo pittogramma corto; altrimenti 🏷️ (il foglio condiviso non e' fidato). */
  function iconaSicura(e) {
    const t = String(e == null ? '' : e).trim();
    return t && t.length <= 8 && !/[<>"'&=\/\\`]/.test(t) && /\p{Extended_Pictographic}/u.test(t) ? t : '🏷️';
  }
  const testoSicuro = (t, max) => String(t == null ? '' : t).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);
  /** Pulisce la configurazione letta dal foglio: tiene solo valori del tipo e della lunghezza giusti. */
  function configPulita(c) {
    const cats = Array.isArray(c.categorie) ? c.categorie.filter(x => x && typeof x === 'object').map(x => ({
      id: testoSicuro(x.id, 40).replace(/[^\w-]/g, '') || 'c' + uid(),
      nome: testoSicuro(x.nome, 40),
      emoji: iconaSicura(x.emoji),
      comune: x.comune !== false,
      prima: Array.isArray(x.prima) ? x.prima.map(n => testoSicuro(n, 40)).filter(Boolean).slice(-10) : [],
    })).filter(x => x.nome).slice(0, 60) : [];
    const persone = Array.isArray(c.persone) ? c.persone.map(p => testoSicuro(p, 40).replace(/,/g, ' ')).filter(Boolean).slice(0, 20) : null;
    return { categorie: cats, persone };
  }

  function applicaConfig(testo) {
    if (!testo) return;
    if (S.coda.some(o => o.op === 'config')) return;   // ho modifiche mie non ancora inviate: valgono quelle
    try {
      const c = configPulita(JSON.parse(testo));
      if (c.categorie.length) S.config.categorie = c.categorie;
      if (Array.isArray(c.persone)) {
        const altri = c.persone.filter(p => p && p !== S.config.nome);
        if (c.persone.includes(S.config.nome)) S.config.partner = altri.join(', ');
      }
    } catch (e) { /* cella non valida: tengo quella locale */ }
  }

  function inCoda(op) {
    S.coda.push(op);
    salva();
    sincronizza();
  }

  // ------------------------------------------------------------------ unirsi a un foglio condiviso
  async function unisciti() {
    let idFile, conf, url = '', sheets = [];
    if (PROVA) {
      idFile = 'prova';
      conf = { persone: ['Erica'], categorie: CATEGORIE_BASE.filter(c => BASE_ATTIVE.includes(c.id)) };
    } else {
      const s = await nativo('scegliFoglio');
      if (!s.file) throw new Error(s.errore || 'Non hai scelto nessun foglio.');
      if (s.token) { tok = s.token; tokQuando = Date.now(); }
      idFile = s.file.split(',')[0];
      const info = await google('GET', `${SHEETS}/${idFile}?fields=spreadsheetUrl,sheets.properties(sheetId,title)`);
      url = info.spreadsheetUrl;
      sheets = (info.sheets || []).map(x => x.properties);
      const v = await google('GET', `${SHEETS}/${idFile}/values/${enc('Anya!A1')}`).catch(() => ({}));
      try { conf = JSON.parse(v.values[0][0]); } catch (e) { conf = null; }
      if (!conf) throw new Error('Questo foglio non è di Anya: scegli quello che ti hanno condiviso ("Anya · Spese di …").');
    }
    const id = t => (sheets.find(x => x.title === t) || {}).sheetId;
    S.config = {
      nome: '', partner: '', categorie: conf.categorie, persone: conf.persone || [], pronto: false, unito: true,
      foglio: { id: idFile, url, movId: PROVA ? 0 : id('Movimenti'), riepId: PROVA ? 1 : id('Riepilogo'), anno: new Date().getFullYear(), sep: ',' },
    };
    salva();
  }

  // ------------------------------------------------------------------ abitudini (impara da sola)
  const chiaveNegozio = n => (n || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 30);

  function abitudine(p) {
    const k = chiaveNegozio(p.negozio);
    const a = S.abitudini[k];
    if (!S.soglia || !k || !a || a.di_fila < S.soglia || !cat(a.cat)) return null;
    if (partner() && !a.chi) return null;
    const imp = (a.importi || []).filter(Boolean).sort((x, y) => x - y);
    if (p.importo && imp.length) {
      const medio = imp[Math.floor(imp.length / 2)];
      if (p.importo < medio / 3 || p.importo > medio * 3) return null;   // cifra strana: meglio chiedere
    }
    return a;
  }
  function impara(p, catId, chi) {
    const k = chiaveNegozio(p.negozio);
    if (!k) return;
    const a = S.abitudini[k] || { cat: null, chi: '', di_fila: 0, importi: [] };
    a.di_fila = a.cat === catId && (a.chi || '') === (chi || '') ? a.di_fila + 1 : 1;
    a.cat = catId;
    a.chi = chi || '';
    if (p.importo) a.importi = (a.importi || []).concat(p.importo).slice(-10);
    S.abitudini[k] = a;
  }
  function dimentica(p) {
    const a = S.abitudini[chiaveNegozio(p && p.negozio)];
    if (a) a.di_fila = 0;
  }
  function preferita(p) {
    const a = S.abitudini[chiaveNegozio(p.negozio)];
    return a && cat(a.cat) ? a.cat : null;
  }

  // ------------------------------------------------------------------ pagamenti e movimenti
  function aggiornaCoda() {
    if (!N || !S.config || !S.config.pronto) return;
    // in due tempi: leggo, salvo sul telefono e SOLO se il salvataggio riesce dico di cancellarli dalla coda.
    // Se l'app si chiude nel mezzo, alla prossima apertura li ritrovo (e non li conto due volte: stesso id).
    const dueTempi = typeof N.leggiCoda === 'function' && typeof N.confermaCoda === 'function';
    let nuovi = [];
    try { nuovi = JSON.parse((dueTempi ? N.leggiCoda() : N.svuotaCoda()) || '[]'); } catch (e) { return; }
    if (!Array.isArray(nuovi) || !nuovi.length) return;
    const noti = new Set(S.attesa.map(a => a.id).concat(S.movimenti.map(m => m.origine && m.origine.id).filter(Boolean)));
    // stessa notifica tornata (ripubblicata dal Wallet): stessa "chiave", anche se il pagamento e' ancora in sospeso da ore
    const chiavi = new Set(S.attesa.map(a => a.chiave).concat(S.movimenti.map(m => m.origine && m.origine.chiave)).filter(Boolean));
    for (const p of nuovi) if (p && p.id && !noti.has(p.id) && !(p.chiave && chiavi.has(p.chiave)) && !giaVisto(p)) { S.attesa.push(p); if (p.chiave) chiavi.add(p.chiave); }
    if (!salva()) return;                       // non al sicuro: restano nella coda del telefono, riprovo dopo
    if (dueTempi) N.confermaCoda(JSON.stringify(nuovi.map(p => p.id)));
    automatici();
  }

  /**
   * Lo stesso pagamento arrivato due volte (notifica ripetuta, comando iPhone partito due volte):
   * stesso importo e stesso negozio entro 2 minuti da uno gia' in attesa o appena segnato.
   */
  function giaVisto(p) {
    const imp = tondo(Number(p.importo) || 0), neg = String(p.negozio || '').trim().toLowerCase(), t = Number(p.quando) || Date.now();
    const uguale = (q, q2) => q && tondo(Number(q.importo) || 0) === imp && String(q.negozio || '').trim().toLowerCase() === neg
      && Math.abs((Number(q2) || 0) - t) < 2 * 60e3;
    return S.attesa.some(a => uguale(a, a.quando)) || S.movimenti.some(m => m.origine && uguale(m.origine, m.origine.quando));
  }

  function automatici() {
    for (const p of S.attesa.slice()) {
      if (p.fidata !== true || p.chiedi) continue;
      const a = abitudine(p);
      if (a) segna(p, a.cat, a.chi, true);
    }
  }

  /** Segna una spesa: subito sul telefono, poi in coda per il foglio. */
  function segna(p, catId, chi, auto) {
    const c = cat(catId);
    if (!c) return;
    const d = new Date(p.quando || Date.now());
    const origine = Object.assign({}, p);
    delete origine.scelta;
    const m = {
      id: 'A' + uid(), data: dataTesto(d), mese: meseDi(d), importo: tondo(p.importo),
      negozio: p.negozio || '', categoria: c.nome, catId, emoji: c.emoji, chi: chi || io(),
      fonte: p.fonte || p.nomeApp || 'a mano', nota: p.nota || '', tipo: 'spesa',
      diviso: !!partner() && c.comune !== false, auto: !!auto, origine,
    };
    S.attesa = S.attesa.filter(x => x.id !== p.id);
    S.movimenti.unshift(m);
    if (!auto) impara(p, catId, chi);
    inCoda({ op: 'aggiungi', id: m.id, riga: riga(m) });
    const dove = `${c.emoji} ${c.nome}` + (partner() ? ` (${m.chi})` : '');   // finisce nella vignetta, che fa gia' esc()
    if (auto) avviso(`${euro(m.importo)} da ${m.negozio}: in ${dove}, come al solito.`, 'Sbagliato', () => togli(m, true));
    else {
      const giorno = String(m.data).slice(0, 10) === giornoTesto(new Date()) ? '' : `, ${quandoBreve(quandoDi(m))}`;
      avviso(`✅ Segnata: ${euro(m.importo)}${m.negozio ? ' da ' + m.negozio : ''} in ${dove}${giorno}.`, 'Annulla', () => togli(m));
    }
    appenaSegnata = m.id;
    setTimeout(() => { if (appenaSegnata === m.id) appenaSegnata = null; }, 4000);
    disegna();
  }

  /** Toglie un movimento (anche dell'altra persona). rimetti = torna tra quelli da sistemare. */
  function togli(m, rimetti) {
    S.movimenti = S.movimenti.filter(x => x.id !== m.id);
    const iAgg = S.coda.findIndex(o => o.op === 'aggiungi' && o.id === m.id);
    if (iAgg >= 0) { S.coda.splice(iAgg, 1); salva(); }     // non era ancora partita: basta toglierla dalla coda
    else inCoda({ op: 'togli', id: m.id });
    if (m.origine) dimentica(m.origine);
    if (rimetti && m.origine) S.attesa.unshift(Object.assign({}, m.origine, { chiedi: true }));
    salva();
    disegna();
    avviso(rimetti ? 'Tolta. Dimmi tu dove va.' : 'Tolta.');
  }

  function segui(p, si) {
    if (N) N.impostaApp(p.app, si ? 'si' : 'no');
    if (si) S.attesa.forEach(x => { if (x.app === p.app) x.fidata = true; });
    else S.attesa = S.attesa.filter(x => x.app !== p.app || x.fidata === true);
    salva();
    disegna();
    if (si) automatici();
    else avviso(`Ok, non guardo più le notifiche di ${p.nomeApp}.`);
  }

  function simula() {
    if (N) { N.simula(); return; }
    const es = [['Esselunga', 23.4], ['Bar Centrale', 4.2], ['Q8 Via Roma', 45]][Math.floor(Math.random() * 3)];
    S.attesa.push({ id: uid(), quando: Date.now(), app: 'prova', nomeApp: 'Google Wallet (prova)', importo: es[1], negozio: es[0], fidata: true, prova: true });
    salva();
    automatici();
    disegna();
  }

  /** Solo modalita' prova: una spesa "arrivata" dal telefono del partner. */
  function simulaPartner() {
    const es = [['Conad', 31.8, 'spesa'], ['Farmacia', 12.5, 'salute'], ['Enel', 64, 'bollette'], ['Pizzeria Da Gino', 38, 'bar']][Math.floor(Math.random() * 4)];
    const c = cat(es[2]) || categorie()[0];
    const d = new Date();
    S.movimenti.unshift({ id: 'P' + uid(), data: dataTesto(d), mese: meseDi(d), importo: es[1], negozio: es[0], categoria: c.nome, catId: c.id, emoji: c.emoji, chi: altri()[0], fonte: 'Google Wallet', tipo: 'spesa', diviso: c.comune !== false });
    salva();
    disegna();
    avviso(`${altri()[0]} ha segnato ${euro(es[1])} da ${es[0]}.`);
  }

  // ------------------------------------------------------------------ conti
  const spese = lista => lista.filter(m => m.tipo !== 'pareggio');

  /** Quanto ognuno e' in credito (+) o in debito (-). Le spese "da dividere" valgono in parti uguali. */
  function bilanci() {
    const g = gruppo(), net = {};
    g.forEach(p => { net[p] = 0; });
    for (const m of S.movimenti) {
      if (!(m.chi in net)) continue;
      if (m.tipo === 'pareggio') {
        // chi salda paga a qualcuno: nella nota "a Erica"; con due persone e' l'altra
        const a = String(m.nota || '').replace(/^a\s+/i, '').trim();
        const a2 = a && a in net ? a : g.length === 2 ? g.find(p => p !== m.chi) : '';
        if (!a2) continue;
        net[m.chi] += m.importo; net[a2] -= m.importo;
      } else if (m.diviso && g.length > 1) {
        const q = m.importo / g.length;
        g.forEach(p => { net[p] -= q; });
        net[m.chi] += m.importo;
      }
    }
    for (const p in net) net[p] = tondo(net[p]);
    return net;
  }
  /** Chi deve dare quanto a chi, col minor numero di passaggi. */
  function passaggi() {
    const net = bilanci();
    // in centesimi, cosi' i conti tornano al centesimo
    const deb = Object.entries(net).map(([p, v]) => [p, -Math.round(v * 100)]).filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1]);
    const cre = Object.entries(net).map(([p, v]) => [p, Math.round(v * 100)]).filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1]);
    const out = [];
    let i = 0, j = 0;
    while (i < deb.length && j < cre.length) {
      const x = Math.min(deb[i][1], cre[j][1]);
      if (x > 0) out.push({ da: deb[i][0], a: cre[j][0], importo: x / 100 });
      deb[i][1] -= x; cre[j][1] -= x;
      if (!deb[i][1]) i++;
      if (!cre[j][1]) j++;
    }
    return out;
  }
  /** Quanto gli altri devono a te in tutto (negativo = sei tu che devi). */
  function saldo() { return bilanci()[io()] || 0; }

  function pareggia(da, a, importo) {
    if (!da || !a || !importo) return;
    const d = new Date();
    const m = { id: 'A' + uid(), data: dataTesto(d), mese: meseDi(d), importo: tondo(importo), negozio: `${da} ha saldato ${a}`, categoria: PAREGGIO, catId: '', emoji: '🤝', chi: da, fonte: 'a mano', nota: 'a ' + a, tipo: 'pareggio', diviso: false };
    S.movimenti.unshift(m);
    inCoda({ op: 'aggiungi', id: m.id, riga: riga(m) });
    avviso('Fatto! Ho segnato il pareggio.', 'Annulla', () => togli(m));
  }

  // ------------------------------------------------------------------ disegno
  // ---------- tema (vale solo su questo telefono)
  const TEMI = [
    ['bottiglia', 'Bottiglia', '#1F6B52', '#FFE58A'],
    ['mare', 'Mare', '#1D4E89', '#FFD6A5'],
    ['lampone', 'Lampone', '#A3245A', '#FFE3A3'],
    ['notte', 'Notte', '#7FD1B0', '#FFE58A'],
  ];
  function applicaTema() {
    const r = document.documentElement;
    r.dataset.tema = S.tema || 'bottiglia';
    if (S.temaColore) r.style.setProperty('--accento', S.temaColore); else r.style.removeProperty('--accento');
  }
  function cartaTema() {
    const t = S.tema || 'bottiglia';
    return `<h2>Tema</h2><div class="carta"><div class="temi">${TEMI.map(([id, nome, a, b]) =>
      `<button class="tema${t === id && !S.temaColore ? ' attiva' : ''}" data-a="tema" data-v="${id}" aria-pressed="${t === id && !S.temaColore}">
        <span class="campione" style="background:${id === 'notte' ? '#16201C' : '#F4F6F3'}"><i style="background:${a}"></i><i style="background:${b}"></i></span>${nome}</button>`).join('')}
      <label class="tema${S.temaColore ? ' attiva' : ''}"><span class="campione arcobaleno"><input type="color" id="tema-colore" value="${S.temaColore || '#1F6B52'}" aria-label="Scegli il colore"></span>Il tuo colore</label></div>
      <p class="tenue piccolo">Cambia solo su questo telefono.</p></div>`;
  }

  // campi che l'utente sta scrivendo: se l'app si ridisegna (arriva un pagamento, finisce la sincronizzazione) non li perdo
  const CAMPI_VIVI = ['e-imp', 'e-neg', 'e-cat', 'e-chi', 'p-nuova-cat', 's-rinomina'];
  function disegna() {
    const vivi = {}, attivo = document.activeElement && document.activeElement.id;
    for (const k of CAMPI_VIVI) { const el = document.getElementById(k); if (el) vivi[k] = el.value; }
    disegnaDavvero();
    for (const k in vivi) { const el = document.getElementById(k); if (el) el.value = vivi[k]; }
    if (attivo && vivi[attivo] !== undefined) { const el = document.getElementById(attivo); if (el) el.focus(); }
  }
  function disegnaDavvero() {
    applicaTema();
    if (!S.config || !S.config.pronto) { $app.innerHTML = configurazione(); return; }
    const corpo = vista === 'aggiungi' ? vistaAggiungi()
      : vista === 'impostazioni' ? vistaImpostazioni()
      : vista === 'riepilogo' ? vistaRiepilogo()
      : vista === 'bilancio' ? vistaBilancio()
      : vistaOggi();
    $app.innerHTML = corpo + (vista === 'aggiungi' ? '' : (vista !== 'impostazioni' ? '<button class="tasto-piu" data-a="vai" data-v="aggiungi" aria-label="Segna una spesa"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>' : '') + barra());
  }

  const anya = testo => { baseBolla = testo || ''; return bolla(); };
  const bannerProva = () => PROVA ? '<div class="prova-banner">Modalità prova nel browser: niente Google e niente notifiche vere.</div>' : '';

  function barra() {
    const ic = {
      oggi: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/><circle cx="12" cy="15" r="1.6" fill="currentColor" stroke="none"/>',
      riepilogo: '<path d="M5 20V12M12 20V5M19 20v-9"/>',
      bilancio: '<path d="M12 3v9l6.5 5.5"/><circle cx="12" cy="12" r="9"/>',
      impostazioni: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
    };
    const t = [['oggi', 'Oggi'], ['riepilogo', 'Il mese'], ['bilancio', 'Bilancio'], ['impostazioni', 'Impostazioni']];
    return `<nav class="barra">${t.map(([v, n]) => `<button class="${vista === v ? 'attiva' : ''}" data-a="vai" data-v="${v}"${vista === v ? ' aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${ic[v]}</svg>${n}</button>`).join('')}</nav>`;
  }

  function statoSinc() {
    if (PROVA) return '';
    if (sincInCorso) return '<div class="sinc">↻ Aggiorno…</div>';
    if (S.erroreSinc === 'ACCEDI') return `<div class="sinc errore">Google scollegato${S.coda.length ? ` · ${S.coda.length} da inviare` : ''} <button class="piccolo-tasto" data-a="accedi">Ricollega</button></div>`;
    if (S.erroreSinc) return `<div class="sinc errore">${esc(S.erroreSinc.replace(/^(CONFIG|SELETTORE):\s*/, ''))}${S.coda.length ? ` · ${S.coda.length} da inviare` : ''} <button class="piccolo-tasto" data-a="sinc">Riprova</button></div>`;
    if (S.coda.length) return `<div class="sinc">${S.coda.length} da inviare… <button class="piccolo-tasto" data-a="sinc">Invia ora</button></div>`;
    if (S.ultimaSinc) return `<div class="sinc">Aggiornato ${esc(quandoBreve(S.ultimaSinc))} <button class="piccolo-tasto" data-a="sinc">↻</button></div>`;
    return '';
  }

  /** "1.234,56" / "12,5" / "7" -> numero con al massimo 2 decimali, oppure NaN */
  function leggiImporto(t) {
    let x = String(t || '').replace(/[^\d,.]/g, '');
    if (x.includes(',')) x = x.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(x)) x = x.replace(/\./g, '');
    const n = parseFloat(x);
    return n > 0 ? Math.round(n * 100) / 100 : NaN;
  }
  const cifraCampo = n => (Number(n) || 0).toFixed(2).replace('.', ',');

  /** Modulo per correggere importo, descrizione (e per le spese segnate anche categoria e chi ha pagato). */
  function moduloModifica(x, segnata) {
    const opzCat = segnata ? categorie().map(c => `<option value="${esc(c.id)}"${c.id === (x.catId || (catPerNome(x.categoria) || {}).id) ? ' selected' : ''}>${esc(c.emoji)} ${esc(c.nome)}</option>`).join('') : '';
    return `<div class="modulo-modifica">
      <label class="campo-mod"><span>Importo</span><input id="e-imp" type="text" inputmode="decimal" value="${esc(cifraCampo(x.importo))}" aria-label="Importo"></label>
      <label class="campo-mod"><span>Descrizione</span><input id="e-neg" type="text" maxlength="60" value="${esc(x.negozio || '')}" placeholder="Es. Esselunga" aria-label="Descrizione"></label>
      ${segnata ? `<label class="campo-mod"><span>Categoria</span><select id="e-cat">${opzCat}</select></label>` : ''}
      ${segnata && partner() ? `<label class="campo-mod"><span>Chi ha pagato</span><select id="e-chi">${gruppo().map(n => `<option${n === x.chi ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>` : ''}
      ${!segnata && (x.titolo || x.testo) ? `<p class="tenue piccolo">Notifica: «${esc([x.titolo, x.testo].filter(Boolean).join(' — '))}»</p>` : ''}
      <span class="pillole"><button class="pillola verde piena" data-a="${segnata ? 'modifica-salva' : 'correggi-salva'}" data-id="${esc(x.id)}">Salva</button><button class="pillola neutra" data-a="modifica-apri" data-id="">Annulla</button></span>
    </div>`;
  }

  /** Pillola "Cancella" che al primo tocco diventa "Conferma" + "Annulla". */
  function pilloleCancella(chiave, attr, testo = 'Cancella') {
    return conferma === chiave
      ? `<span class="pillole"><button class="pillola rossa piena" ${attr}>Conferma</button><button class="pillola neutra" data-a="annulla-conferma">Annulla</button></span>`
      : `<button class="pillola rossa" ${attr}>${testo}</button>`;
  }

  function righeMovimenti(lista) {
    return lista.map(m => modifica === m.id ? `<div class="movimento in-modifica"><div class="emoji">${esc(m.emoji || '•')}</div>
        <div class="cresce">${moduloModifica(m, true)}</div></div>` : `
      <div class="movimento${m.id === appenaSegnata ? ' appena' : ''}">
        <div class="emoji">${esc(m.emoji || '•')}</div>
        <div class="cresce"><div class="negozio">${esc(m.negozio || m.categoria)}${m.auto ? '<span class="etichetta">da sola</span>' : ''}</div>
          <div class="tenue piccolo">${esc(m.tipo === 'pareggio' ? 'Pareggio' : m.categoria)}${partner() && m.chi ? ' · ' + esc(m.chi) : ''} · ${esc(quandoBreve(quandoDi(m)))}${S.coda.some(o => o.id === m.id) ? ' · ⏳' : ''}</div></div>
        <div style="text-align:right"><div><b>${euro(m.importo)}</b></div>
          ${m.tipo !== 'pareggio' && conferma !== 'togli:' + m.id ? `<button class="pillola neutra" data-a="modifica-apri" data-id="${esc(m.id)}">Modifica</button>` : ''}
          ${m.auto ? `<button class="pillola gialla" data-a="sbagliato" data-id="${esc(m.id)}">Sbagliato</button>` : pilloleCancella('togli:' + m.id, `data-a="togli" data-id="${esc(m.id)}"`)}</div>
      </div>`).join('');
  }

  // ---------- configurazione guidata
  function configurazione() {
    const passi = modo === 'unisciti' ? [0, 1, 4] : [0, 1, 2, 3, 4];
    const barraPassi = `<div class="passi">${passi.map(i => `<span class="${i <= passo ? 'fatto' : ''}"></span>`).join('')}</div>`;
    let h = `<div class="testata"><span class="marchio">Anya</span></div>${bannerProva()}${barraPassi}`;
    if (datiRovinati) h += `<div class="carta errore-carta"><div class="riga"><span>🛟</span><div class="cresce"><b>Ho dovuto ripartire</b>
      <div class="tenue piccolo">I dati salvati su questo telefono non si leggevano più (ne ho tenuta una copia da parte). Le spese già inviate sono tutte nel tuo foglio Google: scegli <b>"Ho già un foglio"</b> e selezionalo per ritrovarle.</div></div></div></div>`;

    if (passo === 0) {
      h += anya('Ciao! Sono <b>Anya</b>. Tengo io i conti delle spese: quando paghi col telefono ti chiedo solo <b>dove metterla</b>, con un tocco.');
      h += `<div class="carta">
        <p>✓ Riepiloghi del mese e conti di coppia, tutto qui dentro.</p>
        <p>✓ Una copia sempre aggiornata in un <b>foglio Google tuo</b>.</p>
        <p>✓ Niente computer acceso, niente account da creare.</p>
      </div>
      <button class="tasto" data-a="inizia" data-v="nuovo">Cominciamo</button>
      <button class="tasto secondario" data-a="inizia" data-v="unisciti">Ho già un foglio / mi hanno invitato</button>`;
    } else if (modo === 'unisciti' && passo === 1) {
      if (!S.config || !S.config.foglio) {
        h += anya('Perfetto! Scegli il foglio spese di Anya: <b>il tuo</b> (se l\'hai creato da un altro telefono o dal sito) oppure <b>quello che ti hanno condiviso</b> (ti è arrivata un\'email da Google). Potrò vedere <b>solo quel foglio</b>.');
        h += `<button class="tasto" data-a="scegli-foglio" ${occupato ? 'disabled' : ''}>${occupato ? 'Apro il foglio…' : 'Scegli il foglio condiviso'}</button>
          <button class="tasto leggero" data-a="indietro">Indietro</button>`;
      } else {
        const pers = S.config.persone || [];
        h += anya('Trovato! E tu chi sei?');
        h += `<div class="scelte">${pers.map(p => `<button class="scelta preferita" data-a="sono" data-v="${esc(p)}">${esc(p)}</button>`).join('')}</div>
          ${pers.length < 2 ? `<label for="nome">Oppure scrivi il tuo nome</label>
          <div class="riga"><input id="nome" class="cresce" type="text" data-campo="nome" value="${esc(bozza.nome)}" placeholder="Il tuo nome">
          <button class="tasto secondario" style="width:auto;margin:0" data-a="sono-nuovo">Sono io</button></div>` : ''}`;
      }
    } else if (passo === 1 && bozza.insieme === undefined) {
      h += anya('Prima una cosa: le spese le tieni <b>solo tu</b>, o le dividi con <b>qualcun altro</b>?');
      h += `<div class="due-strade">
        <button class="carta strada" data-a="insieme" data-v="no"><span class="strada-ico" aria-hidden="true">🙋</span><b>Solo io</b><span class="tenue piccolo">Tengo traccia delle mie spese</span></button>
        <button class="carta strada" data-a="insieme" data-v="si"><span class="strada-ico" aria-hidden="true">👫</span><b>Con qualcun altro</b><span class="tenue piccolo">Partner o coinquilino: divido e tengo i conti</span></button>
      </div>
      <button class="tasto leggero" data-a="indietro">Indietro</button>`;
    } else if (passo === 1) {
      h += anya(bozza.insieme
        ? 'Bene! Come vi chiamate? Così quando arriva una spesa ti chiedo chi ha pagato e tengo io i conti tra voi.'
        : 'Perfetto. Come ti chiami?');
      h += `<label for="nome">Il tuo nome</label>
        <input id="nome" type="text" data-campo="nome" value="${esc(bozza.nome)}" placeholder="Il tuo nome" autocomplete="given-name">
        ${bozza.insieme ? (() => { const l = (bozza.altriCampi = bozza.altriCampi || [bozza.partner || '']);
          return `<label for="altro-0">${l.length > 1 ? 'E le altre persone?' : 'E l\'altra persona?'}</label>
          ${l.map((x, i) => `<div class="riga campo-persona"><input id="altro-${i}" class="cresce" type="text" data-campo="altro-${i}" value="${esc(x)}" placeholder="Nome">
            ${i ? `<button class="pillola rossa" data-a="via-persona" data-v="${i}" aria-label="Togli questa persona">✕</button>` : ''}</div>`).join('')}
          <button class="tasto leggero aggiungi-persona" data-a="altra-persona">＋ Aggiungi un'altra persona</button>`; })() : ''}
        <button class="tasto" data-a="avanti">Avanti</button>
        <button class="tasto leggero" data-a="insieme" data-v="">${bozza.insieme ? 'Ho cambiato idea: solo io' : 'Indietro'}</button>`;
    } else if (passo === 2) {
      const tutte = CATEGORIE_BASE.concat(bozza.categorie.filter(c => !CATEGORIE_BASE.some(b => b.id === c.id)));
      h += anya('Dove vanno di solito i soldi? Tocca le categorie che ti servono. Potrai cambiarle quando vuoi.');
      h += `<div class="scelte">${tutte.map(c => {
        const on = bozza.categorie.some(x => x.id === c.id);
        return `<button class="scelta ${on ? 'attiva' : ''}" data-a="cat-bozza" data-id="${esc(c.id)}">${esc(c.emoji)} ${esc(c.nome)}</button>`;
      }).join('')}</div>
        <label for="nuova-cat">Aggiungi una categoria tua</label>
        <div class="riga"><input id="nuova-cat" class="cresce" type="text" placeholder="Nuova categoria">
        <button class="tasto secondario" style="width:auto;margin:0" data-a="cat-nuova-bozza">Aggiungi</button></div>
        <button class="tasto" data-a="avanti" ${bozza.categorie.length < 2 ? 'disabled' : ''}>Avanti</button>
        <button class="tasto leggero" data-a="indietro">Indietro</button>`;
    } else if (passo === 3) {
      h += anya('Ora creo il tuo <b>foglio spese</b> nel tuo Google Drive: è la tua copia di sicurezza e, se vuoi, il punto d\'incontro con il telefono di ' + (esc(bozza.partner.trim().replace(/, ([^,]*)$/, ' e $1')) || 'chi vuoi') + '. Potrò vedere <b>solo i file che creo io</b>.');
      h += `<button class="tasto" data-a="crea-foglio" ${occupato ? 'disabled' : ''}>${occupato ? 'Creo il foglio…' : 'Collega Google e crea il foglio'}</button>
        <button class="tasto leggero" data-a="indietro" ${occupato ? 'disabled' : ''}>Indietro</button>`;
    } else if (WEB) {
      h += anya('Fatto! Quando spendi qualcosa, tocca <b>＋</b> e dimmi quanto e per cosa: bastano pochi secondi, al resto penso io (foglio, riepilogo' + (partner() ? ', conti con ' + esc(elenco(altri())) : '') + ').');
      h += '<div class="carta"><p class="tenue piccolo">Consiglio: aggiungi Anya alla schermata Home (Condividi → Aggiungi alla schermata Home), così la apri al volo.</p></div>';
      h += '<button class="tasto" data-a="fine">Iniziamo!</button>';
    } else {
      const ascolto = PROVA || N.ascoltoAttivo();
      const avvisi = PROVA || N.avvisiPermessi();
      h += anya('Ultima cosa: per accorgermi dei pagamenti leggo le notifiche <b>solo delle app che scegli tu</b>. Di tutte le altre non guardo niente.');
      h += `<div class="carta">
        <div class="stato"><span class="pallino ${ascolto ? 'ok' : ''}"></span><div class="cresce"><b>Leggere le notifiche</b><div class="tenue piccolo">Impostazioni → Accesso alle notifiche → Anya</div></div>
          ${ascolto ? '<span class="tenue">attivo</span>' : '<button class="piccolo-tasto" data-a="permesso-ascolto">Attiva</button>'}</div>
        <div class="stato"><span class="pallino ${avvisi ? 'ok' : ''}"></span><div class="cresce"><b>Mandarti gli avvisi</b><div class="tenue piccolo">"Hai pagato 23,40 €: dove la metto?"</div></div>
          ${avvisi ? '<span class="tenue">attivo</span>' : '<button class="piccolo-tasto" data-a="permesso-avvisi">Attiva</button>'}</div>
      </div>
      ${appPagamento().length ? `<h2>Con quali app paghi?</h2><div class="carta">${listaApp()}<p class="tenue piccolo">Potrai cambiarle quando vuoi da Impostazioni.</p></div>` : ''}
      <button class="tasto" data-a="fine">${ascolto ? 'Fatto, iniziamo!' : 'Lo faccio dopo'}</button>`;
    }
    return h;
  }

  // ---------- comando iPhone (versione web)
  const pagamentiAccesi = () => !N || !N.pagamentiAccesi || N.pagamentiAccesi();
  function interruttore(acceso, etichetta, dati) {
    return `<button class="interruttore${acceso ? ' acceso' : ''}" role="switch" aria-checked="${acceso}" aria-label="${esc(etichetta)}" ${dati || 'data-a="pag-interruttore"'}><i></i></button>`;
  }

  /** Android: le app di cui leggo le notifiche (solo quelle accese; all'inizio solo Google Wallet). */
  function appPagamento() {
    if (!N || typeof N.appPagamento !== 'function') return [];
    try { const l = JSON.parse(N.appPagamento() || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; }
  }
  function listaApp() {
    const l = appPagamento();
    if (!l.length) return '';
    return `<div class="lista-app">${l.map(a => { const on = a.stato === 'si';
      return `<div class="riga riga-interruttore riga-app"><div class="cresce"><b>${esc(a.nome || a.pkg)}</b>
        ${a.vista && !on && a.stato !== 'no' ? '<div class="tenue piccolo">Mi ha mandato un importo: è un\'app con cui paghi?</div>' : ''}</div>
        ${interruttore(on, 'Leggi le notifiche di ' + (a.nome || a.pkg), `data-a="app-cambia" data-id="${esc(a.pkg)}" data-v="${on ? 'no' : 'si'}"`)}</div>`; }).join('')}</div>
      <p class="tenue piccolo">Leggo solo le app accese. Le notifiche delle altre non le guardo.</p>`;
  }

  function cartaApplePay() {
    const acceso = pagamentiAccesi();
    const ok = N && N.comandoCollegato ? N.comandoCollegato() : 0;
    const fatto = !ok && N && N.comandoFatto ? N.comandoFatto() : 0;
    const testa = `<div class="riga riga-interruttore"><div class="cresce"><b>Pagamenti Apple Pay automatici</b>
      <div class="tenue piccolo">${!acceso ? 'Spenti: le spese le segni tu con ＋.' : ok ? 'Accesi e collegati.' : fatto ? 'Accesi: aspetto il primo pagamento per confermare.' : 'Accesi: manca solo il collegamento qui sotto.'}</div></div>${interruttore(acceso, 'Pagamenti Apple Pay automatici')}</div>`;
    if (!acceso) return `<h2>Pagamenti</h2><div class="carta">${testa}</div>`;
    if (ok) {
      const d = new Date(ok);
      return `<h2>Pagamenti</h2><div class="carta">${testa}<div class="riga" style="margin-top:10px"><span>✅</span><div class="cresce"><b>Apple Pay collegato</b><div class="tenue piccolo">Ultimo pagamento arrivato da solo il ${d.getDate()} ${MESI[d.getMonth()]}. Non devi fare altro.</div></div></div>
        <details class="avanzato"><summary class="tenue piccolo">Ho cambiato iPhone o non arrivano più</summary>${guidaComando()}</details></div>`;
    }
    if (fatto) return `<h2>Pagamenti</h2><div class="carta">${testa}<div class="riga" style="margin-top:10px"><span>⏳</span><div class="cresce"><b>Comando installato</b>
        <div class="tenue piccolo">Al tuo prossimo pagamento con Apple Pay mi arriva da solo e qui compare ✅. Non devi rifare niente.</div></div></div>
        <details class="avanzato"><summary class="tenue piccolo">Non arriva? Rivedi i passaggi</summary>${guidaComando()}
          <button class="tasto leggero" data-a="comando-fatto" data-v="no">Non l'ho ancora fatto</button></details></div>`;
    return `<h2>Pagamenti</h2><div class="carta">${testa}${guidaComando()}
      <button class="tasto" data-a="comando-fatto" data-v="si">✓ Ho fatto i due passaggi</button></div>`;
  }

  function guidaComando() {
    const link = N && N.linkComando ? N.linkComando() : '';
    const pronto = (window.ANYA_WEB && window.ANYA_WEB.comandoIcloud) || '';
    const manuale = guidaManuale(link);
    if (!pronto) return manuale;
    return `<div class="carta guida">
      <p><b>Due passaggi, una volta sola:</b></p>
      <ol>
        <li>Tocca qui e scegli <b>Aggiungi comando</b>:<br><button class="tasto" data-a="apri-link" data-v="${esc(pronto)}" style="margin-top:8px">⬇️ Scarica il comando Anya</button></li>
        <li>Apri <b>Comandi</b> → scheda <b>Automazione</b> → <b>+</b> → <b>Wallet</b> (o <b>Transazione</b>). Seleziona le tue carte, scegli <b>Esegui immediatamente</b>, poi <b>Nuovo comando vuoto</b>. Cerca l'azione <b>Esegui comando</b>, tocca <i>Comando rapido</i> e scegli <b>Anya</b>. Tocca la freccetta <b>›</b> e come <b>Input</b> scegli <b>Input comando rapido</b>. Salva con ✓.</li>
      </ol>
      <p class="tenue piccolo">Non toccare il comando Anya a mano: parte da solo quando paghi. Funziona con Apple Pay nei negozi, non con gli acquisti online.</p>
      <details class="avanzato"><summary class="tenue piccolo">Preferisci costruirlo a mano?</summary>${manuale}</details>
    </div>`;
  }

  function guidaManuale(link) {
    return `<div class="carta guida">
      <p><b>Nell'app Comandi dell'iPhone:</b></p>
      <ol>
        <li>Apri <b>Comandi</b> → scheda <b>Automazione</b> → <b>+</b> → scegli <b>Wallet</b> (su alcuni iPhone si chiama <b>Transazione</b>).</li>
        <li>Seleziona le tue carte e scegli <b>Esegui immediatamente</b>. Poi tocca <b>Nuovo comando vuoto</b>.</li>
        <li>Aggiungi l'azione <b>Codifica URL</b> e come testo metti la variabile <b>Importo</b> (tocca <i>Input comando</i> e scegli Importo).</li>
        <li>Aggiungi un'altra <b>Codifica URL</b> con la variabile <b>Esercente</b> (il negozio).</li>
        <li>Aggiungi l'azione <b>Apri URL</b>. Nel suo campo metti 4 pezzi di fila, senza spazi:
          <ol type="a">
            <li><b>incolla il link</b> qui sotto (finisce con <code>importo=</code>);</li>
            <li>dalla <b>barra sopra la tastiera</b> scegli il primo <b>Testo codificato</b> (quello dell'Importo);</li>
            <li>scrivi a mano <code>&amp;negozio=</code></li>
            <li>dalla barra scegli il secondo <b>Testo codificato</b> (quello dell'Esercente).</li>
          </ol>
        </li>
      </ol>
      ${link ? `<div class="link-comando">${esc(link)}</div><button class="tasto secondario" data-a="copia-link">📋 Copia il link</button>` : ''}
      <p class="tenue piccolo" style="margin-top:12px">Alla fine il campo di <b>Apri URL</b> deve apparire così:</p>
      <div class="url-finale"><span>…/anya/?pagamento=1&amp;importo=</span><span class="pastiglia">Testo codificato</span><span>&amp;negozio=</span><span class="pastiglia">Testo codificato</span></div>
      <p class="tenue piccolo">Le pastiglie blu sono variabili: si scelgono dalla barra sopra la tastiera, non si scrivono.</p>
      <p class="tenue piccolo">Funziona con i pagamenti Apple Pay nei negozi, non con gli acquisti online. Se un pagamento non arriva, lo aggiungi a mano.</p>
    </div>`;
  }

  // ---------- oggi
  function vistaOggi() {
    const oggi = new Date(), questo = meseDi(oggi);
    const delMese = spese(S.movimenti.filter(m => m.mese === questo));
    const tot = delMese.reduce((s, m) => s + m.importo, 0);
    const n = S.attesa.length;
    const ascolto = PROVA || N.ascoltoAttivo();

    let h = `<div class="testata"><span class="marchio">Anya</span>${statoSinc()}</div>${bannerProva()}`;
    h += anya(fraseOggi(n, tot, oggi));
    if (memoriaPiena) h += `<div class="carta errore-carta"><div class="riga"><span>⚠️</span><div class="cresce"><b>Non riesco a salvare sul telefono</b>
        <div class="tenue piccolo">La memoria per Anya è piena. ${S.coda.length ? 'Tocca "Aggiorna adesso" con internet: le spese vanno nel foglio e qui si libera spazio.' : 'Le spese sono già nel foglio Google.'}</div></div></div>
        ${S.coda.length ? '<button class="tasto secondario" data-a="sinc">↻ Aggiorna adesso</button>' : ''}</div>`;
    if (datiRovinati) h += `<div class="carta errore-carta"><div class="riga"><span>🛟</span><div class="cresce"><b>Ho dovuto ripartire</b>
        <div class="tenue piccolo">I dati salvati su questo telefono non si leggevano più. Ne ho tenuta una copia da parte; le spese già inviate sono tutte nel tuo foglio Google.</div></div></div>
        <span class="pillole"><button class="pillola neutra" data-a="rovinati-ok">Ho capito</button></span></div>`;
    if (erroreRecente) h += `<div class="carta errore-carta"><div class="riga"><span>⚠️</span><div class="cresce"><b>${erroreRecente.startsWith('PAGINA') ? 'Anya si è riavviata da sola' : 'Anya si è chiusa di colpo'}</b>
        <div class="tenue piccolo">Mi sono annotata il motivo: mandalo a chi ti ha dato l'app, serve a correggerlo.</div></div></div>
        <details><summary class="tenue piccolo">Vedi il dettaglio</summary><pre class="errore-testo">${esc(erroreRecente)}</pre></details>
        <span class="pillole"><button class="pillola verde" data-a="errore-copia">Copia</button><button class="pillola neutra" data-a="errore-ok">Ho capito</button></span></div>`;

    if (!ascolto && pagamentiAccesi()) {
      h += `<div class="carta"><div class="riga"><span class="pallino"></span><div class="cresce"><b>Non vedo le notifiche</b><div class="tenue piccolo">Senza questo permesso non mi accorgo dei pagamenti.</div></div>
        <button class="piccolo-tasto" data-a="permesso-ascolto">Attiva</button></div></div>`;
    }
    h += S.attesa.map(cartaPagamento).join('');
    h += `<button class="tasto grande-piu" data-a="vai" data-v="aggiungi">＋ Segna una spesa</button>`;

    h += cartaMese(oggi, delMese, tot);
    if (partner()) h += cartaSaldo(true);

    if (S.movimenti.length) h += `<h2>Ultimi movimenti</h2><div class="carta">${righeMovimenti(S.movimenti.slice(0, 5))}
      ${S.movimenti.length > 5 ? '<button class="piccolo-tasto vedi-tutti" data-a="vai" data-v="riepilogo">Vedi tutti</button>' : ''}</div>`;
    return h;
  }

  /** Il mese in corso a colpo d'occhio: totale, confronto con lo stesso giorno del mese scorso, giorni, dove vanno. */
  function cartaMese(oggi, delMese, tot) {
    const g = oggi.getDate(), giorni = new Date(oggi.getFullYear(), oggi.getMonth() + 1, 0).getDate();
    const perGiorno = Array(giorni).fill(0);
    for (const m of delMese) { const d = new Date(quandoDi(m)).getDate(); if (d >= 1 && d <= giorni) perGiorno[d - 1] += m.importo; }
    const alto = Math.max(...perGiorno, 1);
    const prima = spese(S.movimenti.filter(m => m.mese === spostaMese(meseDi(oggi), -1) && new Date(quandoDi(m)).getDate() <= g));
    const totPrima = prima.reduce((s, m) => s + m.importo, 0);
    const meseScorso = MESI[(oggi.getMonth() + 11) % 12];
    let confronto = '';
    if (totPrima) {
      const d = tot - totPrima;
      confronto = Math.abs(d) < 1 ? `Come ${meseScorso} a quest'ora.`
        : `${euro(Math.abs(d))} ${d > 0 ? 'in più' : 'in meno'} di ${meseScorso} a quest'ora.`;
    } else if (!delMese.length) confronto = 'Ancora nessuna spesa questo mese.';
    const barre = perGiorno.map((v, i) => `<i class="${i + 1 === g ? 'oggi' : i + 1 > g ? 'dopo' : ''}" style="height:${v ? Math.max(8, v / alto * 100) : 4}%"></i>`).join('');

    const perCat = {};
    for (const m of delMese) perCat[m.categoria] = (perCat[m.categoria] || 0) + m.importo;
    const righe = Object.entries(perCat).sort((a, b) => b[1] - a[1]);
    const prime = righe.slice(0, 3), resto = righe.slice(3).reduce((s, [, v]) => s + v, 0);
    if (resto) prime.push(['Il resto', resto]);
    const toni = [100, 62, 38, 20];
    const dove = !prime.length ? '' : `<div class="dove"><div class="dove-barra">${prime.map(([n, v], i) =>
        `<i style="width:${v / tot * 100}%;background:${n === 'Il resto' ? 'var(--linea)' : colore(n)}"></i>`).join('')}</div>
      <div class="dove-voci">${prime.map(([n, v], i) => { const c = catPerNome(n);
        return `<span><i style="background:${n === 'Il resto' ? 'var(--linea)' : colore(n)}"></i>${c ? esc(c.emoji) + ' ' : ''}${esc(n)} <b>${euro(v)}</b></span>`; }).join('')}</div></div>`;

    return `<button class="carta mese-oggi cliccabile" data-a="vai" data-v="riepilogo">
      <div class="riga"><span class="cresce tenue">Speso a ${MESI[oggi.getMonth()]}</span><span class="tenue piccolo">Il mese ›</span></div>
      <div class="cifra grande-cifra">${euro(tot)}</div>
      ${confronto ? `<div class="tenue piccolo">${confronto}</div>` : ''}
      <div class="giorni" aria-hidden="true">${barre}</div>
      <div class="giorni-assi tenue"><span>1</span><span>${giorni}</span></div>
      ${dove}
    </button>`;
  }

  /** Cosa dice Anya nella schermata Oggi: lo stato vero, non una frase fissa. */
  function fraseOggi(n, tot, oggi) {
    const chi = io() ? ', ' + esc(io()) : '';
    if (n) return `Ciao${chi}! ${n === 1 ? 'C\'è un pagamento' : `Ci sono ${n} pagamenti`} da sistemare: ${n === 1 ? 'dimmi dove lo metto' : 'dimmi dove li metto'}.`;
    let f = `Tutto in ordine${chi}. A ${MESI[oggi.getMonth()]} siamo a <b>${euro(tot)}</b>`;
    const ultimo = spese(S.movimenti)[0];
    if (ultimo) f += `; l'ultima spesa: ${euro(ultimo.importo)}${ultimo.negozio ? ' da ' + esc(ultimo.negozio) : ''} in ${esc(ultimo.categoria)}, ${esc(quandoBreve(quandoDi(ultimo)))}`;
    f += '.';
    if (partner()) {
      const mie = passaggi().filter(t => t.da === io() || t.a === io());
      f += !mie.length ? ` Con ${esc(elenco(altri()))} siete pari.` : ' ' + mie.map(frasePassaggio).join(', ') + '.';
    }
    if (!S.movimenti.length) {
      // "ti chiedo io" solo se i pagamenti arrivano davvero da soli (notifiche su Android, comando Apple Pay su iPhone)
      const automatici = pagamentiAccesi() && (WEB ? !!((N.comandoCollegato && N.comandoCollegato()) || (N.comandoFatto && N.comandoFatto())) : !PROVA && N.ascoltoAttivo());
      f = automatici ? `Tutto pronto${chi}! Al prossimo pagamento col telefono ti chiedo io dove metterlo.`
        : `Tutto pronto${chi}! Quando spendi qualcosa tocca <b>＋ Segna una spesa</b>: ci vogliono pochi secondi.`;
    }
    return f;
  }

  function cartaPagamento(p) {
    if (modifica === p.id) return `<div class="carta evidente"><div class="domanda">Correggi la spesa</div>${moduloModifica(p, false)}</div>`;
    const testa = `<div class="riga"><div class="cresce"><div class="negozio">${esc(p.negozio || 'Negozio sconosciuto')}</div>
      <div class="tenue piccolo">${esc(p.nomeApp || '')} · ${esc(quandoBreve(p.quando))}</div></div>
      <div class="cifra">${euro(p.importo)}</div></div>`;

    if (p.fidata !== true) {          // app mai vista: e' davvero un pagamento?
      return `<div class="carta evidente">${testa}
        <p class="tenue piccolo">«${esc((p.titolo || '') + ' — ' + (p.testo || ''))}»</p>
        <div class="domanda">È un'app con cui paghi? Se sì, da ora seguo i suoi pagamenti.</div>
        <div class="scelte">
          <button class="scelta preferita" data-a="segui" data-id="${esc(p.id)}" data-v="si">Sì, seguila</button>
          <button class="scelta via" data-a="segui" data-id="${esc(p.id)}" data-v="no">No, ignorala</button>
        </div></div>`;
    }
    if (p.scelta && partner()) {   // secondo tasto: chi ha pagato
      const c = cat(p.scelta);
      return `<div class="carta evidente">${testa}
        <div class="domanda">${c ? esc(c.emoji) + ' ' + esc(c.nome) : ''}: chi ha pagato?</div>
        <div class="scelte">
          ${gruppo().map(nm => `<button class="scelta preferita" data-a="chi" data-id="${esc(p.id)}" data-v="${esc(nm)}">${esc(nm)}</button>`).join('')}
          <button class="scelta via" data-a="scelta-indietro" data-id="${esc(p.id)}">↩ Indietro</button>
        </div></div>`;
    }
    const pref = preferita(p);
    const ordinate = categorie().slice().sort((a, b) => (b.id === pref) - (a.id === pref));
    return `<div class="carta evidente">${testa}
      <div class="domanda">${p.chiedi ? 'Ok, dove la metto allora?' : 'Dove la metto?'}</div>
      <div class="scelte">${ordinate.map(c => `<button class="scelta ${c.id === pref ? 'preferita' : ''}" data-a="categoria" data-id="${esc(p.id)}" data-v="${esc(c.id)}">${c.id === pref ? '⭐ ' : ''}${esc(c.emoji)} ${esc(c.nome)}</button>`).join('')}
        ${nuovaCatPer === p.id ? '' : `<button class="scelta piu-cat" data-a="nuova-cat-apri" data-id="${esc(p.id)}" aria-label="Nuova categoria">＋</button>`}
        </div>${nuovaCatPer === p.id ? `<div class="nuova-cat">
          <input id="p-nuova-cat" type="text" maxlength="40" placeholder="Nuova categoria, es. Palestra" aria-label="Nome della nuova categoria">
          <span class="pillole"><button class="pillola verde piena" data-a="nuova-cat-salva" data-id="${esc(p.id)}">Crea e mettila qui</button><button class="pillola neutra" data-a="nuova-cat-apri" data-id="">Annulla</button></span></div>` : ''}
        <div class="riga-pillole">${conferma === 'ignora:' + p.id ? '' : `<button class="pillola neutra" data-a="modifica-apri" data-id="${esc(p.id)}">✎ Correggi</button>`}${pilloleCancella('ignora:' + p.id, `data-a="ignora" data-id="${esc(p.id)}"`, 'Non è una spesa')}</div></div>`;
  }

  /** "Erica ti deve 10 €" / "Devi 10 € a Erica" / "Luca deve 5 € a Erica". */
  function frasePassaggio(t) {
    if (t.a === io()) return `${esc(t.da)} ti deve <b>${euro(t.importo)}</b>`;
    if (t.da === io()) return `Devi <b>${euro(t.importo)}</b> a ${esc(t.a)}`;
    return `${esc(t.da)} deve <b>${euro(t.importo)}</b> a ${esc(t.a)}`;
  }
  function cartaSaldo(breve) {
    const tr = passaggi(), titolo = `Conti con ${esc(elenco(altri()))}`;
    const testo = !tr.length ? (altri().length > 1 ? 'Siete tutti pari 👌' : 'Siete pari 👌') : tr.map(frasePassaggio).join('<br>');
    if (breve) return `<button class="carta totale cliccabile" data-a="vai" data-v="riepilogo"><div><div class="tenue">${titolo}</div><div class="saldo">${testo}</div></div><span class="tenue">›</span></button>`;
    const parti = gruppo().length === 2 ? 'a metà per ciascuno' : `in parti uguali tra ${gruppo().length}`;
    return `<div class="carta"><div class="tenue">${titolo}</div>
      ${!tr.length ? `<div class="saldo grande-saldo">${testo}</div>` : tr.map((t, k) => `<div class="riga passaggio"><div class="cresce saldo">${frasePassaggio(t)}</div>
        ${conferma === 'pareggia:' + k
          ? `<span class="pillole"><button class="pillola piena-verde" data-a="pareggia" data-v="${k}">Confermo</button><button class="pillola neutra" data-a="annulla-conferma">Annulla</button></span>`
          : `<button class="pillola verde" data-a="pareggia" data-v="${k}">🤝 Pagato</button>`}</div>`).join('')}
      <p class="tenue piccolo">Le spese "da dividere" valgono ${parti}. Tocca "Pagato" quando qualcuno salda: lo segno io.</p></div>`;
  }

  // ---------- riepilogo
  const COLORI_CAT = ['var(--accento)', '#E3A93B', '#D7684A', '#4F7CAC', '#9467B0', '#4FA39A', '#C0557D', '#5B6C8F', '#A0705A'];
  const coloreCat = i => COLORI_CAT[i % COLORI_CAT.length];
  /** Ogni categoria ha sempre lo stesso colore, in tutte le schermate. */
  function colore(nome) {
    if (nome === 'Il resto') return 'var(--linea)';
    const i = categorie().findIndex(c => c.nome === nome);
    return coloreCat(i >= 0 ? i : categorie().length + (nome.length % 3));
  }

  /** Torta (ciambella) delle categorie del mese, col totale al centro. */
  function torta(righe, tot) {
    const R = 56, C = 2 * Math.PI * R;
    let giro = 0;
    const fette = !tot ? `<circle r="${R}" cx="70" cy="70" fill="none" stroke="var(--linea)" stroke-width="16"/>`
      : righe.map(([n, v]) => {
        const l = v / tot * C, f = `<circle r="${R}" cx="70" cy="70" fill="none" stroke="${colore(n)}" stroke-width="16"
          stroke-dasharray="${Math.max(0, l - (righe.length > 1 ? 1.5 : 0)).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-giro).toFixed(2)}"/>`;
        giro += l; return f;
      }).join('');
    return `<div class="torta"><svg viewBox="0 0 140 140" role="img" aria-label="Spese per categoria"><g transform="rotate(-90 70 70)">${fette}</g></svg>
      <div class="torta-centro"><span class="tenue piccolo">Speso</span><b${euro(tot).length > 12 ? ' class="lunga"' : euro(tot).length > 9 ? ' class="media"' : ''}>${euro(tot)}</b></div></div>`;
  }

  // ---------- bilancio: somma delle spese tra due date, per le categorie scelte
  const giornoTesto = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  function periodoPronto(k) {
    const oggi = new Date(), a = giornoTesto(oggi);
    if (k === '3m') return [giornoTesto(new Date(oggi.getFullYear(), oggi.getMonth() - 2, 1)), a];
    if (k === '6m') return [giornoTesto(new Date(oggi.getFullYear(), oggi.getMonth() - 5, 1)), a];
    if (k === 'anno') return [`${oggi.getFullYear()}-01-01`, a];
    if (k === '12m') return [giornoTesto(new Date(oggi.getFullYear(), oggi.getMonth() - 11, 1)), a];
    return null;
  }
  /** Piccolo calendario: primo tocco = dal, secondo tocco = al. */
  function calendarioPeriodo(B) {
    const oggiT = giornoTesto(new Date());
    const cm = B.calMese || (B.a || B.da || oggiT).slice(0, 7);
    const [y, mm] = cm.split('-').map(Number);
    const primo = new Date(y, mm - 1, 1), giorni = new Date(y, mm, 0).getDate();
    const vuoti = (primo.getDay() + 6) % 7;           // lunedi' per primo
    const breve = t => { if (!t) return '—'; const [, m2, d2] = t.split('-'); return `${Number(d2)} ${MESI[Number(m2) - 1].slice(0, 3)}`; };
    let celle = '';
    for (let i = 0; i < vuoti; i++) celle += '<span></span>';
    for (let d = 1; d <= giorni; d++) {
      const t = `${cm}-${String(d).padStart(2, '0')}`;
      const fine = B.a || B.da;
      const cls = [t === B.da ? 'inizio' : '', t === fine ? 'fine' : '', B.da && B.a && t > B.da && t < B.a ? 'dentro' : '', t === oggiT ? 'oggi' : ''].filter(Boolean).join(' ');
      celle += `<button class="giorno ${cls}" data-a="b-giorno" data-v="${t}" aria-label="${d} ${MESI[mm - 1]}"${t === B.da || t === B.a ? ' aria-pressed="true"' : ''}>${d}</button>`;
    }
    const scelta = `<button class="cal-scelta${B.calAperto ? ' aperta' : ''}" data-a="b-apri-cal" aria-expanded="${!!B.calAperto}" aria-label="Scegli le date">
        <span class="${B.calAperto && !B.da ? 'attesa' : ''}"><small>Dal</small><b>${breve(B.da)}</b></span>
        <span class="${B.calAperto && B.da && !B.a ? 'attesa' : ''}"><small>Al</small><b>${breve(B.a)}</b></span>
        <i class="cal-icona" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/></svg></i></button>`;
    if (!B.calAperto) return `<div class="cal">${scelta}</div>`;
    return `<div class="cal">
      ${scelta}
      <div class="cal-testa"><button class="piccolo-tasto" data-a="b-cal" data-v="-1" aria-label="Mese prima">‹</button><b>${MESI[mm - 1]} ${y}</b><button class="piccolo-tasto" data-a="b-cal" data-v="1" aria-label="Mese dopo">›</button></div>
      <div class="cal-sett">${['L', 'M', 'M', 'G', 'V', 'S', 'D'].map(x => `<span>${x}</span>`).join('')}</div>
      <div class="cal-giorni">${celle}</div>
      <p class="tenue piccolo cal-aiuto">${!B.da || B.a ? 'Tocca il primo giorno, poi l\'ultimo.' : 'Ora tocca l\'ultimo giorno.'}</p>
    </div>`;
  }

  function vistaBilancio() {
    if (!S.bilancio) S.bilancio = { periodo: '3m', da: '', a: '', cat: [] };
    const B = S.bilancio;
    if (!B.da) { const p = periodoPronto('3m'); B.da = p[0]; B.a = p[1]; B.calMese = ''; }
    const da = B.da, a = B.a;
    const tutte = categorie();
    const scelte = B.cat.length ? B.cat : null;     // null = tutte
    const dentro = spese(S.movimenti).filter(m => {
      const g = String(m.data).slice(0, 10);
      return (!da || g >= da) && (!a || g <= a) && (!scelte || scelte.includes(m.categoria));
    });
    const tot = dentro.reduce((s, m) => s + m.importo, 0);
    const perCat = {};
    for (const m of dentro) perCat[m.categoria] = (perCat[m.categoria] || 0) + m.importo;
    const righe = Object.entries(perCat).sort((x, y) => y[1] - x[1]);
    const perMese = {};
    for (const m of dentro) perMese[m.mese] = (perMese[m.mese] || 0) + m.importo;
    const mesi = Object.entries(perMese).sort((x, y) => x[0] < y[0] ? 1 : -1);
    const nMesi = mesi.length || 1;
    const dataBella = t => { if (!t) return '…'; const [y, mm, dd] = t.split('-'); return `${Number(dd)} ${MESI[Number(mm) - 1].slice(0, 3)} ${y}`; };

    let h = `<div class="testata"><span class="marchio">Bilancio</span>${statoSinc()}</div>${bannerProva()}${anya('')}
      <div class="carta">
        <div class="domanda" style="margin-top:0">Periodo</div>
        ${calendarioPeriodo(B)}
        <div class="domanda">Categorie</div>
        <div class="icone-cat"><button class="icona-cat${!scelte ? ' accesa' : ''}" style="--col:var(--accento)" data-a="b-cat" data-v="" aria-pressed="${!scelte}"><span>✦</span><small>Tutte</small></button>
          ${tutte.map(c => { const on = !!(scelte && scelte.includes(c.nome));
            return `<button class="icona-cat${on ? ' accesa' : ''}" style="--col:${colore(c.nome)}" data-a="b-cat" data-v="${esc(c.nome)}" aria-pressed="${on}" aria-label="${esc(c.nome)}"><span>${esc(c.emoji)}</span><small>${esc(c.nome)}</small></button>`; }).join('')}</div>
      </div>`;

    if (!dentro.length) return h + '<div class="carta vuoto"><p>Nessuna spesa in questo periodo con queste categorie.</p></div>';

    h += `<div class="carta torta-carta">${torta(righe, tot)}
      <div class="tenue piccolo" style="text-align:center">${dentro.length} ${dentro.length === 1 ? 'spesa' : 'spese'} · in media ${euro(tot / nMesi)} al mese</div></div>`;
    const max = righe[0][1];
    h += `<h2>Per categoria</h2><div class="carta">${righe.map(([nome, v], i) => {
      const c = catPerNome(nome), pc = v / tot * 100;
      return `<div class="barra-cat"><div class="riga"><span class="mini-torta" style="--pc:${pc.toFixed(1)}%;--col:${colore(nome)}" aria-hidden="true"></span>
        <span class="cresce">${c ? c.emoji : '🏷️'} ${esc(nome)}</span><span class="tenue piccolo">${Math.round(pc)}%</span><b>${euro(v)}</b></div>
        <div class="traccia"><div style="width:${Math.max(3, v / max * 100)}%;background:${colore(nome)}"></div></div></div>`;
    }).join('')}</div>`;
    h += `<h2>Mese per mese</h2><div class="carta">${mesi.map(([m, v]) => {
      const pc = v / tot * 100;
      return `<div class="riga mese-riga"><span class="mini-torta" style="--pc:${pc.toFixed(1)}%;--col:var(--accento)" aria-hidden="true"></span>
        <span class="cresce" style="text-transform:capitalize">${esc(nomeMese(m))}</span><span class="tenue piccolo">${Math.round(pc)}%</span><b>${euro(v)}</b></div>`;
    }).join('')}</div>`;
    return h;
  }

  /** Filtro per data: un giorno o da un giorno a un altro, dentro il mese che stai guardando. */
  function filtroData(m) {
    if (filtro.da && filtro.da.slice(0, 7) !== m) { filtro.da = ''; filtro.a = ''; }
    const g = t => Number(t.slice(8, 10));
    const testo = !filtro.da ? 'Tutto il mese' : !filtro.a || filtro.a === filtro.da ? `${g(filtro.da)} ${MESI[Number(m.slice(5, 7)) - 1]}`
      : `Dal ${g(filtro.da)} al ${g(filtro.a)} ${MESI[Number(m.slice(5, 7)) - 1].slice(0, 3)}`;
    let h = `<button class="filtro filtro-data${filtro.da ? ' attivo' : ''}" data-a="f-cal" aria-expanded="${filtro.cal}"><span>Data</span><b><svg class="ico-cal" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>${testo}</b></button>`;
    if (!filtro.cal) return h;
    const [y, mm] = m.split('-').map(Number), giorni = new Date(y, mm, 0).getDate(), vuoti = (new Date(y, mm - 1, 1).getDay() + 6) % 7;
    const oggiT = giornoTesto(new Date()), fino = filtro.a || filtro.da;
    let celle = '';
    for (let i = 0; i < vuoti; i++) celle += '<span></span>';
    for (let d = 1; d <= giorni; d++) {
      const t = `${m}-${String(d).padStart(2, '0')}`;
      const cls = [t === filtro.da ? 'inizio' : '', t === fino ? 'fine' : '', filtro.da && t > filtro.da && t < fino ? 'dentro' : '', t === oggiT ? 'oggi' : ''].filter(Boolean).join(' ');
      celle += `<button class="giorno ${cls}" data-a="f-giorno" data-v="${t}"${t > oggiT ? ' disabled' : ''}>${d}</button>`;
    }
    return h + `<div class="carta cal cal-piccolo">
      <div class="cal-sett">${['L', 'M', 'M', 'G', 'V', 'S', 'D'].map(x => `<span>${x}</span>`).join('')}</div>
      <div class="cal-giorni">${celle}</div>
      <p class="tenue piccolo cal-aiuto">${!filtro.da || filtro.a ? 'Tocca un giorno, o il primo e poi l\'ultimo.' : 'Tocca l\'ultimo giorno, o di nuovo lo stesso per vedere solo quello.'}</p>
      ${filtro.da ? '<div style="text-align:center"><button class="pillola neutra" data-a="f-tutto">Tutto il mese</button></div>' : ''}</div>`;
  }

  /** I movimenti del mese passati dai filtri (cerca, categoria, chi), col totale di quelli trovati. */
  function listaFiltrata(tutti) {
    const q = filtro.q.trim().toLowerCase();
    const fino = filtro.a || filtro.da;
    const l = tutti.filter(x => (!filtro.cats.length || filtro.cats.includes(x.categoria)) && (!filtro.chi || x.chi === filtro.chi)
      && (!filtro.da || (String(x.data).slice(0, 10) >= filtro.da && String(x.data).slice(0, 10) <= fino))
      && (!q || [x.negozio, x.nota, x.categoria].join(' ').toLowerCase().includes(q)));
    const attivo = q || filtro.cats.length || filtro.chi || filtro.da;
    if (!l.length) return `<div class="vuoto"><p>Nessuna spesa con questi filtri.</p><button class="pillola neutra" data-a="f-azzera">Togli i filtri</button></div>`;
    const tot = spese(l).reduce((s2, x) => s2 + x.importo, 0);
    return (attivo ? `<div class="riga trovate"><span class="cresce tenue">${l.length} ${l.length === 1 ? 'spesa trovata' : 'spese trovate'}</span><b>${euro(tot)}</b>
      <button class="pillola neutra" data-a="f-azzera">Togli i filtri</button></div>` : '') + righeMovimenti(l);
  }

  function vistaRiepilogo() {
    const questo = meseDi(new Date());
    const m = meseVisto || questo;
    const delMese = spese(S.movimenti.filter(x => x.mese === m));
    const prima = spese(S.movimenti.filter(x => x.mese === spostaMese(m, -1)));
    const tot = delMese.reduce((s, x) => s + x.importo, 0);
    const totPrima = prima.reduce((s, x) => s + x.importo, 0);
    const perCat = {};
    for (const x of delMese) perCat[x.categoria] = (perCat[x.categoria] || 0) + x.importo;
    const righe = Object.entries(perCat).sort((a, b) => b[1] - a[1]);
    const max = righe.length ? righe[0][1] : 1;
    const diff = totPrima ? Math.round((tot - totPrima) / totPrima * 100) : null;

    let h = `<div class="testata"><span class="marchio">Il mese</span>${statoSinc()}</div>${bannerProva()}${anya('')}
      <div class="mesi"><button class="piccolo-tasto" data-a="mese" data-v="-1" aria-label="Mese prima">‹</button>
        <b>${nomeMese(m)}</b>
        <button class="piccolo-tasto" data-a="mese" data-v="1" ${m >= questo ? 'disabled' : ''} aria-label="Mese dopo">›</button></div>
      <div class="carta torta-carta">${torta(righe, tot)}
        <div class="tenue piccolo" style="text-align:center">${delMese.length} ${delMese.length === 1 ? 'spesa' : 'spese'}${diff === null ? '' : ` · ${diff >= 1000 ? 'più di 10 volte' : (diff > 0 ? '+' : '') + diff + '%'} rispetto a ${nomeMese(spostaMese(m, -1)).split(' ')[0]}`}</div></div>`;

    if (righe.length) {
      h += `<h2>Per categoria</h2><div class="carta">${righe.map(([nome, v]) => {
        const c = catPerNome(nome);
        const i = righe.findIndex(x => x[0] === nome), pc = v / tot * 100;
        return `<div class="barra-cat"><div class="riga"><span class="mini-torta" style="--pc:${pc.toFixed(1)}%;--col:${colore(nome)}" aria-hidden="true"></span>
          <span class="cresce">${c ? c.emoji : '🏷️'} ${esc(nome)}</span><span class="tenue piccolo">${Math.round(pc)}%</span><b>${euro(v)}</b></div>
          <div class="traccia"><div style="width:${Math.max(3, v / max * 100)}%;background:${colore(nome)}"></div></div></div>`;
      }).join('')}</div>`;
    } else {
      h += '<div class="carta vuoto"><p>Nessuna spesa in questo mese.</p></div>';
    }

    if (partner()) {
      const chi = gruppo().map(p => [p, delMese.filter(x => x.chi === p).reduce((s, x) => s + x.importo, 0)]);
      h += `<h2>Chi ha pagato</h2><div class="carta">${chi.map(([p, v]) => `<div class="riga" style="padding:6px 0"><span class="cresce">${esc(p)}</span><b>${euro(v)}</b></div>`).join('')}</div>`;
      h += cartaSaldo(false);
    }
    const tutti = S.movimenti.filter(x => x.mese === m);
    if (tutti.length) {
      const cats = [...new Set(tutti.map(x => x.categoria))].sort();
      const chi = [...new Set(tutti.map(x => x.chi).filter(Boolean))];
      const scelte = filtro.cats;
      h += `<div class="testa-mov"><h2>Movimenti di ${nomeMese(m).split(' ')[0]}</h2>
          <button class="pillola verde cerca-tasto${filtro.cerca ? ' accesa' : ''}" data-a="f-cerca" aria-expanded="${filtro.cerca}">🔍 Cerca</button></div>
        ${filtro.cerca ? `<input id="f-testo" class="f-testo" type="search" data-campo="f-testo" value="${esc(filtro.q)}" placeholder="Negozio, nota o categoria" autocomplete="off">` : ''}
        <div class="carta filtro-cat">
          <div class="icone-cat"><button class="icona-cat${!scelte.length ? ' accesa' : ''}" style="--col:var(--accento)" data-a="f-cat" data-v="" aria-pressed="${!scelte.length}"><span>✦</span><small>Tutte</small></button>
            ${categorie().map(c => { const on = scelte.includes(c.nome);
              return `<button class="icona-cat${on ? ' accesa' : ''}${cats.includes(c.nome) ? '' : ' vuota'}" style="--col:${colore(c.nome)}" data-a="f-cat" data-v="${esc(c.nome)}" aria-pressed="${on}" aria-label="${esc(c.nome)}"><span>${esc(c.emoji)}</span><small>${esc(c.nome)}</small></button>`; }).join('')}</div>
        </div>
        ${partner() && chi.length > 1 ? `<label class="filtro${filtro.chi ? ' attivo' : ''}"><span>Chi ha pagato</span><select id="f-chi" aria-label="Filtra per chi ha pagato">
            <option value="">Tutti</option>${chi.map(c => `<option value="${esc(c)}"${filtro.chi === c ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></label>` : ''}
        ${filtroData(m)}
        <div class="carta" id="lista-mov">${listaFiltrata(tutti)}</div>`;
    }
    if (S.config.foglio && S.config.foglio.url) h += '<button class="tasto secondario" data-a="apri-foglio">📄 Apri il foglio Google</button>';
    return h;
  }

  // ---------- spesa a mano
  /** negozi usati di recente (per segnare al volo) */
  function recenti() {
    const visti = new Set(), out = [];
    for (const m of S.movimenti) {
      if (m.tipo === 'pareggio' || !m.negozio) continue;
      const k = m.negozio.toLowerCase();
      if (visti.has(k)) continue;
      visti.add(k); out.push(m);
      if (out.length >= 8) break;
    }
    return out;
  }

  function giornoBello(t) { const [y, mm, dd] = t.split('-').map(Number); return `${dd} ${MESI[mm - 1].slice(0, 3)}${y !== new Date().getFullYear() ? ' ' + y : ''}`; }
  /** Calendario per scegliere il giorno di una spesa (non nel futuro). */
  function calendarioGiorno() {
    const oggiT = giornoTesto(new Date());
    const cm = manuale.calMese || (manuale.giorno && manuale.giorno !== 'ieri' ? manuale.giorno : oggiT).slice(0, 7);
    const [y, mm] = cm.split('-').map(Number);
    const giorni = new Date(y, mm, 0).getDate(), vuoti = (new Date(y, mm - 1, 1).getDay() + 6) % 7;
    let celle = '';
    for (let i = 0; i < vuoti; i++) celle += '<span></span>';
    for (let d = 1; d <= giorni; d++) {
      const t = `${cm}-${String(d).padStart(2, '0')}`;
      celle += `<button class="giorno${t === manuale.giorno ? ' inizio fine' : ''}${t === oggiT ? ' oggi' : ''}" data-a="m-giorno" data-v="${t}"${t > oggiT ? ' disabled' : ''}>${d}</button>`;
    }
    return `<div class="carta cal cal-piccolo">
      <div class="cal-testa"><button class="piccolo-tasto" data-a="m-cal" data-v="-1" aria-label="Mese prima">‹</button><b>${MESI[mm - 1]} ${y}</b><button class="piccolo-tasto" data-a="m-cal" data-v="1" aria-label="Mese dopo" ${cm >= oggiT.slice(0, 7) ? 'disabled' : ''}>›</button></div>
      <div class="cal-sett">${['L', 'M', 'M', 'G', 'V', 'S', 'D'].map(x => `<span>${x}</span>`).join('')}</div>
      <div class="cal-giorni">${celle}</div></div>`;
  }

  function vistaAggiungi() {
    const rec = recenti();
    return `<div class="testata"><button class="piccolo-tasto" data-a="vai" data-v="oggi">← Indietro</button></div>
      ${anya('Quanto hai speso? Poi tocca la categoria e la segno.')}
      <div class="importo-grande"><span>€</span><input id="m-importo" type="text" inputmode="decimal" autocomplete="off" data-campo="m-importo" value="${esc(manuale.importo)}" placeholder="0,00"></div>
      ${rec.length ? `<label>Dove? <span class="tenue">I negozi di recente</span></label>
        <div class="scelte">${rec.map(m => `<button class="scelta ${manuale.testo === m.negozio ? 'attiva' : ''}" data-a="m-recente" data-v="${esc(m.negozio)}">${m.emoji || ''} ${esc(m.negozio)}</button>`).join('')}</div>` : ''}
      <input id="m-testo" type="text" data-campo="m-testo" value="${esc(manuale.testo)}" placeholder="${rec.length ? 'oppure scrivi: pizzeria, farmacia…' : 'Dove o cosa? (facoltativo)'}" style="margin-top:8px">
      <label>Quando?</label>
      <div class="scelte">${[['', 'Adesso'], ['ieri', 'Ieri']].map(([k, t]) => `<button class="scelta ${manuale.giorno === k ? 'attiva' : ''}" data-a="m-quando" data-v="${k}">${t}</button>`).join('')}
        <button class="scelta ${manuale.giorno && manuale.giorno !== 'ieri' ? 'attiva' : ''}" data-a="m-quando" data-v="altro">${manuale.giorno && manuale.giorno !== 'ieri' ? '📅 ' + giornoBello(manuale.giorno) : '📅 Altro giorno'}</button></div>
      ${manuale.apriCal ? calendarioGiorno() : ''}
      ${partner() ? `<label>Chi ha pagato</label><div class="scelte">${gruppo().map(nm => `<button class="scelta ${manuale.chi === nm ? 'attiva' : ''}" data-a="m-chi" data-v="${esc(nm)}">${esc(nm)}</button>`).join('')}</div>` : ''}
      <label>Categoria <span class="tenue">Toccala per salvare</span></label>
      <div class="scelte">${categorie().map(x => `<button class="scelta ${manuale.cat === x.id ? 'preferita' : ''}" data-a="m-cat" data-v="${esc(x.id)}">${manuale.cat === x.id ? '⭐ ' : ''}${esc(x.emoji)} ${esc(x.nome)}</button>`).join('')}</div>`;
  }

  // ---------- impostazioni
  function vistaImpostazioni() {
    const c = S.config;
    const ascolto = PROVA || N.ascoltoAttivo();
    if (!impostaPronte) { impostaAltri = altri(); impostaPronte = true; }
    return `<div class="testata"><span class="marchio">Impostazioni</span>${statoSinc()}</div>${bannerProva()}${anya('')}

      <h2>Persone</h2>
      <div class="carta">
        <label for="s-nome" style="margin-top:0">Il tuo nome</label><input id="s-nome" type="text" value="${esc(c.nome)}">
        ${impostaAltri.length ? `<label for="s-altro-0">Le altre persone</label>` : ''}
        ${impostaAltri.map((x, i) => `<div class="riga campo-persona"><input id="s-altro-${i}" class="cresce" type="text" data-campo="s-altro-${i}" value="${esc(x)}" placeholder="Nome">
          <button class="pillola rossa" data-a="s-via-persona" data-v="${i}" aria-label="Togli questa persona">✕</button></div>`).join('')}
        <button class="tasto leggero aggiungi-persona" data-a="s-altra-persona">＋ Aggiungi una persona</button>
        <button class="tasto secondario" data-a="salva-nomi">Salva</button>
        ${c.partner && !c.unito ? `<label for="s-email">Invita ${esc(elenco(altri()))} ${altri().length > 1 ? 'sui loro telefoni' : 'sul suo telefono'}</label>
          <input id="s-email" type="email" placeholder="la sua email Google (Gmail)">
          <button class="tasto" data-a="invita" ${occupato ? 'disabled' : ''}>${occupato ? 'Invio…' : 'Condividi il foglio e invita'}</button>
          <p class="tenue piccolo">Gli arriva un'email da Google. Poi installa Anya e tocca "Ho già un foglio".</p>` : ''}
        ${PROVA && c.partner ? `<button class="tasto leggero" data-a="simula-partner">Prova: una spesa dal telefono di ${esc(c.partner)}</button>` : ''}
      </div>

      <h2>Categorie</h2>
      <div class="carta">
        ${c.categorie.map(x => `<div class="movimento"><button class="emoji icona-cambia${iconaAperta === x.id ? ' aperta' : ''}" data-a="icona-apri" data-v="${esc(x.id)}" aria-label="Cambia l'icona di ${esc(x.nome)}">${esc(x.emoji)}</button><div class="cresce">${rinomina === x.id
              ? `<div class="riga rinomina"><input id="s-rinomina" class="cresce" type="text" maxlength="40" value="${esc(x.nome)}" aria-label="Nuovo nome per ${esc(x.nome)}"></div>
                 <span class="pillole"><button class="pillola verde piena" data-a="cat-rinomina" data-v="${esc(x.id)}">Salva</button><button class="pillola neutra" data-a="cat-rinomina-apri" data-v="">Annulla</button></span>`
              : `<button class="nome-cat" data-a="cat-rinomina-apri" data-v="${esc(x.id)}" aria-label="Rinomina ${esc(x.nome)}">${esc(x.nome)} <span class="matita" aria-hidden="true">✎</span></button>`}
            ${c.partner ? `<div><button class="piccolo-tasto" style="padding:2px 0" data-a="cat-comune" data-v="${esc(x.id)}">${x.comune !== false ? '👥 da dividere' : '👤 solo di chi paga'}</button></div>` : ''}</div>
          ${rinomina === x.id ? '' : pilloleCancella('cat:' + x.id, `data-a="cat-togli" data-v="${esc(x.id)}"`)}</div>${iconaAperta === x.id ? sceltaIcona(x.emoji) : ''}`).join('')}
        <div class="riga" style="margin-top:10px"><button class="emoji icona-cambia nuova${iconaAperta === 'nuova' ? ' aperta' : ''}" data-a="icona-apri" data-v="nuova" aria-label="Scegli l'icona">${iconaNuova || '＋'}</button>
          <input id="s-nuova-cat" class="cresce" type="text" placeholder="Nuova categoria, es. Palestra">
          <button class="tasto secondario" style="width:auto;margin:0" data-a="cat-aggiungi">Aggiungi</button></div>
        ${iconaAperta === 'nuova' ? sceltaIcona(iconaNuova) : ''}
        <p class="tenue piccolo">Tocca l'icona per cambiarla, il nome per rinominarla: le spese già segnate la seguono. Vale su tutti i telefoni collegati.</p>
      </div>

      <h2>Impara da sola</h2>
      <div class="carta">
        <p class="tenue">Se per lo stesso negozio scegli la stessa categoria più volte di fila, poi la segno da sola (e ti lascio il tasto "Sbagliato").</p>
        <div class="scelte">${[[0, 'Mai'], [2, 'Dopo 2 volte'], [3, 'Dopo 3 volte'], [5, 'Dopo 5 volte']].map(([v, t]) =>
          `<button class="scelta ${S.soglia === v ? 'attiva' : ''}" data-a="soglia" data-v="${v}">${t}</button>`).join('')}</div>
      </div>

      ${cartaTema()}

      ${WEB ? cartaApplePay() : `<h2>Pagamenti</h2>
      <div class="carta">
        <div class="riga riga-interruttore"><div class="cresce"><b>Leggi le notifiche dei pagamenti</b>
          <div class="tenue piccolo">${!pagamentiAccesi() ? 'Spento: le spese le segni tu con ＋.' : ascolto ? 'Acceso: quando paghi col telefono ti chiedo dove metterlo.' : 'Acceso, ma Android non mi dà ancora il permesso.'}</div></div>
          ${interruttore(pagamentiAccesi() && ascolto, 'Leggi le notifiche dei pagamenti')}</div>
        ${pagamentiAccesi() && !ascolto ? '<button class="tasto secondario" data-a="permesso-ascolto">Dai il permesso</button>' : ''}
        ${pagamentiAccesi() && ascolto && N && N.ascoltoCollegato ? (() => { const t = N.ascoltoCollegato();
          return `<p class="tenue piccolo">${t ? 'Android mi ha collegato alle notifiche: ' + quandoBreve(t) + '.' : 'Android non mi ha ancora collegato alle notifiche da quando hai aggiornato l\'app: riaprila, o spegni e riaccendi l\'interruttore.'}</p>`; })() : ''}
        ${pagamentiAccesi() ? `<p class="sottotitolo-carta"><b>Quali app leggo</b></p>${listaApp()}` : ''}
      </div>`}

      <h2>Foglio Google</h2>
      <div class="carta">
        <p class="tenue piccolo">È la copia di sicurezza${c.partner ? ' e il punto d\'incontro con il telefono di ' + esc(elenco(altri())) : ''}. Non serve aprirlo, ma è tuo.</p>
        ${c.foglio && c.foglio.url ? '<button class="tasto secondario" data-a="apri-foglio">📄 Apri il foglio</button>' : ''}
        <button class="tasto secondario" data-a="sinc">↻ Aggiorna adesso</button>
        <button class="tasto leggero" data-a="rifai-riepilogo">Rifai la scheda Riepilogo del foglio</button>
      </div>

      <h2>Ricomincia</h2>
      <div class="carta">
        <p class="tenue piccolo">Cancella Anya da questo telefono. Il foglio nel Drive resta com'è.</p>
        <div style="text-align:center;margin-top:8px">${pilloleCancella('ricomincia', 'data-a="ricomincia"', 'Ricomincia da capo')}</div>
      </div>
      <p class="tenue piccolo" style="text-align:center">Versione ${VERSIONE}${WEB ? " (iPhone)" : ""}</p>`;
  }

  // ------------------------------------------------------------------ categorie scritte dall'utente
  function sceltaIcona(attuale) {
    return `<div class="griglia-icone" role="group" aria-label="Scegli un'icona">${ICONE.map(e =>
      `<button class="${e === attuale ? 'scelta-icona' : ''}" data-a="icona-scegli" data-v="${e}">${e}</button>`).join('')}</div>`;
  }

  function categoriaDaTesto(t) {
    t = (t || '').trim();
    if (!t) return null;
    const m = t.match(/^(\p{Extended_Pictographic}[️‍\p{Extended_Pictographic}]*)\s*(.*)$/u);
    const emoji = m ? m[1] : '🏷️';
    const nome = (m ? m[2] : t).trim().slice(0, 30);
    if (!nome) return null;
    return { id: 'c' + uid(), emoji, nome: nome.charAt(0).toUpperCase() + nome.slice(1), comune: true };
  }

  // ------------------------------------------------------------------ crea / unisciti (con l'accesso Google del web)
  /** Web: prima di parlare con Google serve l'accesso, che passa per una pagina di Google e torna qui. */
  function serveAccesso(dopo) {
    if (!WEB || N.haToken()) return false;
    try { sessionStorage.setItem('anyaBozza', JSON.stringify({ bozza, modo })); } catch (e) { /* niente */ }
    N.accedi(dopo);
    return true;
  }

  async function azioneCreaFoglio() {
    if (serveAccesso('crea-foglio')) return;
    occupato = true; disegna();
    S.config = { nome: bozza.nome.trim(), partner: bozza.partner.trim(), categorie: bozza.categorie.slice(), pronto: false };
    try {
      await creaFoglio();
      passo = 4;
    } catch (err) {
      if (!S.config.foglio) S.config = null;      // il foglio non c'e': si riprova
      else passo = 4;                              // c'e' ma la formattazione non e' andata: si va avanti
      errore(err);
    }
    occupato = false; salva();
  }

  async function azioneScegliFoglio() {
    if (serveAccesso('scegli-foglio')) return;
    occupato = true; disegna();
    try { await unisciti(); } catch (err) { S.config = null; errore(err); }
    occupato = false;
  }

  /** Salva subito nome e persone dalle impostazioni (anche senza toccare "Salva"). */
  function salvaPersone() {
    const campo = document.getElementById('s-nome');
    const nome = (campo ? campo.value.trim() : '') || S.config.nome;
    const nuovi = impostaAltri.map(x => x.trim()).filter(x => x && x !== nome).filter((x, i, l) => l.indexOf(x) === i).join(', ');
    if (nome === S.config.nome && nuovi === (S.config.partner || '')) return false;
    S.config.nome = nome; S.config.partner = nuovi;
    configCambiata();
    return true;
  }

  // se si chiude o si nasconde l'app mentre sei nelle impostazioni, salvo lo stesso le persone
  document.addEventListener('visibilitychange', () => { if (document.hidden && vista === 'impostazioni' && S.config && S.config.pronto) salvaPersone(); });

  /** Spesa corretta: se non e' ancora partita aggiorno quella in coda, altrimenti la riscrivo nel foglio. */
  function modificaSpesa(m) {
    const inAttesa = S.coda.find(o => o.op === 'aggiungi' && o.id === m.id);
    if (inAttesa) { inAttesa.riga = riga(m); salva(); sincronizza(); return; }
    S.coda = S.coda.filter(o => !(o.op === 'modifica' && o.id === m.id));
    inCoda({ op: 'modifica', id: m.id, riga: riga(m) });
  }

  /** Cambia il nome a una categoria: le spese gia' segnate (qui e nel foglio) passano al nome nuovo. */
  function rinominaCategoria(c, nuovo) {
    const vecchio = c.nome;
    c.prima = (Array.isArray(c.prima) ? c.prima : []).filter(n => n !== nuovo && n !== vecchio).concat([vecchio]).slice(-10);
    c.nome = nuovo;
    for (const m of S.movimenti) if (m.categoria === vecchio && m.tipo !== 'pareggio') m.categoria = nuovo;
    // spese in coda non ancora inviate: partono gia' col nome nuovo
    for (const o of S.coda) if (o.op === 'aggiungi' && o.riga && o.riga[5] === vecchio) o.riga[5] = nuovo;
    if (filtro && Array.isArray(filtro.cats)) filtro.cats = filtro.cats.map(n => (n === vecchio ? nuovo : n));
    if (S.bilancio && Array.isArray(S.bilancio.cat)) S.bilancio.cat = S.bilancio.cat.map(n => (n === vecchio ? nuovo : n));
    inCoda({ op: 'rinomina', da: vecchio, a: nuovo });
    configCambiata();
    avviso(`Fatto: «${vecchio}» ora si chiama «${nuovo}». Le spese già segnate l'hanno seguita.`);
  }

  function configCambiata() {
    S.coda = S.coda.filter(o => o.op !== 'config');
    inCoda({ op: 'config' });
  }

  // ------------------------------------------------------------------ tocchi
  $app.addEventListener('input', e => {
    const campo = e.target.dataset.campo;
    if (!campo) return;
    if (campo === 'nome' || campo === 'partner') bozza[campo] = e.target.value;
    if (/^altro-\d+$/.test(campo)) { bozza.altriCampi[Number(campo.slice(6))] = e.target.value; bozza.partner = bozza.altriCampi.map(x => x.trim()).filter(Boolean).join(', '); }
    if (/^s-altro-\d+$/.test(campo)) impostaAltri[Number(campo.slice(8))] = e.target.value;
    if (campo === 'm-importo') {
      // solo cifre e una virgola, al massimo due decimali
      let t = e.target.value.replace(/\./g, ',').replace(/[^\d,]/g, '');
      const i = t.indexOf(',');
      if (i >= 0) t = t.slice(0, i + 1) + t.slice(i + 1).replace(/,/g, '').slice(0, 2);
      if (t.length > 9 && i < 0) t = t.slice(0, 9);
      if (t !== e.target.value) e.target.value = t;
      manuale.importo = t;
    }
    if (campo === 'm-testo') manuale.testo = e.target.value;
    if (campo === 'f-testo') {
      filtro.q = e.target.value;
      const l = document.getElementById('lista-mov');
      const m = meseVisto || meseDi(new Date());
      if (l) l.innerHTML = listaFiltrata(S.movimenti.filter(x => x.mese === m));
    }
  });

  // scorrere col dito nel mese: verso sinistra il mese dopo, verso destra quello prima
  let tocco = null;
  $app.addEventListener('touchstart', e => {
    if (vista !== 'riepilogo' || e.touches.length !== 1 || e.target.closest('input, select, .cal, .filtri')) { tocco = null; return; }
    tocco = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
  }, { passive: true });
  $app.addEventListener('touchend', e => {
    if (!tocco || vista !== 'riepilogo') return;
    const dx = e.changedTouches[0].clientX - tocco.x, dy = e.changedTouches[0].clientY - tocco.y, dt = Date.now() - tocco.t;
    tocco = null;
    if (Math.abs(dx) < 60 || Math.abs(dy) > Math.abs(dx) * 0.6 || dt > 700) return;
    const ora = meseDi(new Date()), m = meseVisto || ora, nuovo = spostaMese(m, dx < 0 ? 1 : -1);
    if (nuovo > ora) return;
    meseVisto = nuovo; disegna();
    const c = $app.querySelector('.mesi');
    $app.classList.remove('scorri-sx', 'scorri-dx'); void $app.offsetWidth;
    $app.classList.add(dx < 0 ? 'scorri-sx' : 'scorri-dx');
    if (c) c.setAttribute('aria-live', 'polite');
  }, { passive: true });

  $app.addEventListener('change', e => {
    if (e.target.id === 'f-chi') { filtro.chi = e.target.value; disegna(); return; }
    if (e.target.id === 'b-da' || e.target.id === 'b-a') {
      S.bilancio[e.target.id === 'b-da' ? 'da' : 'a'] = e.target.value; salva(); disegna(); return;
    }
    if (e.target.id !== 'tema-colore') return;
    S.temaColore = e.target.value; salva(); disegna();
  });
  $app.addEventListener('click', async e => {
    const b = e.target.closest('[data-a]');
    if (!b || b.disabled) return;
    const a = b.dataset.a, id = b.dataset.id, v = b.dataset.v;
    const p = id ? S.attesa.find(x => x.id === id) : null;
    const prima = conferma;
    conferma = null;

    switch (a) {
      // --- configurazione
      case 'inizia': modo = v; passo = 1; break;
      case 'altra-persona': bozza.altriCampi.push(''); disegna(); { const i = document.getElementById('altro-' + (bozza.altriCampi.length - 1)); if (i) i.focus(); } return;
      case 'via-persona': bozza.altriCampi.splice(Number(v), 1); bozza.partner = bozza.altriCampi.map(x => x.trim()).filter(Boolean).join(', '); break;
      case 's-altra-persona': impostaAltri.push(''); disegna(); { const i = document.getElementById('s-altro-' + (impostaAltri.length - 1)); if (i) i.focus(); } return;
      case 's-via-persona': impostaAltri.splice(Number(v), 1); if (salvaPersone()) avviso('Tolta. Ho aggiornato le persone.'); break;
      case 'insieme': bozza.insieme = v === 'si' ? true : v === 'no' ? false : undefined; if (v === '') { bozza.partner = ''; bozza.altriCampi = ['']; } break;
      case 'avanti':
        if (passo === 1 && !bozza.nome.trim()) { avviso('Dimmi almeno il tuo nome 🙂'); return; }
        if (passo === 1 && bozza.insieme && !String(bozza.partner || '').trim()) { avviso('Come si chiama l\'altra persona?'); return; }
        if (passo === 1 && bozza.insieme && bozza.partner.split(',').map(x => x.trim().toLowerCase()).includes(bozza.nome.trim().toLowerCase())) { avviso('Il tuo nome c\'è già: scrivi gli altri.'); return; }
        if (passo === 1 && !bozza.insieme) bozza.partner = '';
        passo++; break;
      case 'indietro':
        if (modo === 'unisciti') { passo = 0; S.config = null; salva(); break; }
        passo = Math.max(0, passo - 1); break;
      case 'cat-bozza': {
        const i = bozza.categorie.findIndex(c => c.id === id);
        if (i >= 0) bozza.categorie.splice(i, 1);
        else bozza.categorie.push(CATEGORIE_BASE.find(c => c.id === id) || { id, emoji: '🏷️', nome: id, comune: true });
        break;
      }
      case 'cat-nuova-bozza': {
        const c = categoriaDaTesto(document.getElementById('nuova-cat').value);
        if (c) bozza.categorie.push(c);
        break;
      }
      case 'crea-foglio': await azioneCreaFoglio(); break;
      case 'scegli-foglio': await azioneScegliFoglio(); break;
      case 'accedi': if (WEB) N.accedi('sinc'); return;
      case 'bolla-azione': {
        const m = messaggio;
        clearTimeout(timerAvviso); messaggio = null; aggiornaBolla();
        if (m && m.fn) m.fn();
        return;
      }
      case 'copia-link':
        try { await navigator.clipboard.writeText(N.linkComando()); avviso('Link copiato.'); } catch (err) { avviso('Tieni premuto sul link per copiarlo.'); }
        return;
      case 'sono':
      case 'sono-nuovo': {
        const nome = (a === 'sono' ? v : bozza.nome).trim();
        if (!nome) { avviso('Scrivi il tuo nome.'); return; }
        const pers = S.config.persone || [];
        S.config.nome = nome;
        S.config.partner = pers.filter(x => x && x !== nome).join(', ');
        if (!pers.includes(nome)) { S.config.persone = pers.concat(nome); S.coda.push({ op: 'config' }); }
        passo = 4; salva(); break;
      }
      case 'comando-fatto':
        if (N && N.segnaComandoFatto) N.segnaComandoFatto(v === 'si');
        if (v === 'si') avviso('Perfetto! Al prossimo pagamento con Apple Pay te lo chiedo io.');
        break;
      case 'errore-copia':
        try { navigator.clipboard.writeText('Anya ' + VERSIONE + '\n' + erroreRecente); avviso('Copiato: ora incollalo in un messaggio.'); }
        catch (e) { avviso('Tieni premuto sul dettaglio per copiarlo.'); }
        return;
      case 'errore-ok': erroreRecente = ''; break;
      case 'rovinati-ok': datiRovinati = false; break;
      case 'pag-interruttore': {
        if (!N || !N.accendiPagamenti) return;
        const ora = WEB ? pagamentiAccesi() : pagamentiAccesi() && (PROVA || N.ascoltoAttivo());
        if (ora) { N.accendiPagamenti(false); avviso('Pagamenti automatici spenti.'); break; }
        N.accendiPagamenti(true);
        if (!WEB && !PROVA && !N.ascoltoAttivo()) { N.apriPermessoNotifiche(); return; }
        avviso('Pagamenti automatici accesi.'); break;
      }
      case 'permesso-ascolto': if (N) N.apriPermessoNotifiche(); return;
      case 'permesso-avvisi': if (N) N.chiediAvvisi(); return;
      case 'fine':
        S.config.pronto = true; vista = 'oggi'; salva(); aggiornaCoda(); sincronizza(true); break;

      // --- pagamenti
      case 'categoria':
        if (!p) return;
        if (partner()) { p.scelta = v; break; }
        segna(p, v, '', false); return;
      case 'chi': if (p) segna(p, p.scelta, v, false); return;
      case 'scelta-indietro': if (p) delete p.scelta; break;
      case 'modifica-apri': modifica = id || null; nuovaCatPer = null; break;
      case 'correggi-salva': {
        const imp = leggiImporto((document.getElementById('e-imp') || {}).value);
        if (!(imp > 0)) { avviso('Scrivi un importo valido, es. 12,50.'); return; }
        if (p) { p.importo = imp; p.negozio = testoSicuro((document.getElementById('e-neg') || {}).value || '', 60); p.corretta = true; salva(); }
        modifica = null; break;
      }
      case 'modifica-salva': {
        const m = S.movimenti.find(x => x.id === id);
        if (!m) { modifica = null; break; }
        const imp = leggiImporto((document.getElementById('e-imp') || {}).value);
        if (!(imp > 0)) { avviso('Scrivi un importo valido, es. 12,50.'); return; }
        const c = cat((document.getElementById('e-cat') || {}).value) || catPerNome(m.categoria);
        m.importo = imp;
        m.negozio = testoSicuro((document.getElementById('e-neg') || {}).value || '', 60);
        if (c) { m.categoria = c.nome; m.catId = c.id; m.emoji = c.emoji; m.diviso = !!partner() && c.comune !== false; }
        const chi = document.getElementById('e-chi');
        if (chi && chi.value) m.chi = chi.value;
        m.auto = false;
        modificaSpesa(m);
        modifica = null; appenaSegnata = m.id;
        avviso('Fatto, ho corretto la spesa.');
        break;
      }
      case 'nuova-cat-apri':
        nuovaCatPer = id || null;
        if (nuovaCatPer) setTimeout(() => { const i = document.getElementById('p-nuova-cat'); if (i) i.focus(); }, 50);
        break;
      case 'nuova-cat-salva': {
        if (!p) { nuovaCatPer = null; break; }
        const campo = document.getElementById('p-nuova-cat');
        const nuova = categoriaDaTesto(campo ? testoSicuro(campo.value, 40) : '');
        if (!nuova) { avviso('Scrivi il nome della categoria.'); return; }
        // se esiste gia' con lo stesso nome uso quella
        let c = S.config.categorie.find(x => x.nome.toLowerCase() === nuova.nome.toLowerCase());
        if (!c) { c = nuova; S.config.categorie.push(c); configCambiata(); }
        nuovaCatPer = null;
        if (partner()) { p.scelta = c.id; break; }
        segna(p, c.id, '', false); return;
      }
      case 'segui': if (p) segui(p, v === 'si'); return;
      case 'ignora':
        if (prima !== 'ignora:' + id) { conferma = 'ignora:' + id; break; }
        S.attesa = S.attesa.filter(x => x.id !== id); salva();
        avviso('Ok, la lascio stare.'); break;
      case 'togli': {
        const m = S.movimenti.find(x => x.id === id);
        if (!m) return;
        if (prima !== 'togli:' + id) { conferma = 'togli:' + id; break; }
        togli(m); return;
      }
      case 'sbagliato': { const m = S.movimenti.find(x => x.id === id); if (m) togli(m, true); return; }
      case 'simula': simula(); return;
      case 'simula-partner': simulaPartner(); return;
      case 'sinc': S.erroreSinc = ''; await sincronizza(true); return;
      case 'pareggia': {
        if (prima !== 'pareggia:' + v) { conferma = 'pareggia:' + v; break; }
        const t = passaggi()[Number(v)];
        if (t) pareggia(t.da, t.a, t.importo);
        break;
      }

      // --- navigazione
      case 'vai':
        if (vista === 'impostazioni' && v !== 'impostazioni') salvaPersone();
        vista = v || 'oggi';
        if (vista === 'aggiungi') manuale = { importo: '', testo: '', cat: null, chi: io(), giorno: '', calMese: '' };
        if (vista === 'aggiungi') { disegna(); const i = document.getElementById('m-importo'); if (i) i.focus(); return; }
        if (vista === 'riepilogo') meseVisto = meseDi(new Date());
        if (vista === 'impostazioni') { impostaAltri = altri(); impostaPronte = true; }
        window.scrollTo(0, 0);
        if (vista !== 'aggiungi') sincronizza();
        break;
      case 'f-cerca': filtro.cerca = !filtro.cerca; if (!filtro.cerca) filtro.q = '';
        disegna(); if (filtro.cerca) { const i = document.getElementById('f-testo'); if (i) i.focus(); } return;
      case 'f-azzera': filtro = { q: '', cats: [], chi: '', cerca: false, da: '', a: '', cal: false }; break;
      case 'f-cat': if (!v) filtro.cats = []; else filtro.cats = filtro.cats.includes(v) ? filtro.cats.filter(x => x !== v) : filtro.cats.concat(v); break;
      case 'f-cal': filtro.cal = !filtro.cal; break;
      case 'f-tutto': filtro.da = ''; filtro.a = ''; filtro.cal = false; break;
      case 'f-giorno':
        if (!filtro.da || filtro.a) { filtro.da = v; filtro.a = ''; }
        else if (v === filtro.da) { filtro.cal = false; }                 // stesso giorno due volte: solo quel giorno
        else { if (v < filtro.da) { filtro.a = filtro.da; filtro.da = v; } else filtro.a = v; filtro.cal = false; }
        break;
      case 'mese': meseVisto = spostaMese(meseVisto || meseDi(new Date()), Number(v)); break;

      // --- spesa a mano
      case 'm-recente': {
        manuale.testo = v;
        const p = preferita({ negozio: v });            // la categoria di solito usata li'
        if (p) manuale.cat = p;
        const a = S.abitudini[chiaveNegozio(v)];
        if (a && a.chi && partner()) manuale.chi = a.chi;
        break;
      }
      case 'm-chi': manuale.chi = v; break;
      case 'm-quando':
        if (v === 'altro') { manuale.apriCal = !manuale.apriCal; break; }
        manuale.giorno = v; manuale.apriCal = false; break;
      case 'm-cal': { const cm = manuale.calMese || (manuale.giorno && manuale.giorno !== 'ieri' ? manuale.giorno : giornoTesto(new Date())).slice(0, 7); manuale.calMese = spostaMese(cm, Number(v)); break; }
      case 'm-giorno': manuale.giorno = v === giornoTesto(new Date()) ? '' : v; manuale.apriCal = false; break;
      case 'm-cat':
      case 'm-segna': {
        if (a === 'm-cat') manuale.cat = v;
        const imp = parseFloat(String(manuale.importo).replace(/[^\d,.]/g, '').replace(',', '.'));
        if (!(imp > 0)) { avviso('Scrivi quanto hai speso.'); return; }
        if (!manuale.cat) { avviso('Scegli una categoria.'); return; }
        vista = 'oggi';
        let quando = Date.now();
        if (manuale.giorno === 'ieri') quando -= 86400e3;
        else if (manuale.giorno) { const [y, mm, dd] = manuale.giorno.split('-').map(Number); quando = new Date(y, mm - 1, dd, 12, 0).getTime(); }
        segna({ id: uid(), quando, importo: Math.round(imp * 100) / 100, negozio: manuale.testo.trim(), fonte: 'a mano', fidata: true },
          manuale.cat, partner() ? manuale.chi : '', false);
        return;
      }

      // --- impostazioni
      case 'salva-nomi': salvaPersone(); avviso('Salvato.'); break;
      case 'invita': {
        const email = (document.getElementById('s-email').value || '').trim();
        if (!/^\S+@\S+\.\S+$/.test(email)) { avviso('Scrivi un\'email valida.'); return; }
        if (PROVA) { avviso(`(prova) Invito mandato a ${email}.`); return; }
        occupato = true; disegna();
        try {
          await google('POST', `${DRIVE}/${S.config.foglio.id}/permissions?sendNotificationEmail=true&emailMessage=${enc(`${io()} ti ha invitato a tenere i conti di casa con Anya. Installa Anya e tocca "Ho già un foglio".`)}`,
            { role: 'writer', type: 'user', emailAddress: email });
          avviso(`Fatto: ho condiviso il foglio con ${email}.`);
        } catch (err) { errore(err); }
        occupato = false; break;
      }
      case 'cat-togli':
        if (S.config.categorie.length <= 2) { avviso('Tienine almeno due.'); return; }
        if (prima !== 'cat:' + v) { conferma = 'cat:' + v; break; }
        S.config.categorie = S.config.categorie.filter(c => c.id !== v);
        configCambiata(); break;
      case 'icona-apri': iconaAperta = iconaAperta === v ? null : v; break;
      case 'cat-rinomina-apri':
        rinomina = v || null; iconaAperta = null;
        if (rinomina) setTimeout(() => { const i = document.getElementById('s-rinomina'); if (i) { i.focus(); i.select(); } }, 50);
        break;
      case 'cat-rinomina': {
        const c = S.config.categorie.find(x => x.id === v);
        const campo = document.getElementById('s-rinomina');
        const nuovo = campo ? testoSicuro(campo.value, 40).replace(/\s+/g, ' ') : '';
        if (!c) { rinomina = null; break; }
        if (!nuovo) { avviso('Scrivi il nuovo nome.'); return; }
        if (nuovo === c.nome) { rinomina = null; break; }
        if (nuovo === PAREGGIO || S.config.categorie.some(x => x.id !== c.id && x.nome.toLowerCase() === nuovo.toLowerCase())) { avviso('C\'è già una categoria con questo nome.'); return; }
        rinominaCategoria(c, nuovo);
        rinomina = null;
        break;
      }
      case 'icona-scegli': {
        if (iconaAperta === 'nuova') { iconaNuova = v; iconaAperta = null; break; }
        const c = S.config.categorie.find(x => x.id === iconaAperta);
        iconaAperta = null;
        if (c) { c.emoji = v; configCambiata(); }
        break;
      }
      case 'cat-aggiungi': {
        const c = categoriaDaTesto(document.getElementById('s-nuova-cat').value);
        if (!c) { avviso('Scrivi il nome della categoria.'); return; }
        if (iconaNuova) { c.emoji = iconaNuova; iconaNuova = ''; }
        S.config.categorie.push(c);
        configCambiata(); break;
      }
      case 'cat-comune': {
        const c = cat(v);
        if (c) { c.comune = c.comune === false; configCambiata(); }
        break;
      }
      case 'soglia': S.soglia = Number(v); salva(); break;
      case 'tema': S.tema = v; S.temaColore = ''; salva(); break;
      case 'app-cambia': if (N) N.impostaApp(id, v); break;
      case 'apri-link': if (N && /^https:\/\/(www\.)?icloud\.com\//.test(v)) N.apriLink(v); return;
      case 'apri-foglio': if (N && S.config.foglio.url) N.apriLink(S.config.foglio.url); return;
      case 'rifai-riepilogo':
        try { await scriviRiepilogo(); avviso('Riepilogo del foglio rifatto.'); } catch (err) { errore(err); }
        return;
      case 'annulla-conferma': break;
      case 'b-periodo': {
        S.bilancio = S.bilancio || { periodo: '3m', da: '', a: '', cat: [] };
        if (v === 'libero' && !S.bilancio.da) { const p = periodoPronto(S.bilancio.periodo) || periodoPronto('3m'); S.bilancio.da = p[0]; S.bilancio.a = p[1]; }
        if (v === 'libero') S.bilancio.calMese = (S.bilancio.a || S.bilancio.da || giornoTesto(new Date())).slice(0, 7);
        S.bilancio.periodo = v; salva(); break;
      }
      case 'b-apri-cal': S.bilancio.calAperto = !S.bilancio.calAperto; if (S.bilancio.calAperto) S.bilancio.calMese = ''; salva(); break;
      case 'b-cal': {
        const B = S.bilancio, cm = B.calMese || (B.a || B.da || giornoTesto(new Date())).slice(0, 7);
        B.calMese = spostaMese(cm, Number(v)); salva(); break;
      }
      case 'b-giorno': {
        const B = S.bilancio;
        if (!B.da || B.a) { B.da = v; B.a = ''; }
        else if (v < B.da) { B.a = B.da; B.da = v; }
        else B.a = v;
        if (B.da && B.a) B.calAperto = false;     // scelti tutti e due: chiudo il calendario
        salva(); break;
      }
      case 'b-cat': {
        const B = S.bilancio;
        if (!v) B.cat = [];
        else B.cat = B.cat.includes(v) ? B.cat.filter(x => x !== v) : B.cat.concat(v);
        salva(); break;
      }
      case 'ricomincia':
        if (prima !== 'ricomincia') { conferma = 'ricomincia'; break; }
        S = nuovo(); salva(); vista = 'oggi'; passo = 0; modo = 'nuovo'; break;
      default: return;
    }
    disegna();
  });

  // tasto "indietro" di Android
  window.__anyaIndietro = () => {
    if (S.config && S.config.pronto && vista !== 'oggi') { vista = 'oggi'; disegna(); return true; }
    if ((!S.config || !S.config.pronto) && passo > 0 && passo < 4 && !occupato) {
      if (modo === 'unisciti') { passo = 0; S.config = null; } else passo--;
      disegna(); return true;
    }
    return false;
  };

  // chiamata dal telefono all'apertura e quando arriva un pagamento
  window.__anyaAggiorna = () => {
    aggiornaCoda();
    disegna();
    if (S.config && S.config.pronto) sincronizza();
  };

  try { erroreRecente = (N && N.ultimoErrore && N.ultimoErrore()) || ''; } catch (e) { erroreRecente = ''; }
  disegna();
  if (PROVA) automatici();

  // versione web: riprendi quello che stavi facendo prima dell'accesso Google, poi aggiorna
  if (WEB) {
    const msg = N.avvisoIniziale();
    if (msg) avviso(msg);
    const dopo = N.dopo();
    let salvata = null;
    try { salvata = JSON.parse(sessionStorage.getItem('anyaBozza') || 'null'); sessionStorage.removeItem('anyaBozza'); } catch (e) { salvata = null; }
    if (salvata) { bozza = salvata.bozza; modo = salvata.modo; }
    if (dopo === 'crea-foglio' && (!S.config || !S.config.foglio)) { modo = 'nuovo'; passo = 3; azioneCreaFoglio().then(disegna); }
    else if (dopo === 'scegli-foglio' && (!S.config || !S.config.foglio)) { modo = 'unisciti'; passo = 1; azioneScegliFoglio().then(disegna); }
    else window.__anyaAggiorna();
  }
})();
