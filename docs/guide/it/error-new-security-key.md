# La chiave non si crea nel dispositivo

Shellhen chiede all'`ssh-keygen` di questo computer di creare la chiave, e `ssh-keygen` parla con il dispositivo. Uno dei due ha detto di no.

## Che cosa fare

1. Controlla che il dispositivo sia collegato, poi riprova e toccalo quando lampeggia.
2. Se il dispositivo non conosce questo tipo di chiave, scegli l'altro in **Tipo**.
3. Se il PIN è sbagliato troppe volte il dispositivo si blocca. Scollegalo, ricollegalo e cerca il PIN giusto prima di riprovare.

## Se l'OpenSSH di questo computer non può

Quello compreso in macOS non sa parlare con questi dispositivi. Con [Homebrew](https://brew.sh) ne aggiungi uno completo, e Shellhen lo trova da solo:

```sh
brew install openssh
```

Su Linux serve OpenSSH 8.4 o successivo, con il suo programma `ssh-sk-helper`, che in alcune distribuzioni è un pacchetto a parte. Su Windows serve 8.9 o successivo.

> Quando qualcosa va storto non resta nessun file a metà, e le chiavi che hai già non vengono toccate.

Tutti i passi: [Entrare con un dispositivo di sicurezza](security-key.md).
