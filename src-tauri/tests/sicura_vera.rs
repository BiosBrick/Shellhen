//! Modifica sicura su un sistema vero: systemd, firewall, sudo e sshd. Chiude fuori SSH apposta,
//! quindi va lanciata solo su una macchina da buttare: lo fa .github/workflows/modifica-sicura.yml,
//! che prepara anche lo sshd su loopback. Senza SHELLHEN_PROVA_VERA non parte.
#![cfg(unix)]

use std::process::Command;
use std::sync::Arc;
use std::time::{Duration, Instant};

use shellhen_lib::safe::{self, Change};
use shellhen_lib::ssh::{connect, Answer, Ask, Conn, Env, Hop, Res};
use shellhen_lib::store::Session;
use tokio::time::{sleep, timeout};

const CONFIG: &str = "/etc/ssh/sshd_config";
const TABLE: &str = "shellhen_prova";
/// Il minimo che l'app concede.
const SECONDS: u64 = 60;

/// Solo su Linux, e solo se qualcuno ha scritto che si può cambiare questo computer.
fn allowed(said: Option<&str>, linux: bool) -> bool {
    linux && said == Some("cambia-questo-computer")
}

#[test]
fn senza_permesso_non_parte() {
    assert!(!allowed(None, true) && !allowed(Some(""), true) && !allowed(Some("1"), true));
    assert!(!allowed(Some("cambia-questo-computer"), false));
    assert!(allowed(Some("cambia-questo-computer"), true));
}

/// Un comando come amministratore: uscita e riuscita.
fn root(command: &str) -> (String, bool) {
    let out = Command::new("sudo").args(["-n", "sh", "-c", command]).output().unwrap();
    (String::from_utf8_lossy(&out.stdout).trim().into(), out.status.success())
}

fn ok(command: &str) -> String {
    let (out, good) = root(command);
    assert!(good, "{command}: {out}");
    out
}

/// Le regole attive, senza ciò che cambia sempre.
fn rules() -> String {
    // Una lettura che non riesce ferma la prova: due risposte vuote sembrerebbero uguali.
    ok("a=$(iptables-save) && b=$(ip6tables-save) && c=$(nft list tables) && [ -n \"$a\" ] || exit 1
{ printf '%s\\n' \"$a\" \"$b\"; printf '%s\\n' \"$c\" | sort; } | sed '/^#/d; s/\\[[0-9]*:[0-9]*\\]//'")
}

struct Server {
    port: u16,
    key: String,
    dir: tempfile::TempDir,
}

impl Server {
    async fn conn(&self) -> Res<Arc<Conn>> {
        let ask = Arc::new(|a: Ask| Box::pin(async move { (a.kind == "hostkey").then(Answer::default) }) as _);
        let env = Env { ask, known_hosts: self.dir.path().join("known"), use_agent: false, notice: Arc::new(|_| {}), mode: Default::default() };
        let user = String::from_utf8(Command::new("id").arg("-un").output().unwrap().stdout).unwrap().trim().into();
        let session = Session { id: "t".into(), host: "127.0.0.1".into(), port: self.port, user, auth: "key".into(), key_path: self.key.clone(), ..Default::default() };
        connect(vec![Hop { session, secret: None }], env).await
    }

    async fn run(&self, c: &Conn, change: Change) -> Res<safe::End> {
        safe::run(c, || self.conn(), change, SECONDS, "", |s| eprintln!("{s:?}")).await
    }

    /// L'app si ferma appena la modifica è fatta: da lì in poi c'è solo il server. La connessione
    /// di prova non arriva mai, così l'app non fa in tempo a chiedere lei il ritorno.
    async fn stopped(&self, change: Change, done: &str) {
        let c = self.conn().await.unwrap();
        let from = Instant::now();
        {
            let job = safe::run(&c, std::future::pending::<Res<Arc<Conn>>>, change, SECONDS, "", |_| {});
            let gone = async {
                while !root(done).1 {
                    assert!(from.elapsed() < Duration::from_secs(40), "la modifica non è mai arrivata");
                    sleep(Duration::from_millis(100)).await;
                }
            };
            tokio::select! { r = job => panic!("{r:?}"), _ = gone => {} }
        }
        c.cut();
        sleep(Duration::from_secs(1)).await;
        assert!(!matches!(timeout(Duration::from_secs(5), self.conn()).await, Ok(Ok(_))), "si entra ancora: la prova non dimostra nulla");
        loop {
            if let Ok(Ok(c)) = timeout(Duration::from_secs(5), self.conn()).await {
                c.disconnect().await;
                break;
            }
            assert!(from.elapsed() < Duration::from_secs(SECONDS + 60), "non si rientra più");
            sleep(Duration::from_secs(1)).await;
        }
        settled().await;
        // Il segno per l'app c'è, con il timer che lo toglie dopo un'ora: qui lo si fa scattare subito.
        let mark = ok("ls -d /run/shellhen-ritorno*");
        let id = mark.strip_prefix("/run/shellhen-ritorno-tornato.").unwrap_or_else(|| panic!("{mark}"));
        ok(&format!("systemctl is-active shellhen-segno-{id}.timer && systemctl start shellhen-segno-{id}.service && systemctl stop shellhen-segno-{id}.timer"));
    }
}

/// Il ritorno finisce un attimo dopo che si può rientrare.
async fn settled() {
    let from = Instant::now();
    while root("[ -e /run/shellhen-ritorno ] || systemctl is-active shellhen-ritorno.service").1 {
        assert!(from.elapsed() < Duration::from_secs(30), "il ritorno non finisce");
        sleep(Duration::from_millis(200)).await;
    }
}

/// Niente resta sul server: né file, né servizi, né timer.
async fn tidy() {
    let left = || ok("find /run /etc/ssh -maxdepth 2 -name '*shellhen*'; systemctl list-units --all --plain --no-legend 'shellhen-*'");
    let from = Instant::now();
    // systemd dimentica i servizi finiti con un po' di calma.
    while !left().is_empty() {
        assert!(from.elapsed() < Duration::from_secs(20), "{}", left());
        sleep(Duration::from_millis(200)).await;
    }
}

fn firewall(text: String) -> Change {
    Change::Commands { what: "firewall".into(), text }
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "cambia firewall e sshd del computer: solo su una macchina da buttare"]
async fn chi_si_chiude_fuori_rientra() {
    assert!(allowed(std::env::var("SHELLHEN_PROVA_VERA").ok().as_deref(), cfg!(target_os = "linux")), "questa prova cambia il firewall: solo su una macchina da buttare, con SHELLHEN_PROVA_VERA=cambia-questo-computer");
    let var = |n: &str| std::env::var(n).unwrap_or_else(|_| panic!("manca {n}"));
    let s = Server { port: var("SHELLHEN_PROVA_PORTA").parse().unwrap(), key: var("SHELLHEN_PROVA_CHIAVE"), dir: tempfile::tempdir().unwrap() };
    let port = s.port;
    let c = s.conn().await.unwrap();
    safe::check(&c, "").await.unwrap();
    tidy().await;

    // Una regola innocua si conferma, e resta.
    let r = s.run(&c, firewall("iptables -A OUTPUT -p tcp --dport 9 -j ACCEPT".into())).await.unwrap();
    assert_eq!(r.state, "kept", "{r:?}");
    ok("iptables -D OUTPUT -p tcp --dport 9 -j ACCEPT");
    tidy().await;

    // Una regola che chiude la porta: l'app aspetta, e dice che tutto è tornato.
    let before = rules();
    let r = s.run(&c, firewall(format!("iptables -I INPUT -p tcp --dport {port} -j DROP"))).await.unwrap();
    assert!(r.state == "back" && r.why.contains("Non riesco più a entrare"), "{r:?}");
    assert_eq!(rules(), before);
    tidy().await;

    // Lo stesso con nftables, e l'app che si ferma.
    let harm = format!("nft add table inet {TABLE}\nnft add chain inet {TABLE} entrata '{{ type filter hook input priority 0 ; policy accept ; }}'\nnft add rule inet {TABLE} entrata tcp dport {port} drop");
    s.stopped(firewall(harm), &format!("nft list table inet {TABLE} | grep -q drop")).await;
    assert_eq!(rules(), before);
    tidy().await;

    // Un sshd_config che sshd non accetta non arriva nemmeno al suo posto.
    let c = s.conn().await.unwrap();
    let see = || ok(&format!("stat -c '%a %U %G' {CONFIG} && sha256sum {CONFIG}"));
    let (text, before) = (std::fs::read_to_string(CONFIG).unwrap(), see());
    let file = |first: &str| Change::File { what: "ssh".into(), path: CONFIG.into(), text: format!("{first}\n{text}"), encoding: "utf-8".into(), base: shellhen_lib::put::mark(text.as_bytes()) };
    let e = s.run(&c, file("OpzioneInventata si")).await.unwrap_err();
    assert!(e.contains("OpzioneInventata"), "{e}");
    assert_eq!(see(), before);
    tidy().await;
    // Uno valido che non fa più entrare nessuno torna indietro, con l'app e senza.
    let closed = "AllowUsers nessuno-di-qui";
    let r = s.run(&c, file(closed)).await.unwrap();
    assert!(r.state == "back" && r.why.contains("Non riesco più a entrare"), "{r:?}");
    assert_eq!(see(), before);
    s.conn().await.unwrap();
    tidy().await;
    // `esito` c'è quando il servizio è già stato ricaricato.
    s.stopped(file(closed), &format!("grep -q '^{closed}' {CONFIG} && [ -e /run/shellhen-ritorno/esito ]")).await;
    assert_eq!(see(), before);
    tidy().await;
}
