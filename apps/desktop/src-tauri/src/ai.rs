// Ask AI's native half on the desktop (apps/web/src/ai/desktop.ts). A question about the
// person's own solving goes to a model they bring themselves, never to a server of ours:
// to the Claude API or an OpenAI-compatible endpoint with their own key, or to their own
// `claude` command. The key lives in the OS keyring (Keychain, Credential Manager, Secret
// Service) and is added to the request here, so the page never holds it.
//
// The `claude` command is run as one program with fixed arguments, never through a
// shell: print mode, no tools, no MCP servers, no hooks or project files, one turn, the
// summary on stdin, and it is killed when its time is up.

use crate::database::Error;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::ffi::OsString;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const KEYRING_SERVICE: &str = "app.cubehaus.desktop";
const ANTHROPIC_URL: &str = "https://api.anthropic.com/v1/messages";
/// The whole answer's time, from the request to its last byte.
pub const TIMEOUT: Duration = Duration::from_secs(120);
/// An error body is read this far and no further.
const ERROR_BODY: usize = 16 * 1024;

#[derive(Debug, Deserialize)]
pub struct Ask {
    pub id: String,
    pub provider: String,
    pub url: String,
    pub headers: HashMap<String, String>,
    pub body: String,
    pub system: String,
    pub model: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Event {
    Chunk { text: String },
    Error { failure: &'static str, detail: Option<String> },
    /// The last event of a question, whatever came before it.
    End,
}

#[derive(Debug, Serialize)]
pub struct Status {
    pub cli: bool,
    pub keys: Vec<&'static str>,
}

/// The questions under way, by their id, so one can be stopped.
#[derive(Default)]
pub struct Ai {
    running: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl Ai {
    pub fn start(&self, id: &str) -> Arc<AtomicBool> {
        let flag = Arc::new(AtomicBool::new(false));
        if let Ok(mut running) = self.running.lock() {
            running.insert(id.to_string(), flag.clone());
        }
        flag
    }

    pub fn finish(&self, id: &str) {
        if let Ok(mut running) = self.running.lock() {
            running.remove(id);
        }
    }

    pub fn cancel(&self, id: &str) {
        if let Ok(running) = self.running.lock()
            && let Some(flag) = running.get(id)
        {
            flag.store(true, Ordering::SeqCst);
        }
    }
}

fn key_user(provider: &str) -> Option<&'static str> {
    match provider {
        "anthropic" => Some("ai.anthropic"),
        "openai" => Some("ai.openai"),
        _ => None,
    }
}

fn entry(provider: &str) -> Result<keyring::Entry, Error> {
    let user = key_user(provider).ok_or_else(|| Error("Unknown provider".into()))?;
    keyring::Entry::new(KEYRING_SERVICE, user).map_err(|error| Error(error.to_string()))
}

pub fn read_key(provider: &str) -> Option<String> {
    entry(provider).ok()?.get_password().ok()
}

/// Keeps a key, or with none removes the one kept.
pub fn set_key(provider: &str, key: Option<&str>) -> Result<(), Error> {
    let entry = entry(provider)?;
    match key.map(str::trim).filter(|key| !key.is_empty()) {
        Some(key) => entry
            .set_password(key)
            .map_err(|error| Error(error.to_string())),
        None => {
            let _ = entry.delete_credential();
            Ok(())
        }
    }
}

pub fn status() -> Status {
    Status {
        cli: find_cli(std::env::var_os("PATH"), home()).is_some(),
        keys: ["anthropic", "openai"]
            .into_iter()
            .filter(|provider| read_key(provider).is_some())
            .collect(),
    }
}

pub fn home() -> Option<PathBuf> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from)
}

#[cfg(unix)]
fn runnable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(path).is_ok_and(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
}

#[cfg(not(unix))]
fn runnable(path: &Path) -> bool {
    path.is_file()
}

/// The person's `claude` command: on the PATH, or where its installers put it. An app
/// started from the Dock has a short PATH, so those places are looked in as well. On
/// Windows only a real program counts (`claude.exe`): a `.cmd` wrapper would need a shell.
pub fn find_cli(path: Option<OsString>, home: Option<PathBuf>) -> Option<PathBuf> {
    let name = if cfg!(windows) { "claude.exe" } else { "claude" };
    let mut dirs: Vec<PathBuf> = path
        .map(|path| std::env::split_paths(&path).collect())
        .unwrap_or_default();
    if let Some(home) = home {
        for place in [".local/bin", ".claude/local", ".claude/bin", ".npm-global/bin", ".bun/bin", ".volta/bin"] {
            dirs.push(home.join(place));
        }
    }
    if cfg!(unix) {
        dirs.push("/opt/homebrew/bin".into());
        dirs.push("/usr/local/bin".into());
    }
    dirs.into_iter()
        .filter(|dir| dir.is_absolute())
        .map(|dir| dir.join(name))
        .find(|candidate| runnable(candidate))
}

/// Where a request may go: the Claude API's one address, or an OpenAI-compatible
/// `/chat/completions` over https, over plain http only on this machine.
pub fn allowed_url(provider: &str, url: &str) -> bool {
    if provider == "anthropic" {
        return url == ANTHROPIC_URL;
    }
    if provider != "openai" {
        return false;
    }
    let Ok(parsed) = reqwest::Url::parse(url) else {
        return false;
    };
    let local = matches!(parsed.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    let scheme = parsed.scheme();
    (scheme == "https" || (scheme == "http" && local))
        && parsed.username().is_empty()
        && parsed.password().is_none()
        && parsed.query().is_none()
        && parsed.fragment().is_none()
        && parsed.path().ends_with("/chat/completions")
}

fn allowed_header(name: &str) -> bool {
    matches!(name, "content-type" | "anthropic-version")
}

/// A model's name as a command argument: never something that reads as an option.
pub fn model_name(model: &str) -> bool {
    !model.is_empty()
        && model.len() <= 100
        && !model.starts_with('-')
        && model
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_' | b':' | b'[' | b']'))
}

fn failure_of(status: u16) -> &'static str {
    match status {
        401 | 403 => "key",
        402 => "billing",
        404 => "model",
        429 => "rate",
        500.. => "busy",
        _ => "provider",
    }
}

/// The provider's own words from an error body, when it is the usual JSON.
fn detail_of(body: &[u8]) -> Option<String> {
    let value: serde_json::Value = serde_json::from_slice(body).ok()?;
    let error = value.get("error")?;
    let text = error
        .get("message")
        .and_then(|message| message.as_str())
        .or_else(|| error.as_str())?;
    Some(text.chars().take(300).collect())
}

/// Text from bytes as they arrive: a character cut by a chunk's edge waits for its rest.
struct Utf8 {
    held: Vec<u8>,
}

impl Utf8 {
    fn push(&mut self, bytes: &[u8]) -> String {
        self.held.extend_from_slice(bytes);
        let valid = match std::str::from_utf8(&self.held) {
            Ok(_) => self.held.len(),
            Err(error) => error.valid_up_to(),
        };
        let rest = self.held.split_off(valid);
        let text = String::from_utf8(std::mem::replace(&mut self.held, rest)).unwrap_or_default();
        // More than a character's worth held back is not a cut character: drop it.
        if self.held.len() > 4 {
            self.held.clear();
        }
        text
    }
}

/// One streamed request with the key from the keyring. Every outcome is an event.
pub async fn ask_http(
    ask: &Ask,
    key: Option<String>,
    timeout: Duration,
    cancelled: &AtomicBool,
    emit: &(dyn Fn(Event) + Send + Sync),
) {
    let fail = |failure: &'static str, detail: Option<String>| emit(Event::Error { failure, detail });
    if !allowed_url(&ask.provider, &ask.url) {
        return fail("address", None);
    }
    let client = match reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(20))
        // A redirect would carry the key to another host.
        .redirect(reqwest::redirect::Policy::none())
        .build()
    {
        Ok(client) => client,
        Err(error) => return fail("provider", Some(error.to_string())),
    };
    let mut request = client.post(&ask.url).body(ask.body.clone());
    for (name, value) in &ask.headers {
        if allowed_header(name) {
            request = request.header(name, value);
        }
    }
    request = match (ask.provider.as_str(), key) {
        ("anthropic", Some(key)) => request.header("x-api-key", key),
        ("anthropic", None) => return fail("key", None),
        (_, Some(key)) => request.header("authorization", format!("Bearer {key}")),
        // A local model server takes no key.
        (_, None) => request,
    };
    let deadline = Instant::now() + timeout;
    let left = |deadline: Instant| deadline.saturating_duration_since(Instant::now());
    let mut response = match tokio::time::timeout(left(deadline), request.send()).await {
        Err(_) => return fail("timeout", None),
        Ok(Err(_)) => return fail("offline", None),
        Ok(Ok(response)) => response,
    };
    let status = response.status().as_u16();
    if !(200..300).contains(&status) {
        let mut body = Vec::new();
        while body.len() < ERROR_BODY
            && let Ok(Ok(Some(chunk))) =
                tokio::time::timeout(Duration::from_secs(5), response.chunk()).await
        {
            body.extend_from_slice(&chunk);
        }
        return fail(failure_of(status), detail_of(&body));
    }
    let mut text = Utf8 { held: Vec::new() };
    loop {
        if cancelled.load(Ordering::SeqCst) {
            return;
        }
        // Short waits, so a stop is heard between two pieces of a slow answer.
        let wait = left(deadline).min(Duration::from_millis(250));
        if wait.is_zero() {
            return fail("timeout", None);
        }
        match tokio::time::timeout(wait, response.chunk()).await {
            Err(_) => continue,
            Ok(Err(_)) => return fail("offline", None),
            Ok(Ok(None)) => return,
            Ok(Ok(Some(chunk))) => {
                let piece = text.push(&chunk);
                if !piece.is_empty() {
                    emit(Event::Chunk { text: piece });
                }
            }
        }
    }
}

/// The arguments `claude` is run with: print mode, streamed, with nothing to act with.
pub fn cli_args(system: &str, model: &str) -> Vec<String> {
    let mut args: Vec<String> = [
        "-p",
        "--output-format",
        "stream-json",
        "--verbose",
        "--include-partial-messages",
        // No built-in tools, no MCP tools, no MCP servers.
        "--tools",
        "",
        "--disallowedTools",
        "mcp__*",
        "--strict-mcp-config",
        // No hooks, skills, plugins, CLAUDE.md or memory; the sign-in still works.
        "--safe-mode",
        "--no-session-persistence",
        "--max-turns",
        "1",
        "--system-prompt",
    ]
    .into_iter()
    .map(String::from)
    .collect();
    args.push(system.to_string());
    if model_name(model) {
        args.push("--model".into());
        args.push(model.to_string());
    }
    args
}

/// Runs the person's `claude` with the summary on stdin; its output lines are the events.
pub fn ask_cli(
    program: &Path,
    ask: &Ask,
    timeout: Duration,
    cancelled: &AtomicBool,
    emit: &(dyn Fn(Event) + Send + Sync),
) {
    let fail = |failure: &'static str, detail: Option<String>| emit(Event::Error { failure, detail });
    // An empty folder of its own: no project's settings or files are in reach. One per
    // run: a folder shared by the process was removed by the run that ended first while
    // another was starting or still running in it (the command then failed to start, or
    // its shell could not read where it was).
    static RUNS: AtomicU64 = AtomicU64::new(0);
    let run = RUNS.fetch_add(1, Ordering::Relaxed);
    let folder = std::env::temp_dir().join(format!("cubehaus-ask-{}-{run}", std::process::id()));
    let _ = std::fs::create_dir_all(&folder);
    let mut command = Command::new(program);
    command
        .args(cli_args(&ask.system, &ask.model))
        .current_dir(&folder)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // No console window flashes up.
        command.creation_flags(0x0800_0000);
    }
    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(error) => return fail("cli", Some(error.to_string())),
    };
    let (Some(mut stdin), Some(stdout), Some(mut stderr)) =
        (child.stdin.take(), child.stdout.take(), child.stderr.take())
    else {
        let _ = child.kill();
        return fail("cli", None);
    };
    let body = ask.body.clone();
    let writer = std::thread::spawn(move || {
        let _ = stdin.write_all(body.as_bytes());
    });
    let errors = std::thread::spawn(move || {
        let mut text = String::new();
        let _ = (&mut stderr).take(ERROR_BODY as u64).read_to_string(&mut text);
        text
    });
    let child = Arc::new(Mutex::new(child));
    let done = Arc::new(AtomicBool::new(false));
    let timed_out = Arc::new(AtomicBool::new(false));
    std::thread::scope(|scope| {
        // The watch: the command is killed when its time is up or the person stops it.
        scope.spawn(|| {
            let deadline = Instant::now() + timeout;
            while !done.load(Ordering::SeqCst) {
                let late = Instant::now() >= deadline;
                if late || cancelled.load(Ordering::SeqCst) {
                    timed_out.store(late, Ordering::SeqCst);
                    if let Ok(mut child) = child.lock() {
                        let _ = child.kill();
                    }
                    break;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
        });
        let mut lines = 0usize;
        for line in BufReader::new(stdout).lines() {
            let Ok(line) = line else { break };
            lines += 1;
            emit(Event::Chunk { text: format!("{line}\n") });
        }
        done.store(true, Ordering::SeqCst);
        let _ = writer.join();
        let status = child.lock().ok().and_then(|mut child| child.wait().ok());
        let said = errors.join().unwrap_or_default();
        if cancelled.load(Ordering::SeqCst) {
            return;
        }
        if timed_out.load(Ordering::SeqCst) {
            return fail("timeout", None);
        }
        // A failure inside a run is its result line; one before it (an option this
        // version does not know, no sign-in) is on stderr.
        if !status.is_some_and(|status| status.success()) && lines == 0 {
            let first = said.lines().find(|line| !line.trim().is_empty());
            fail("cli", first.map(|line| line.chars().take(300).collect()));
        }
    });
    let _ = std::fs::remove_dir(&folder);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;

    fn ask(provider: &str, url: &str) -> Ask {
        Ask {
            id: "1".into(),
            provider: provider.into(),
            url: url.into(),
            headers: HashMap::from([
                ("content-type".to_string(), "application/json".to_string()),
                ("x-evil".to_string(), "1".to_string()),
            ]),
            body: "{\"q\":1}".into(),
            system: "Answer from the summary.".into(),
            model: "claude-opus-5-5".into(),
        }
    }

    fn collect(run: impl FnOnce(&(dyn Fn(Event) + Send + Sync))) -> Vec<Event> {
        let events = Mutex::new(Vec::new());
        run(&|event| events.lock().unwrap().push(event));
        events.into_inner().unwrap()
    }

    #[test]
    fn requests_go_only_where_they_may() {
        assert!(allowed_url("anthropic", "https://api.anthropic.com/v1/messages"));
        assert!(!allowed_url("anthropic", "https://api.anthropic.com.evil.test/v1/messages"));
        assert!(!allowed_url("anthropic", "https://example.test/v1/messages"));
        assert!(allowed_url("openai", "https://api.openai.com/v1/chat/completions"));
        assert!(allowed_url("openai", "http://localhost:11434/v1/chat/completions"));
        assert!(allowed_url("openai", "http://127.0.0.1:8080/v1/chat/completions"));
        assert!(!allowed_url("openai", "http://example.test/v1/chat/completions"));
        assert!(!allowed_url("openai", "https://user:pw@example.test/v1/chat/completions"));
        assert!(!allowed_url("openai", "https://example.test/v1/other"));
        assert!(!allowed_url("openai", "file:///etc/passwd"));
        assert!(!allowed_url("claude-cli", "https://api.anthropic.com/v1/messages"));
    }

    #[test]
    fn the_command_gets_no_tools_and_no_option_from_a_model_name() {
        let args = cli_args("system", "claude-opus-5-5");
        let at = args.iter().position(|arg| arg == "--tools").unwrap();
        assert_eq!(args[at + 1], "");
        assert!(args.contains(&"--safe-mode".to_string()));
        assert!(args.contains(&"--strict-mcp-config".to_string()));
        assert_eq!(args[args.len() - 2..], ["--model", "claude-opus-5-5"]);
        // A name that reads as an option, or holds a space, is left out.
        for bad in ["--dangerously-skip-permissions", "a b", "", "x;rm"] {
            assert!(!cli_args("system", bad).contains(&"--model".to_string()), "{bad}");
        }
    }

    #[test]
    fn text_cut_by_a_chunk_waits_for_its_rest() {
        let mut text = Utf8 { held: Vec::new() };
        let bytes = "сб".as_bytes();
        assert_eq!(text.push(&bytes[..3]), "с");
        assert_eq!(text.push(&bytes[3..]), "б");
    }

    /// One answer from a made-up provider on this machine: the request it got, back.
    fn serve(status: &'static str, chunks: Vec<&'static str>) -> (String, std::thread::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let handle = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut got = Vec::new();
            let mut buffer = [0u8; 4096];
            // Headers, then a body of the length they give.
            loop {
                let n = stream.read(&mut buffer).unwrap();
                got.extend_from_slice(&buffer[..n]);
                let text = String::from_utf8_lossy(&got).to_string();
                if let Some(end) = text.find("\r\n\r\n") {
                    let length = text
                        .lines()
                        .find_map(|line| line.to_ascii_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse::<usize>().unwrap()))
                        .unwrap_or(0);
                    if got.len() >= end + 4 + length {
                        break;
                    }
                }
                if n == 0 {
                    break;
                }
            }
            write!(stream, "HTTP/1.1 {status}\r\ncontent-type: text/event-stream\r\nconnection: close\r\n\r\n").unwrap();
            for chunk in chunks {
                stream.write_all(chunk.as_bytes()).unwrap();
                stream.flush().unwrap();
                std::thread::sleep(Duration::from_millis(20));
            }
            String::from_utf8_lossy(&got).to_string()
        });
        (format!("http://127.0.0.1:{port}/v1/chat/completions"), handle)
    }

    #[test]
    fn a_streamed_answer_arrives_in_pieces_with_the_key_added_here() {
        let (url, server) = serve(
            "200 OK",
            vec!["data: {\"choices\":[{\"delta\":{\"content\":\"13\"}}]}\n\n", "data: [DONE]\n\n"],
        );
        let ask = ask("openai", &url);
        let events = collect(|emit| {
            tauri::async_runtime::block_on(ask_http(
                &ask,
                Some("sk-test-not-a-real-key".into()),
                Duration::from_secs(10),
                &AtomicBool::new(false),
                emit,
            ))
        });
        let got = server.join().unwrap().to_ascii_lowercase();
        assert!(got.contains("authorization: bearer sk-test-not-a-real-key"));
        assert!(got.contains("content-type: application/json"));
        // Only the headers a request needs cross from the page.
        assert!(!got.contains("x-evil"));
        let text: String = events
            .iter()
            .map(|event| match event {
                Event::Chunk { text } => text.as_str(),
                _ => "",
            })
            .collect();
        assert!(text.contains("\"content\":\"13\""));
        assert!(text.contains("[DONE]"));
        assert!(events.iter().all(|event| matches!(event, Event::Chunk { .. })));
    }

    #[test]
    fn a_refused_key_and_a_wrong_address_are_said_plainly() {
        let (url, server) = serve(
            "401 Unauthorized",
            vec!["{\"error\":{\"message\":\"Incorrect API key provided\"}}"],
        );
        let events = collect(|emit| {
            tauri::async_runtime::block_on(ask_http(
                &ask("openai", &url),
                Some("sk-test".into()),
                Duration::from_secs(10),
                &AtomicBool::new(false),
                emit,
            ))
        });
        server.join().unwrap();
        assert_eq!(
            events,
            [Event::Error { failure: "key", detail: Some("Incorrect API key provided".into()) }]
        );
        let events = collect(|emit| {
            tauri::async_runtime::block_on(ask_http(
                &ask("openai", "http://example.test/v1/chat/completions"),
                Some("sk-test".into()),
                Duration::from_secs(10),
                &AtomicBool::new(false),
                emit,
            ))
        });
        assert_eq!(events, [Event::Error { failure: "address", detail: None }]);
        // The Claude API without a key never leaves the machine.
        let events = collect(|emit| {
            tauri::async_runtime::block_on(ask_http(
                &ask("anthropic", ANTHROPIC_URL),
                None,
                Duration::from_secs(10),
                &AtomicBool::new(false),
                emit,
            ))
        });
        assert_eq!(events, [Event::Error { failure: "key", detail: None }]);
    }

    #[cfg(unix)]
    mod cli {
        use super::*;
        use std::os::unix::fs::PermissionsExt;

        fn folder(name: &str) -> PathBuf {
            let dir = std::env::temp_dir().join(format!("cubehaus-ai-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            dir
        }

        /// A stand-in for `claude` on the PATH: a script of our own, never the real one.
        fn fake(dir: &Path, script: &str) -> PathBuf {
            let path = dir.join("claude");
            std::fs::write(&path, format!("#!/bin/sh\n{script}\n")).unwrap();
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
            path
        }

        #[test]
        fn the_command_is_found_on_the_path_and_where_installers_put_it() {
            let dir = folder("find");
            assert_eq!(find_cli(Some(dir.clone().into()), None).filter(|found| found.starts_with(&dir)), None);
            // A file that cannot be run is not the command.
            std::fs::write(dir.join("claude"), "").unwrap();
            assert_eq!(find_cli(Some(dir.clone().into()), None).filter(|found| found.starts_with(&dir)), None);
            let made = fake(&dir, "true");
            assert_eq!(find_cli(Some(dir.clone().into()), None), Some(made));
            let home = folder("home");
            std::fs::create_dir_all(home.join(".local/bin")).unwrap();
            let local = fake(&home.join(".local/bin"), "true");
            assert_eq!(find_cli(Some(OsString::new()), Some(home)), Some(local));
        }

        #[test]
        fn the_command_gets_the_summary_on_stdin_and_its_lines_come_back() {
            let dir = folder("run");
            let seen = dir.join("seen");
            let program = fake(
                &dir,
                &format!(
                    "printf '%s\\n' \"$@\" > '{0}.args'\ncat > '{0}.stdin'\npwd > '{0}.cwd'\necho '{{\"type\":\"stream_event\",\"event\":{{\"type\":\"content_block_delta\",\"delta\":{{\"type\":\"text_delta\",\"text\":\"Evenings.\"}}}}}}'\necho '{{\"type\":\"result\",\"is_error\":false,\"result\":\"Evenings.\"}}'",
                    seen.display()
                ),
            );
            let mut asked = ask("claude-cli", "");
            asked.body = "Question: when?\n\nSummary".into();
            let events = collect(|emit| {
                ask_cli(&program, &asked, Duration::from_secs(10), &AtomicBool::new(false), emit)
            });
            assert_eq!(events.len(), 2, "{events:?}");
            assert!(matches!(&events[0], Event::Chunk { text } if text.contains("Evenings.")));
            let read = |suffix: &str| std::fs::read_to_string(format!("{}.{suffix}", seen.display())).unwrap();
            assert_eq!(read("stdin"), "Question: when?\n\nSummary");
            let args = read("args");
            assert!(args.starts_with("-p\n--output-format\nstream-json\n"));
            assert!(args.contains("--tools\n\n--disallowedTools\nmcp__*\n"));
            assert!(args.contains("--system-prompt\nAnswer from the summary.\n"));
            // Run in a folder of its own, not in anyone's project.
            let cwd = read("cwd");
            assert!(cwd.contains("cubehaus-ask-"), "{cwd:?}");
        }

        #[test]
        fn runs_at_the_same_time_each_have_a_folder_of_their_own() {
            let dir = folder("together");
            // Each run says where it is, waits for the other to start, and says it again.
            let program = fake(&dir, "cat > /dev/null\npwd\nsleep 0.3\npwd");
            let runs: Vec<Vec<Event>> = std::thread::scope(|scope| {
                let started: Vec<_> = (0..4)
                    .map(|_| {
                        scope.spawn(|| {
                            collect(|emit| {
                                ask_cli(&program, &ask("claude-cli", ""), Duration::from_secs(10), &AtomicBool::new(false), emit)
                            })
                        })
                    })
                    .collect();
                started.into_iter().map(|run| run.join().unwrap()).collect()
            });
            let mut folders = Vec::new();
            for events in &runs {
                let lines: Vec<&str> = events
                    .iter()
                    .filter_map(|event| match event {
                        Event::Chunk { text } => Some(text.trim()),
                        _ => None,
                    })
                    .collect();
                assert_eq!(lines.len(), 2, "{events:?}");
                assert_eq!(lines[0], lines[1]);
                assert!(lines[0].contains("cubehaus-ask-"), "{lines:?}");
                folders.push(lines[0].to_string());
            }
            folders.sort();
            folders.dedup();
            assert_eq!(folders.len(), 4);
            // Each folder is gone once its run is over.
            assert!(folders.iter().all(|folder| !Path::new(folder).exists()));
        }

        #[test]
        fn a_command_that_hangs_is_killed_and_one_that_fails_says_why() {
            let dir = folder("slow");
            let program = fake(&dir, "exec sleep 30");
            let started = Instant::now();
            let events = collect(|emit| {
                ask_cli(&program, &ask("claude-cli", ""), Duration::from_millis(300), &AtomicBool::new(false), emit)
            });
            assert!(started.elapsed() < Duration::from_secs(5));
            assert_eq!(events, [Event::Error { failure: "timeout", detail: None }]);

            let program = fake(&dir, "cat > /dev/null\necho \"error: unknown option '--safe-mode'\" >&2\nexit 1");
            let events = collect(|emit| {
                ask_cli(&program, &ask("claude-cli", ""), Duration::from_secs(10), &AtomicBool::new(false), emit)
            });
            assert_eq!(
                events,
                [Event::Error { failure: "cli", detail: Some("error: unknown option '--safe-mode'".into()) }]
            );

            // Stopped by the person: killed, and nothing more is said.
            let program = fake(&dir, "exec sleep 30");
            let stop = AtomicBool::new(true);
            let events = collect(|emit| {
                ask_cli(&program, &ask("claude-cli", ""), Duration::from_secs(10), &stop, emit)
            });
            assert_eq!(events, []);
        }
    }
}
