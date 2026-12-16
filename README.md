# Anya

Le spese di casa che si segnano da sole, in un foglio Google tuo. E se vivete in due, sapete anche chi ha pagato cosa.

Questa è la **versione web** di Anya, pensata per l'iPhone (funziona anche da PC e da Android nel browser):

- si apre da **https://federicopaganini1999-svg.github.io/anya/** e si aggiunge alla schermata Home;
- i pagamenti Apple Pay arrivano dall'automazione **Transazione** dell'app Comandi;
- i dati stanno nel **foglio Google dell'utente** (permesso `drive.file`: Anya vede solo i file che crea o che l'utente sceglie);
- può condividere lo stesso foglio con un partner che usa l'app Android.

Finché `config.js` non ha l'ID client Google, la pagina parte in **modalità prova**.

`anya.js` e `anya.css` sono gli stessi file dell'app Android (`app/src/main/assets/www`).
