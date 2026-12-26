# Aprire il desktop di un PC Windows

Lo schermo del PC si apre in una scheda, con la tastiera, il mouse e le scorciatoie. Funziona con il Desktop remoto di Windows (RDP).

## Preparare il PC

1. Sul PC attiva "Desktop remoto" nelle impostazioni di sistema. Serve un'edizione Pro, Enterprise o Server.
2. Segna il nome o l'indirizzo del PC e l'utente con cui entri.

## Aprirlo

1. Crea una connessione di tipo RDP con l'indirizzo e il nome utente. Per un utente di dominio scrivi `DOMINIO\utente`.
2. La prima volta Shellhen mostra il certificato del PC. Se puoi, confronta l'impronta SHA-1 con quella che si legge sul PC, poi premi **Mi fido, connetti**.
3. Scrivi la password. Con **Ricorda nel portachiavi** non verrà più chiesta.

Se cambi la misura della finestra, lo schermo del PC si adatta quando il server lo permette; altrimenti si rimpicciolisce.

## Copiare e incollare

Gli appunti non sono condivisi da soli. **Invia appunti** mette sul PC il testo che hai copiato qui, e poi lo incolli lì. **Copia dal server** porta qui il testo copiato sul PC.

## Sentire il suono

Il suono del PC è spento finché non lo accendi. **Accendi il suono**, in alto nella scheda, ricollega il desktop e poi il suono esce da questo computer; se la password non è salvata viene richiesta. Per averlo sempre, in **Avanzate** segna **Fai sentire qui il suono del server**. **Togli il suono** lo ferma subito, senza ricollegarsi.

Passa solo il suono, dal PC a qui: il microfono e le cartelle di questo computer non sono mai offerti. Per ora è provato con un server di prova, non ancora con un vero Windows Server.

## Se qualcosa non va

- Un tasto scrive un carattere sbagliato: in **Modifica**, **Avanzate**, **Tastiera** scegli la stessa disposizione impostata sul PC.
- Il PC si raggiunge solo attraverso un altro server: in **Avanzate** scegli quel server in **Passa da (jump host)**.
- Il suono non si sente: il PC può non permetterlo nel Desktop remoto, e su Windows Server può essere fermo il servizio Audio di Windows.
- Il suono non basta, o serve il microfono: in **Avanzate**, alla voce **Dove si apre**, scegli **Programma del sistema**. Si apre il client di Windows, Windows App sul Mac o FreeRDP su Linux.

> Il certificato di Windows si rinnova da solo circa ogni sei mesi, e allora Shellhen si ferma e chiede. Se nessuno sa del cambio, non connetterti.
