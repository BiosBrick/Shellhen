# Entrare con un dispositivo di sicurezza

Un dispositivo di sicurezza è una piccola chiave da collegare al computer: la parte segreta non ne esce mai, e firma solo quando lo tocchi. Shellhen lo usa tramite l'agent SSH, il programma che conserva le chiavi.

> Beta: provato con dispositivi simulati e un vero server SSH, non ancora con quelli in commercio. Se il tuo non funziona, faccelo sapere.

## Che cosa serve

- OpenSSH su questo computer, 8.4 o successivo (8.9 su Windows), e 8.2 o successivo sul server. Quello compreso in macOS non sa creare queste chiavi: aggiungine uno completo, per esempio con `brew install openssh`.
- Un agent che sappia usare questi dispositivi. Quello compreso in macOS di solito non può: usa quello di un OpenSSH completo.

## Creare la chiave

1. Collega il dispositivo, apri **Chiavi SSH** e premi **Chiave in un dispositivo…**. Se l'OpenSSH di questo computer non può, Shellhen lo dice subito.
2. Scegli un nome, e una passphrase se vuoi proteggere anche il file. Premi **Crea**.
3. Se il dispositivo ha un PIN, scrivilo quando Shellhen lo chiede. È il PIN del dispositivo, non la passphrase.
4. Quando la finestra dice di toccare il dispositivo, toccalo. **Annulla** ferma tutto e non lascia file.

Se il dispositivo rifiuta, riprova e scegli ECDSA in **Tipo**. Una chiave che c'è già non viene mai sovrascritta.

Shellhen usa l'`ssh-keygen` di questo computer. La stessa cosa da un terminale:

```sh
ssh-keygen -t ed25519-sk
```

## Metterla sul server

1. Apri una sessione sul server. Se ce n'è già una quando crei la chiave, Shellhen propone subito di installarla.
2. In **Chiavi SSH**, accanto alla chiave nuova, premi **Installa su un server…** e scegli la sessione.

## Darla all'agent

1. Scrivi il comando qui sotto, con il nome del tuo file.
2. In Shellhen premi **Nuovo** e crea la connessione, o cambiane una con **Modifica…**.
3. In **Accesso** scegli Agent, poi la chiave. Con **Automatico** viene provata insieme alle altre.

```sh
ssh-add ~/.ssh/id_ed25519_sk
```

Quando ti connetti, Shellhen dice quando toccare il dispositivo. Se per entrare serve un PIN lo chiede l'agent, non Shellhen: Shellhen chiede il PIN solo quando crea una chiave.

> Crea una seconda chiave su un altro dispositivo, o tieni un altro modo per entrare: se perdi l'unico, resti fuori.
