# Pubblicare una versione

Per chi mantiene il progetto. La CI compila, prova e attesta i pacchetti, ma non pubblica niente: l'ultimo passo lo fa sempre una persona.

## Prima del tag

1. **Numero.** Lo decide chi mantiene il progetto. Va scritto uguale in `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, `src-tauri/tauri.conf.json` e nell'etichetta in cima a `README.md` e `README.it.md`. Per i file di npm e di Cargo ci sono i comandi, da lanciare dopo aver cambiato gli altri:

   ```sh
   npm version 1.2.3 --no-git-tag-version
   cargo update --workspace --offline --manifest-path src-tauri/Cargo.toml
   ```

   `npm run prove:unita` si ferma se un file è rimasto indietro.
2. **Documenti.** Nei due README rileggi la tabella dei sistemi: livello di prova vero, e niente "dalla prossima versione" per ciò che esce adesso.
3. **Pull request** verso `main`, come ogni altra modifica.
4. **Tutti i sistemi verdi.** Sulle pull request girano solo tre sistemi. Dopo l'unione aspetta su `main` il workflow Build completo: tutti e sei devono finire bene e lasciare il loro pacchetto. Se ne manca uno non mettere il tag: anche l'attestazione e la bozza si fermano.

## Il tag

Il tag è `v` seguito dal numero, sul commit di `main` appena controllato:

```sh
git fetch origin
git tag -a v1.2.3 -m "Shellhen 1.2.3" COMMIT
git push origin v1.2.3
```

**Un tag non si sposta e non si cancella**: le regole del repository lo impediscono, e chi ha già scaricato deve ritrovare lo stesso codice. Se si è fermata una macchina di GitHub, rilancia i lavori non riusciti. Se l'errore è nel codice, correggi e usa il numero dopo.

## Che cosa fa la CI

A ogni tag `v*` il workflow Build esegue questi lavori:

| Lavoro | Che cosa lascia |
| --- | --- |
| `build` | I pacchetti di ogni sistema, negli archivi `Shellhen-SISTEMA-PROCESSORE`; l'elenco dei componenti in `Shellhen-SBOM`; le misure in `Velocita` |
| `attesta` | L'attestazione firmata di ogni pacchetto: da quale codice e da quale esecuzione viene |
| `gestori` | L'archivio `Gestori`, con i file per winget, Homebrew e AUR |
| `note` | Una bozza della versione con le misure; se la versione c'è già, aggiorna solo le misure nelle sue note |

## La bozza

1. Scarica gli archivi di quella esecuzione in una cartella vuota. Il numero dell'esecuzione è nel suo indirizzo:

   ```sh
   gh run download ESECUZIONE --repo BiosBrick/Shellhen --pattern "Shellhen-*" --dir archivi
   mkdir pacchetti
   find archivi -type f -exec cp {} pacchetti/ \;
   ```

2. Controlla che ci siano tutti: due `.dmg`, un `.msi`, due `-setup.exe`, due `-portable.zip`, due `.deb`, due `.rpm` e `Shellhen-sbom.cdx.json`. Non cambiare i nomi: li usano i gestori di pacchetti.
3. Verifica l'attestazione di ognuno. Se uno non passa, fermati:

   ```sh
   cd pacchetti
   for f in Shellhen*; do gh attestation verify "$f" --repo BiosBrick/Shellhen --source-ref refs/tags/v1.2.3 || echo "NON VALIDO: $f"; done
   ```

4. Scrivi le impronte, nella stessa cartella, e rileggile:

   ```sh
   shasum -a 256 Shellhen* > SHA256SUMS.txt
   shasum -a 256 -c SHA256SUMS.txt
   ```

5. Prova a mano almeno un pacchetto, scaricato e installato come farebbe chiunque.
6. Carica tutto nella bozza: `gh release upload v1.2.3 Shellhen* SHA256SUMS.txt --repo BiosBrick/Shellhen`.
7. Completa le note, in inglese: novità, tabella dei file, che cosa non è stato provato a mano, pacchetti non firmati. Lascia dov'è la parte delle misure.
8. Rileggi la bozza e pubblicala dalla pagina di GitHub. Da quel momento l'app avvisa chi ha chiesto le novità.

Dopo la pubblicazione non sostituire un file: impronte, attestazioni e gestori non corrisponderebbero più. Per correggere serve un numero nuovo.

## Firma: da fare

Oggi i pacchetti non sono firmati con un certificato da sviluppatore, e Windows e macOS possono mostrare un avviso. L'attestazione è un'altra cosa: dice da dove viene un file, ma i sistemi operativi non la guardano.

- [ ] macOS: iscrizione all'Apple Developer Program, certificato "Developer ID", autenticazione di Apple. Va firmato anche il motore AI dentro l'app.
- [ ] Windows: scegliere tra SignPath Foundation e un certificato a pagamento. App e motore vanno firmati prima di chiuderli nei pacchetti.
- [ ] Chiavi in un ambiente protetto di GitHub, usato solo per i tag e mai dalle pull request.
- [ ] Firma dentro il lavoro `build`, prima di `attesta` e `gestori`, che calcolano le impronte dei file finiti.
- [ ] Scrivere qui i passi della firma, e togliere l'avviso dai README e da `scripts/gestori.mjs`.

# Gestori di pacchetti

Servono account e chiavi che ha solo una persona.

## Che cosa prepara la CI

In fondo alla pagina del workflow Build di un tag c'è l'archivio `Gestori`:

| Cartella | Per | Dove va |
| --- | --- | --- |
| `winget` | Windows | Una pull request a `microsoft/winget-pkgs` |
| `homebrew` | macOS | Il repository `BiosBrick/homebrew-tap` |
| `aur` | Arch Linux | Il repository `shellhen-bin` su AUR |

Le impronte sono quelle dei pacchetti di quella stessa esecuzione. Nella pagina della versione carica proprio quelli, senza cambiare i nomi: con altri file l'installazione si ferma. Se rilanci la compilazione, riprendi anche l'archivio.

Per prepararli a mano: `node scripts/gestori.mjs CARTELLA-DEI-PACCHETTI CARTELLA-DI-USCITA`.

## winget

1. Pubblica prima la versione su GitHub: gli indirizzi devono funzionare.
2. Su Windows prova i file: `winget validate --manifest CARTELLA`, poi `winget install --manifest CARTELLA`.
3. Apri la pull request con la cartella `manifests` così com'è. Microsoft la controlla; un programma non firmato può richiedere più tempo.

## Homebrew

1. Crea una volta sola il repository pubblico `BiosBrick/homebrew-tap`.
2. A ogni versione copia `Casks/shellhen.rb`.
3. Provalo: `brew install --cask biosbrick/tap/shellhen`, poi `brew audit --cask biosbrick/tap/shellhen`.

Il catalogo principale di Homebrew chiede un'app firmata e autenticata da Apple.

## AUR

1. Serve un account su AUR con una chiave SSH.
2. In cima a `PKGBUILD` scrivi chi lo mantiene.
3. Su Arch provalo con `makepkg -si` e controlla che `makepkg --printsrcinfo` dia lo stesso contenuto di `.SRCINFO`.
4. Pubblica i due file nel repository `shellhen-bin`.

## Firma del motore AI su Mac

Il motore è un programma a parte dentro l'app, e Apple chiede che sia firmato anche lui. `npm run motore` usa la stessa identità dell'app, quella che Tauri legge da `APPLE_SIGNING_IDENTITY`; se la variabile non c'è resta la firma ad hoc, come oggi. Se cambia l'identità il motore si firma di nuovo, senza ricompilarlo.

Quando ci sarà un certificato, nella CI va messo nel portachiavi prima del passo `Motore AI`: Tauri lo importa da solo, ma più tardi. Con un certificato vero non è ancora stato provato.

## Ciò che non è preparato

- **Repository apt e dnf.** Servono una chiave GPG del progetto e un posto dove tenere gli indici firmati, per esempio GitHub Pages. La chiave va creata da una persona e tenuta fuori dal repository: chi la possiede può aggiornare tutti i computer.
- **Flathub.** Servono un account e una revisione. Un'app chiusa nella sua sandbox non raggiunge da sola `~/.ssh`, l'agent SSH, le porte seriali e la shell del computer: prima va deciso che cosa permettere.
- **Aggiornamento dentro l'app.** Serve la coppia di chiavi di Tauri (`npx tauri signer generate`): la parte pubblica va nel programma, quella privata nei segreti della CI. Finché non c'è, l'app avvisa soltanto e porta alla pagina della versione.

## Righe per il README

Da aggiungere solo quando il comando funziona davvero:

| Sistema | Comando |
| --- | --- |
| Windows | `winget install BiosBrick.Shellhen` |
| macOS | `brew install --cask biosbrick/tap/shellhen` |
| Arch Linux | `yay -S shellhen-bin` |

Togliere il pacchetto non tocca connessioni e impostazioni: stanno nella cartella dell'utente, che nessuno di questi file elimina.
