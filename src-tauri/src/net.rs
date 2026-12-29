//! Protocolli di rete diversi da SSH: Telnet, VNC (solo trasporto) e RDP.

use std::sync::Arc;
use std::time::Duration;

use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::mpsc;
use tokio::time::timeout;

use crate::ssh::{err, Conn, Res};
use crate::store::Session;
use crate::term::{Flow, Term, TermCmd, TermOut};

pub trait Stream: AsyncRead + AsyncWrite + Send + Unpin {}
impl<T: AsyncRead + AsyncWrite + Send + Unpin> Stream for T {}

/// Quanto si aspetta un dispositivo che non prende più nulla di ciò che si scrive.
const PATIENCE: Duration = Duration::from_secs(30);

/// Chi sta solo guardando non scrive nulla, e di una linea sparita non si accorgerebbe mai: ci pensa il
/// sistema, che controlla dopo 15 secondi di silenzio, poi ogni 5, e dopo tre controlli a vuoto chiude.
mod alive {
    use std::ffi::c_void;

    #[cfg(windows)]
    type Fd = usize;
    #[cfg(not(windows))]
    type Fd = i32;

    #[cfg_attr(windows, link(name = "ws2_32"))]
    extern "system" {
        fn setsockopt(fd: Fd, level: i32, name: i32, value: *const c_void, len: i32) -> i32;
        #[cfg(test)]
        fn getsockopt(fd: Fd, level: i32, name: i32, value: *mut c_void, len: *mut i32) -> i32;
    }

    // In ordine: controlli accesi, primo controllo, distanza, quanti, e quanto resta senza conferma ciò che si è scritto.
    #[cfg(target_os = "macos")]
    const SET: [(i32, i32, i32); 5] = [(0xffff, 8, 1), (6, 0x10, 15), (6, 0x101, 5), (6, 0x102, 3), (6, 0x80, 30)];
    #[cfg(target_os = "linux")]
    const SET: [(i32, i32, i32); 5] = [(1, 9, 1), (6, 4, 15), (6, 5, 5), (6, 6, 3), (6, 18, 30_000)];
    #[cfg(windows)]
    const SET: [(i32, i32, i32); 5] = [(0xffff, 8, 1), (6, 3, 15), (6, 17, 5), (6, 16, 3), (6, 5, 30)];

    fn fd(tcp: &tokio::net::TcpStream) -> Fd {
        #[cfg(windows)]
        return std::os::windows::io::AsRawSocket::as_raw_socket(tcp) as Fd;
        #[cfg(not(windows))]
        std::os::fd::AsRawFd::as_raw_fd(tcp)
    }

    /// Un sistema vecchio può non conoscerne qualcuna: le altre valgono lo stesso.
    pub fn watch(tcp: &tokio::net::TcpStream) {
        for (level, name, value) in SET {
            // Il socket è aperto finché c'è `tcp`, e il valore è un numero da quattro byte.
            unsafe { setsockopt(fd(tcp), level, name, (&raw const value).cast(), 4) };
        }
    }

    /// Ci sono davvero tutte?
    #[cfg(test)]
    pub fn watched(tcp: &tokio::net::TcpStream) -> bool {
        SET.iter().enumerate().all(|(i, (level, name, value))| {
            let (mut now, mut len) = (0i32, 4i32);
            let ok = unsafe { getsockopt(fd(tcp), *level, *name, (&raw mut now).cast(), &mut len) } == 0;
            // Per il primo alcuni sistemi rispondono con un numero loro: basta che non sia zero.
            ok && if i == 0 { now != 0 } else { now == *value }
        })
    }
}

async fn direct(host: &str, port: u16) -> Res<TcpStream> {
    let tcp = timeout(Duration::from_secs(15), crate::line::open(host, port))
        .await
        .map_err(|_| format!("{host}:{port} non risponde"))?
        .map_err(|e| format!("{host}:{port}: {e}"))?;
    let _ = tcp.set_nodelay(true);
    alive::watch(&tcp);
    Ok(tcp)
}

/// Connessione TCP diretta, oppure attraverso un jump host SSH.
pub async fn dial(via: Option<Arc<Conn>>, host: &str, port: u16) -> Res<Box<dyn Stream>> {
    if let Some(conn) = via {
        let ch = conn
            .handle
            .channel_open_direct_tcpip(host, port as u32, "127.0.0.1", 0)
            .await
            .map_err(|e| format!("Il jump host non riesce a raggiungere {host}:{port}: {e}"))?;
        return Ok(Box::new(ch.into_stream()));
    }
    Ok(Box::new(direct(host, port).await?))
}

/// Scrive tutto. Il limite vale per ogni passo: un testo lungo verso un dispositivo lento può volerci molto.
async fn push(w: &mut (impl AsyncWrite + Unpin), mut data: &[u8], limit: Duration) -> std::io::Result<()> {
    while !data.is_empty() {
        match timeout(limit, w.write(data)).await?? {
            0 => return Err(std::io::ErrorKind::WriteZero.into()),
            n => data = &data[n..],
        }
    }
    timeout(limit, w.flush()).await?
}

/// Collega un flusso di byte all'interfaccia senza interpretarlo.
pub fn raw(stream: Box<dyn Stream>, out: impl Fn(TermOut) + Send + 'static) -> Term {
    run(stream, None, out)
}

pub fn telnet(stream: Box<dyn Stream>, kind: &str, cols: u32, rows: u32, out: impl Fn(TermOut) + Send + 'static) -> Term {
    run(stream, Some(Telnet::new(kind, cols, rows)), out)
}

/// L'interfaccia riconosce questo testo per riconnettersi.
fn broken(e: std::io::Error) -> String {
    format!("Connessione interrotta: {e}")
}

fn run(stream: Box<dyn Stream>, mut telnet: Option<Telnet>, out: impl Fn(TermOut) + Send + 'static) -> Term {
    let (mut r, mut w) = tokio::io::split(stream);
    let (tx, mut rx) = mpsc::unbounded_channel();
    let flow = Arc::new(Flow::default());
    let f = flow.clone();
    tokio::spawn(async move {
        let mut buf = vec![0u8; 32 * 1024];
        let reason = loop {
            tokio::select! {
                cmd = rx.recv() => {
                    let bytes = match cmd {
                        Some(TermCmd::Data(d)) => match &telnet {
                            Some(_) => Telnet::escape(&d),
                            None => d,
                        },
                        Some(TermCmd::Resize(c, r)) => match &mut telnet {
                            Some(t) => t.resize(c, r),
                            None => continue,
                        },
                        Some(TermCmd::Serial(..)) => continue,
                        Some(TermCmd::Close) | None => break "Connessione chiusa".to_string(),
                    };
                    if let Err(e) = push(&mut w, &bytes, PATIENCE).await { break broken(e) }
                }
                n = async { f.ready().await; r.read(&mut buf).await } => {
                    let n = match n {
                        Ok(0) => break "Connessione chiusa dal server".to_string(),
                        Ok(n) => n,
                        Err(e) => break broken(e),
                    };
                    let data = match &mut telnet {
                        Some(t) => {
                            let (data, reply) = t.feed(&buf[..n]);
                            if !reply.is_empty() {
                                if let Err(e) = push(&mut w, &reply, PATIENCE).await { break broken(e) }
                            }
                            data
                        }
                        None => buf[..n].to_vec(),
                    };
                    if !data.is_empty() {
                        f.sent(data.len());
                        out(TermOut::Data(data));
                    }
                }
            }
        };
        let _ = w.shutdown().await;
        out(TermOut::Exit(reason));
    });
    Term { tx, flow }
}

const IAC: u8 = 255;
const DONT: u8 = 254;
const DO: u8 = 253;
const WONT: u8 = 252;
const WILL: u8 = 251;
const SB: u8 = 250;
const SE: u8 = 240;
const BINARY: u8 = 0;
const ECHO: u8 = 1;
const SGA: u8 = 3;
const TTYPE: u8 = 24;
const NAWS: u8 = 31;

enum State {
    Data,
    Cr,
    Iac,
    Verb(u8),
    Sub(Vec<u8>),
    SubIac(Vec<u8>),
}

/// Negoziazione Telnet (RFC 854, 855, 1073, 1091).
pub(crate) struct Telnet {
    /// Tipo di terminale dichiarato.
    kind: String,
    state: State,
    size: (u32, u32),
    naws: bool,
    /// Opzioni già attive lato nostro e lato server: evitano cicli di risposte.
    ours: [bool; 256],
    theirs: [bool; 256],
}

impl Telnet {
    pub(crate) fn new(kind: &str, cols: u32, rows: u32) -> Self {
        Self { kind: kind.into(), state: State::Data, size: (cols, rows), naws: false, ours: [false; 256], theirs: [false; 256] }
    }

    fn escape(data: &[u8]) -> Vec<u8> {
        let mut v = Vec::with_capacity(data.len());
        for &b in data {
            match b {
                IAC => v.extend([IAC, IAC]),
                // A fine riga il protocollo vuole CR LF oppure CR NUL.
                b'\r' => v.extend([b'\r', 0]),
                _ => v.push(b),
            }
        }
        v
    }

    fn window(&self) -> Vec<u8> {
        let mut v = vec![IAC, SB, NAWS];
        for n in [self.size.0, self.size.1] {
            for b in (n.min(u16::MAX as u32) as u16).to_be_bytes() {
                v.push(b);
                if b == IAC {
                    v.push(IAC);
                }
            }
        }
        v.extend([IAC, SE]);
        v
    }

    fn resize(&mut self, cols: u32, rows: u32) -> Vec<u8> {
        self.size = (cols, rows);
        if self.naws { self.window() } else { vec![] }
    }

    fn option(&mut self, verb: u8, opt: u8, reply: &mut Vec<u8>) {
        let i = opt as usize;
        match verb {
            WILL if matches!(opt, ECHO | SGA | BINARY) => {
                if !self.theirs[i] {
                    self.theirs[i] = true;
                    reply.extend([IAC, DO, opt]);
                }
            }
            WILL => reply.extend([IAC, DONT, opt]),
            WONT => {
                if self.theirs[i] {
                    self.theirs[i] = false;
                    reply.extend([IAC, DONT, opt]);
                }
            }
            DO if matches!(opt, SGA | TTYPE | NAWS | BINARY) => {
                if !self.ours[i] {
                    self.ours[i] = true;
                    reply.extend([IAC, WILL, opt]);
                    if opt == NAWS {
                        self.naws = true;
                        reply.extend(self.window());
                    }
                }
            }
            DO => reply.extend([IAC, WONT, opt]),
            DONT => {
                if self.ours[i] {
                    self.ours[i] = false;
                    self.naws &= opt != NAWS;
                    reply.extend([IAC, WONT, opt]);
                }
            }
            _ => {}
        }
    }

    /// Separa il testo dai comandi; restituisce `(testo, risposta)`.
    pub(crate) fn feed(&mut self, input: &[u8]) -> (Vec<u8>, Vec<u8>) {
        let (mut data, mut reply) = (Vec::with_capacity(input.len()), vec![]);
        for &b in input {
            self.state = match std::mem::replace(&mut self.state, State::Data) {
                State::Cr if b == 0 => State::Data,
                State::Data | State::Cr => match b {
                    IAC => State::Iac,
                    b'\r' => {
                        data.push(b);
                        State::Cr
                    }
                    _ => {
                        data.push(b);
                        State::Data
                    }
                },
                State::Iac => match b {
                    IAC => {
                        data.push(IAC);
                        State::Data
                    }
                    WILL | WONT | DO | DONT => State::Verb(b),
                    SB => State::Sub(vec![]),
                    _ => State::Data,
                },
                State::Verb(v) => {
                    self.option(v, b, &mut reply);
                    State::Data
                }
                State::Sub(s) if b == IAC => State::SubIac(s),
                State::Sub(mut s) => {
                    // Un server ostile non deve poter riempire la memoria.
                    if s.len() < 1024 {
                        s.push(b);
                    }
                    State::Sub(s)
                }
                State::SubIac(s) if b == SE => {
                    if s.starts_with(&[TTYPE, 1]) {
                        reply.extend([IAC, SB, TTYPE, 0]);
                        reply.extend(self.kind.as_bytes());
                        reply.extend([IAC, SE]);
                    }
                    State::Data
                }
                State::SubIac(mut s) => {
                    s.push(b);
                    State::Sub(s)
                }
            };
        }
        (data, reply)
    }
}

/// Avvia il primo di questi programmi che c'è, e aspetta un po': uno che si chiude subito con un errore
/// non ha aperto nessuna finestra.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn launch(programs: &[&str], args: &[String], wait: Duration) -> Res<()> {
    for bin in programs {
        let mut child = match std::process::Command::new(bin).args(args).spawn() {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            r => r.map_err(err)?,
        };
        let start = std::time::Instant::now();
        while start.elapsed() < wait {
            match child.try_wait().map_err(err)? {
                Some(s) if s.success() => return Ok(()),
                Some(_) => return Err("Il programma per il Desktop remoto si è chiuso subito. Apri il desktop nella scheda, oppure installa la versione di FreeRDP con le finestre (sdl-freerdp)".into()),
                None => std::thread::sleep(Duration::from_millis(50)),
            }
        }
        std::thread::spawn(move || child.wait());
        return Ok(());
    }
    Err("Per il Desktop remoto installa FreeRDP (pacchetto freerdp)".into())
}

/// Apre il client Desktop remoto già installato nel sistema.
pub fn rdp(s: &Session, host: &str, port: u16) -> Res<()> {
    if [host, &s.user].iter().any(|v| v.chars().any(char::is_control)) {
        return Err("Host o utente non validi".into());
    }
    let address = if host.contains(':') { format!("[{host}]:{port}") } else { format!("{host}:{port}") };

    #[cfg(target_os = "linux")]
    {
        let clipboard = if s.share_clipboard { "+clipboard" } else { "-clipboard" };
        let mut args = vec![format!("/v:{address}"), "/dynamic-resolution".into(), clipboard.into()];
        if !s.user.is_empty() {
            args.push(format!("/u:{}", s.user));
        }
        // Le prime due hanno finestre proprie per password e certificato; le altre li chiedono nel terminale.
        launch(&["sdl-freerdp3", "sdl-freerdp", "xfreerdp3", "xfreerdp", "wlfreerdp"], &args, Duration::from_secs(3))
    }

    #[cfg(not(target_os = "linux"))]
    {
        let dir = crate::store::dir()?.join("rdp");
        std::fs::create_dir_all(&dir).map_err(err)?;
        let name = if s.id.is_empty() { "rapida" } else { &s.id };
        let file = dir.join(format!("{name}.rdp"));
        std::fs::write(&file, rdp_file(s, &address)).map_err(err)?;
        let program = if cfg!(windows) { "mstsc.exe" } else { "/usr/bin/open" };
        let mut child = std::process::Command::new(program).arg(&file).spawn().map_err(err)?;
        if cfg!(windows) {
            std::thread::spawn(move || child.wait());
        } else if !child.wait().map_err(err)?.success() {
            return Err("Nessuna app per il Desktop remoto: installa Windows App di Microsoft".into());
        }
        Ok(())
    }
}

/// Appunti solo con un sì; dischi e stampanti di questo computer mai.
#[cfg_attr(target_os = "linux", allow(dead_code))]
fn rdp_file(s: &Session, address: &str) -> String {
    let mut text = format!(
        "full address:s:{address}\r\nprompt for credentials:i:1\r\nauthentication level:i:2\r\ndynamic resolution:i:1\r\n\
         redirectclipboard:i:{}\r\ndrivestoredirect:s:\r\nredirectprinters:i:0\r\n",
        u8::from(s.share_clipboard)
    );
    if !s.user.is_empty() {
        text += &format!("username:s:{}\r\n", s.user);
    }
    text
}

#[cfg(test)]
mod tests {
    use std::pin::Pin;
    use std::task::{Context, Poll};

    use tokio::io::ReadBuf;

    use super::*;

    #[test]
    fn il_programma_esterno_riceve_gli_appunti_solo_con_un_si() {
        let mut s = Session { user: "anna".into(), ..Default::default() };
        let text = rdp_file(&s, "192.0.2.1:3389");
        assert!(text.contains("redirectclipboard:i:0\r\ndrivestoredirect:s:\r\nredirectprinters:i:0\r\n"), "{text}");
        assert!(text.contains("username:s:anna\r\n"));
        s.share_clipboard = true;
        assert!(rdp_file(&s, "x").contains("redirectclipboard:i:1\r\n"));
    }

    #[tokio::test]
    async fn una_linea_ferma_si_controlla() {
        let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = l.local_addr().unwrap().port();
        assert!(!alive::watched(&TcpStream::connect(("127.0.0.1", port)).await.unwrap()));
        assert!(alive::watched(&direct("127.0.0.1", port).await.unwrap()));
    }

    /// Una linea caduta: chi legge riceve un errore, e ciò che si scrive non parte.
    struct Down;

    impl AsyncRead for Down {
        fn poll_read(self: Pin<&mut Self>, _: &mut Context<'_>, _: &mut ReadBuf<'_>) -> Poll<std::io::Result<()>> {
            Poll::Ready(Err(std::io::ErrorKind::TimedOut.into()))
        }
    }

    impl AsyncWrite for Down {
        fn poll_write(self: Pin<&mut Self>, _: &mut Context<'_>, _: &[u8]) -> Poll<std::io::Result<usize>> {
            Poll::Pending
        }
        fn poll_flush(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<std::io::Result<()>> {
            Poll::Ready(Ok(()))
        }
        fn poll_shutdown(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<std::io::Result<()>> {
            Poll::Ready(Ok(()))
        }
    }

    #[tokio::test]
    async fn una_linea_caduta_si_riconosce() {
        let (tx, mut rx) = mpsc::unbounded_channel();
        let _t = raw(Box::new(Down), move |o| if let TermOut::Exit(r) = o { let _ = tx.send(r); });
        let said = timeout(Duration::from_secs(5), rx.recv()).await.unwrap().unwrap();
        assert!(said.starts_with("Connessione interrotta: "), "{said}");
        let stuck = timeout(Duration::from_secs(5), push(&mut Down, b"x", Duration::from_millis(50))).await.unwrap();
        assert_eq!(stuck.unwrap_err().kind(), std::io::ErrorKind::TimedOut);
        // Lento ma vivo: il totale può superare il limite di un passo.
        let (mut a, mut b) = tokio::io::duplex(1);
        let slow = tokio::spawn(async move {
            let mut got = [0; 8];
            for g in &mut got {
                tokio::time::sleep(Duration::from_millis(100)).await;
                *g = b.read_u8().await.unwrap();
            }
            got
        });
        push(&mut a, b"12345678", Duration::from_millis(500)).await.unwrap();
        assert_eq!(&slow.await.unwrap(), b"12345678");
    }

    #[cfg(unix)]
    #[test]
    fn un_programma_che_si_chiude_subito_si_dice() {
        let go = |all: &[&str]| launch(all, &["2".into()], Duration::from_secs(1));
        assert!(go(&["/non/esiste", "false"]).unwrap_err().contains("si è chiuso subito"));
        assert!(go(&["/non/esiste", "sleep", "false"]).is_ok() && go(&["true"]).is_ok());
        assert!(go(&["/non/esiste"]).unwrap_err().contains("installa FreeRDP"));
    }

    #[test]
    fn telnet_negozia_e_separa() {
        let mut t = Telnet::new("vt100", 80, 24);
        let (d, r) = t.feed(&[b'a', IAC, WILL, ECHO, b'b', IAC, IAC, b'\r', 0, b'\n', IAC, DO, NAWS]);
        assert_eq!(d, [b'a', b'b', IAC, b'\r', b'\n']);
        assert_eq!(r, [IAC, DO, ECHO, IAC, WILL, NAWS, IAC, SB, NAWS, 0, 80, 0, 24, IAC, SE]);
        // Ripetere la richiesta non genera un'altra risposta.
        assert!(t.feed(&[IAC, WILL, ECHO]).1.is_empty());
        // Comando spezzato tra due letture.
        assert!(t.feed(&[IAC]).1.is_empty());
        assert_eq!(t.feed(&[DO, 99]).1, [IAC, WONT, 99]);
        let asked = t.feed(&[IAC, SB, TTYPE, 1, IAC, SE]).1;
        assert_eq!(asked, [&[IAC, SB, TTYPE, 0][..], b"vt100", &[IAC, SE]].concat());
        assert_eq!(Telnet::escape(&[IAC, b'\r']), [IAC, IAC, b'\r', 0]);
    }
}
