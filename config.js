/* Impostazioni Google della versione web di Anya.
 * Finche' clientId e' vuoto la pagina parte in MODALITA' PROVA (niente Google).
 * Questi valori NON sono segreti: Google li lega all'indirizzo della pagina (vedi LEGGIMI, versione web).
 */
window.ANYA_WEB = {
  clientId: '951534147060-g0r70stu3o4jpgee7uhj3k6r9hvn65qt.apps.googleusercontent.com',   // ID client OAuth di tipo "Applicazione web"   (...apps.googleusercontent.com)
  apiKey: 'AIzaSyB08oMLWLcim8wUPYo5YkA0l3tk0hNBcAk',     // Chiave API, limitata al sito github.io       (serve al selettore file)
  appId: '951534147060',      // Numero del progetto Google Cloud              (solo cifre)
  comandoIcloud: 'https://www.icloud.com/shortcuts/599fe0133e0e4ecaabb31553e618505b',  // link iCloud del comando "Anya" (Comandi → Condividi → Copia link iCloud). Vuoto = guida a mano.
};
