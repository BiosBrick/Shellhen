//! Crea una chiave che sta in un dispositivo di sicurezza, con l'`ssh-keygen` del computer.
//! PIN e passphrase non sono mai negli argomenti, nell'ambiente o in un file: `ssh-keygen` li
//! chiede a un aiutante, che è Shellhen stesso, e questo all'app, per un canale privato ([`crate::gate`]).

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::watch;
use zeroize::Zeroizing;

use crate::ssh::{err, Ask, AskFn, Field, Res};
use crate::{ai, flow, gate, keys, managers, team};

/// Dice all'aiutante dov'è il canale: solo il posto, che senza essere lo stesso utente non si apre.
const PLACE: &str = "SHELLHEN_ASKPASS";
/// `ssh-keygen` legge al massimo 1024 byte e taglia il resto senza dirlo.
const LONGEST: usize = 1000;
/// Un aiutante che non dice niente non ferma tutto.
const PATIENCE: Duration = Duration::from_secs(10);

/// I programmi da usare.
pub struct Tools {
    pub keygen: PathBuf,
    /// La libreria che parla con il dispositivo, se non è quella di OpenSSH.
    pub provider: Option<PathBuf>,
    /// Shellhen, che qui fa da `SSH_ASKPASS`.
    pub helper: PathBuf,
}

/// Una cartella che se ne va con il suo contenuto.
struct Temp(PathBuf);

impl Temp {
    fn new() -> Res<Temp> {
        // Nome breve: i percorsi dei socket hanno un limite di circa cento caratteri.
        let dir = std::env::temp_dir().join(format!("shk-{}", &uuid::Uuid::new_v4().simple().to_string()[..12]));
        ai::private(&dir).map_err(err)?;
        Ok(Temp(dir))
    }
}

impl Drop for Temp {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

// ---- l'aiutante ----

/// Se è `ssh-keygen` ad averci avviato: porta la domanda all'app e scrive la risposta. Restituisce il codice di uscita.
pub fn helper() -> Option<i32> {
    let dir = std::env::var_os(PLACE)?;
    let ask = async {
        let prompt = std::env::args_os().nth(1)?.to_string_lossy().replace(['\n', '\r'], " ");
        let mut line = gate::knock(Path::new(&dir)).await.ok()?;
        line.write_all(format!("{prompt}\n").as_bytes()).await.ok()?;
        line.flush().await.ok()?;
        // Grande abbastanza da non spostarsi: crescendo lascerebbe copie.
        let mut said = Zeroizing::new(vec![0; LONGEST + 2]);
        let mut at = 0;
        while at < said.len() && !said[..at].contains(&b'\n') {
            match line.read(&mut said[at..]).await.ok()? {
                0 => return None,
                n => at += n,
            }
        }
        let mut out = tokio::io::stdout();
        out.write_all(&said[..at]).await.ok()?;
        out.flush().await.ok()
    };
    let done = tokio::runtime::Runtime::new().ok().and_then(|rt| rt.block_on(ask));
    Some(done.is_none() as i32)
}

// ---- quale ssh-keygen ----

fn keygen(program: &Path) -> Command {
    let mut c = Command::new(program);
    team::with_path(&mut c);
    c.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
    c
}

/// Vero se sa parlare con i dispositivi. Glielo si chiede con uno che non esiste: nessuno vero viene toccato.
pub async fn speaks(program: &Path) -> bool {
    // Su Windows la domanda aprirebbe la finestra del sistema: basta che ci sia il programma che ci parla.
    if cfg!(windows) {
        return program.with_file_name("ssh-sk-helper.exe").is_file();
    }
    let Ok(dir) = Temp::new() else { return false };
    let mut c = keygen(program);
    c.args(["-q", "-t", "ed25519-sk", "-N", "", "-O", "device=/nonexistent", "-f"]).arg(dir.0.join("k"));
    let Ok(Ok(out)) = tokio::time::timeout(PATIENCE, c.output()).await else { return false };
    let said = String::from_utf8_lossy(&out.stderr);
    // L'ultimo: manca ssh-sk-helper, che in certi Linux è un pacchetto a parte.
    ![r"No FIDO SecurityKeyProvider", r"unknown key type", r"not enabled", r"disabled at compile", r"helper exited"].iter().any(|s| said.contains(s))
}

fn unable() -> String {
    if cfg!(target_os = "macos") {
        "L'OpenSSH compreso in macOS non sa parlare con i dispositivi di sicurezza: installane uno completo, per esempio con Homebrew, poi riprova"
    } else {
        "L'OpenSSH di questo computer non sa parlare con i dispositivi di sicurezza: serve la versione 8.4 o successiva, su Windows la 8.9"
    }
    .into()
}

/// Cerca ciò che serve, prima di chiedere qualcosa alla persona.
pub async fn tools() -> Res<Tools> {
    let provider = std::env::var_os("SSH_SK_PROVIDER").filter(|p| !p.is_empty()).map(PathBuf::from);
    let system = std::env::var_os("SystemRoot").filter(|_| cfg!(windows)).map(|r| Path::new(&r).join("System32").join("OpenSSH"));
    let mut at: Vec<PathBuf> = system.into_iter().chain(managers::folders()).collect();
    let mut seen = std::collections::HashSet::new();
    at.retain(|d| seen.insert(d.clone()));
    for d in at {
        let Some(keygen) = managers::find("ssh-keygen", &[d]) else { continue };
        if provider.is_some() || speaks(&keygen).await {
            return Ok(Tools { keygen, provider, helper: std::env::current_exe().map_err(err)? });
        }
    }
    Err(unable())
}

// ---- la creazione ----

/// Che cosa vuole sapere `ssh-keygen`. A ogni altra domanda ci si ferma: il silenzio per lui è una risposta vuota.
#[derive(Debug, PartialEq)]
enum Wants {
    Pin,
    Passphrase,
}

fn wants(prompt: &str) -> Option<Wants> {
    let starts = |s: &str| prompt.starts_with(s);
    if starts(r"Enter PIN") {
        Some(Wants::Pin)
    } else {
        (starts(r"Enter passphrase") || starts(r"Enter same passphrase")).then_some(Wants::Passphrase)
    }
}

/// Il PIN, o `None` se la persona rinuncia.
async fn pin(ask: &AskFn, again: bool) -> Option<Zeroizing<String>> {
    let message = if again {
        "PIN sbagliato. Dopo troppi errori il dispositivo si blocca: se non lo ricordi, annulla."
    } else {
        "È quello del dispositivo, non la passphrase della chiave. Shellhen lo passa a ssh-keygen e non lo conserva."
    };
    loop {
        let fields = vec![Field { label: "PIN".into(), echo: false }];
        let a = ask(Ask { kind: "secret", title: "PIN del dispositivo".into(), message: message.into(), fields, can_remember: false, change: None }).await?;
        let pin = Zeroizing::new(a.values.into_iter().next()?);
        // Vuoto conterebbe come un tentativo sbagliato.
        if !pin.is_empty() && pin.len() <= LONGEST {
            return Some(pin);
        }
    }
}

fn why(said: &str) -> String {
    let has = |s: &str| said.contains(s);
    if has(r"No FIDO SecurityKeyProvider") {
        return unable();
    }
    if has(r"Too many incorrect PINs") {
        return "PIN sbagliato troppe volte: la chiave non è stata creata".into();
    }
    if has(r"device not found") {
        return "Nessun dispositivo di sicurezza trovato: collegalo e riprova".into();
    }
    if has(r"feature not supported") {
        return "Il dispositivo non conosce questo tipo di chiave: riprova con l'altro".into();
    }
    let last = said.lines().map(str::trim).rfind(|l| !l.is_empty()).unwrap_or("ssh-keygen");
    format!("Il dispositivo non ha creato la chiave: controlla che sia collegato, riprova e toccalo quando lampeggia ({last})")
}

/// Crea la chiave `name` in `dir`: nel dispositivo il segreto, qui il file che lo indica. `touch` dice quando
/// il dispositivo aspetta di essere toccato. Finché non è tutto pronto in `dir` non compare niente.
pub async fn create(t: &Tools, dir: &Path, name: &str, kind: &str, passphrase: &str, ask: &AskFn, touch: &(dyn Fn(bool) + Sync), stop: &mut watch::Receiver<bool>) -> Res<()> {
    let kind = match kind {
        "ed25519" => "ed25519-sk",
        "ecdsa" => "ecdsa-sk",
        _ => return Err("Tipo di chiave sconosciuto".into()),
    };
    if passphrase.len() > LONGEST {
        return Err("Passphrase troppo lunga".into());
    }
    // Prima di far toccare il dispositivo per niente.
    keys::free(dir, name)?;
    // Su Linux, dopo un aggiornamento, il programma acceso non è più al suo posto.
    if !t.helper.is_file() {
        return Err("Shellhen è stato aggiornato mentre era aperto: chiudilo, riaprilo e riprova".into());
    }
    let temp = Temp::new()?;
    let made = temp.0.join("key");
    let mut gate = gate::open(&temp.0)?;
    let mut c = keygen(&t.keygen);
    c.args(["-t", kind, "-C", name, "-f"]).arg(&made);
    if let Some(p) = &t.provider {
        c.arg("-w").arg(p);
    }
    c.env("SSH_ASKPASS", &t.helper).env("SSH_ASKPASS_REQUIRE", "force").env(PLACE, &temp.0);
    let mut child = c.spawn().map_err(err)?;
    let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
    let errors = child.stderr.take().unwrap();
    // Chi aspetta una risposta. Rinunciando resta in attesa finché ssh-keygen non è fermo: una risposta
    // vuota gli farebbe provare un PIN vuoto, e il dispositivo conta gli errori.
    let mut held = None;
    let work = async {
        let talk = async {
            let (mut open, mut asked) = (true, false);
            loop {
                tokio::select! {
                    l = lines.next_line(), if open => match l {
                        Ok(Some(l)) => if l.contains(r"touch your authenticator") { touch(true) },
                        _ => open = false,
                    },
                    c = gate.next() => {
                        let c = held.insert(c.map_err(err)?);
                        let mut prompt = String::new();
                        let read = async { BufReader::new(&mut *c).take(4096).read_line(&mut prompt).await };
                        let heard = tokio::time::timeout(PATIENCE, read).await.is_ok_and(|r| r.is_ok());
                        if !heard || prompt.is_empty() {
                            held = None;
                            continue;
                        }
                        let answer = match wants(&prompt) {
                            Some(Wants::Pin) => {
                                touch(false);
                                let p = pin(ask, asked).await.ok_or("Interrotto")?;
                                asked = true;
                                p
                            }
                            Some(Wants::Passphrase) => {
                                touch(false);
                                Zeroizing::new(passphrase.to_string())
                            }
                            None => return Err(format!("ssh-keygen ha chiesto qualcosa che Shellhen non conosce, e la creazione si è fermata: {}", prompt.trim())),
                        };
                        // Se intanto se n'è andato lo dirà ssh-keygen.
                        let _ = c.write_all(answer.as_bytes()).await;
                        let _ = c.write_all(b"\n").await;
                        let _ = c.flush().await;
                        // Su Windows chiudere prima che abbia letto gli toglierebbe la risposta.
                        let _ = tokio::time::timeout(PATIENCE, c.read_u8()).await;
                        held = None;
                    }
                    s = child.wait() => break s.map_err(err),
                }
            }
        };
        let said = async {
            let (mut errors, mut said) = (errors, vec![]);
            let _ = (&mut errors).take(8192).read_to_end(&mut said).await;
            let _ = tokio::io::copy(&mut errors, &mut tokio::io::sink()).await;
            Ok(String::from_utf8_lossy(&said).into_owned())
        };
        tokio::try_join!(talk, said)
    };
    let done = tokio::select! {
        r = work => r,
        _ = flow::stopped(stop) => Err("Interrotto".into()),
    };
    touch(false);
    let (status, said) = match done {
        Ok(d) => d,
        Err(e) => {
            // Con lui il programma che sta parlando con il dispositivo.
            team::kill(&mut child).await;
            return Err(e);
        }
    };
    if !status.success() {
        return Err(why(&said));
    }
    let read = |p: PathBuf| std::fs::read_to_string(p).map(Zeroizing::new).map_err(err);
    let (private, public) = (read(made.clone())?, read(made.with_extension("pub"))?);
    if keys::device_public(&made).is_none() {
        return Err(why(&said));
    }
    // Se l'aiutante non parte, ssh-keygen prende la passphrase per vuota e non lo dice.
    if !passphrase.is_empty() && !russh::keys::PrivateKey::from_openssh(private.as_bytes()).map_err(err)?.is_encrypted() {
        return Err("ssh-keygen non ha messo la passphrase alla chiave, che quindi non è stata salvata: serve OpenSSH 8.4 o successivo".into());
    }
    keys::place(dir, name, &private, &public)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_quali_domande_si_risponde() {
        assert_eq!(wants("Enter PIN for authenticator: "), Some(Wants::Pin));
        // Il nome del file sta nella domanda: non deve confondere le due.
        for p in ["Enter passphrase for \"/tmp/Enter PIN\" (empty for no passphrase): ", "Enter passphrase (empty for no passphrase): ", "Enter same passphrase again: "] {
            assert_eq!(wants(p), Some(Wants::Passphrase), "{p}");
        }
        for p in ["", "Overwrite (y/n)? ", "anna@web's password: ", "Allow use of key x?"] {
            assert_eq!(wants(p), None, "{p}");
        }
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn un_openssh_senza_dispositivi_si_riconosce_prima() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let fake = |name: &str, said: &str| {
            let p = dir.path().join(name);
            std::fs::write(&p, format!("#!/bin/sh\necho '{said}' >&2\nexit 255\n")).unwrap();
            std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
            p
        };
        assert!(!speaks(&fake("apple", "No FIDO SecurityKeyProvider specified")).await);
        assert!(!speaks(&fake("vecchio", "unknown key type ed25519-sk")).await);
        assert!(!speaks(&fake("a-meta", "reap_helper: helper exited with non-zero exit status")).await);
        assert!(speaks(&fake("completo", "Key enrollment failed: device not found")).await);
        assert!(!speaks(&dir.path().join("manca")).await);
        assert_eq!(why("No FIDO SecurityKeyProvider specified\nKey enrollment failed: invalid format"), unable());
    }
}
