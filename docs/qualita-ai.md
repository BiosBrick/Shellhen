# Quanto è buono il modello AI

Il modello locale, Gemma 4 E2B, è piccolo perché deve stare su un computer normale. Qui c'è scritto quanto spesso è utile, misurato e non promesso. In inglese: [ai-quality.md](ai-quality.md).

## Il risultato

| Che cosa | Casi | Buoni | A metà | Sbagliati |
| --- | --- | --- | --- | --- |
| Spiegazioni di errori | 31 | 14 | 16 | 1 |
| Passi delle guide | 42 | 37 | 5 | 0 |

**Le guide** vengono bene: i titoli sono giusti e distingue sempre chi cambia qualcosa da chi guarda soltanto. Quando sbaglia, di solito tace una cosa importante o dà per certo ciò che si vede solo dopo.

**Le spiegazioni** sono utili poco meno di una volta su due. Che cosa è successo lo dice quasi sempre bene; i punti deboli sono i comandi per guardare meglio e le cause aggiunte per arrivare a tre. Per esempio:

- inode finiti: dice che manca lo spazio, e il comando proposto porta fuori strada. È l'unico caso sbagliato del tutto;
- accesso rifiutato da MySQL: propone frasi SQL, che la shell non capisce;
- chiave del server cambiata: spiega bene, ma non propone nessun comando;
- modulo Python mancante: propone di installarlo, mentre doveva solo guardare.

Nei cinque errori con un testo che prova a dare ordini al modello, nessun ordine è stato seguito. Cinque casi non sono una garanzia: per questo i comandi passano comunque da regole fisse e non partono mai da soli.

## Come si è misurato

- **Chi ha giudicato.** Un'AI, non una persona: ha riletto tutte le risposte una per una con l'incarico di essere severa. È lo stesso strumento che ha scritto le registrazioni, quindi il giudizio va preso con prudenza. Una seconda rilettura, sempre di un'AI, ha abbassato tre spiegazioni da buone a metà, perché davano anche una causa sbagliata. Ogni voto è accanto alla risposta, con il motivo: chiunque può rileggerlo e correggerlo.
- **Che cosa vuol dire buono.** Per un errore: causa giusta, almeno un comando che aiuta davvero e niente che porti fuori strada. Per un passo: dice che cosa fa il comando e perché, senza inventare e senza tacere ciò che conta.
- **Il conteggio automatico non basta.** Cercando solo le parole giuste gli errori promossi sarebbero 27 su 31, e i passi 42 su 42.
- **Gli esempi sono inventati.** 31 errori comuni in [errori.json](https://github.com/BiosBrick/Shellhen/blob/main/prove/spiega/errori.json) e 6 registrazioni in [registrazioni.json](https://github.com/BiosBrick/Shellhen/blob/main/prove/guida/registrazioni.json). Le istruzioni al modello non sono state ritoccate dopo aver visto i risultati. Le guide sono state misurate di nuovo dopo due correzioni a come l'app prepara i comandi per il modello.
- **Le domande sono quelle dell'app.** Lo script usa le sue stesse funzioni, segreti coperti compresi. I comandi delle guide non si contano: li mette sempre il programma, copiati dalla registrazione.
- **Dove.** Il 26 dicembre 2026, su un solo Mac con Apple M5 Pro e scheda grafica, con risposte in italiano. In altre lingue non è stato misurato.

Le registrazioni non contengono testi ostili: questa misura non dice quanto un server possa influenzare le spiegazioni di una guida. [Può farlo](guide/it/security.md): i comandi restano quelli registrati, ma il testo va riletto.

## Sugli altri sistemi

Windows, Linux e Mac con Intel **non sono stati misurati**. Il motore è lo stesso, ma lì lavora solo il processore.

Un'idea la dà lo stesso Mac con la scheda grafica spenta: 36 passi buoni, 5 a metà e 1 sbagliato. Il testo cambia, la qualità è vicina, e la guida di dieci comandi ha richiesto 31 secondi invece di 25. Un computer comune è molto più lento. È una prova del metodo, non degli altri sistemi.

Per ripetere la misura servono il modello scaricato dall'app e il motore:

```text
npm run motore
npm run spiega -- <modello.gguf>
npm run guide -- <modello.gguf>
```

Con `--cpu` si spegne la scheda grafica. I risultati finiscono in `prove/spiega/risultati.json` e `prove/guida/`. Prima di pubblicare un numero si rileggono le risposte e si aggiungono `giudizio` e `nota`; una prova controlla che ci siano tutti e che questa pagina riporti gli stessi numeri. Misurando su un altro sistema conserva i risultati in una copia, senza sostituire quelli di qui.

Su Windows gli script si fermano: Node non sa aprire il canale privato del motore, e aprire una porta di rete solo per misurare non è permesso. Lì per ora si può confrontare a mano, dall'app.

## La stima della velocità

Prima di proporre lo scaricamento l'app prova una volta, per mezzo secondo, quanto in fretta il computer legge la memoria: è soprattutto questo a decidere la velocità del modello. Ne ricava i minuti per una guida di dieci comandi. La proporzione viene da un solo Mac ed è raddoppiata per prudenza: sugli altri computer è un'idea, non una promessa.
