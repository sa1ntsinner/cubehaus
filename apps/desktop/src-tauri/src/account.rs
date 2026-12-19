// The account's native half on the desktop (apps/web/src/account/transport.ts). The page
// runs on the app's own origin, so it never talks to cubehaus.app itself: its account
// requests come here, go out with the session's bearer token from the OS keyring
// (Keychain, Credential Manager, Secret Service), and a new token in an answer is taken
// out and kept before the page sees the answer. No cookie is kept or sent.
//
// A provider or a passkey signs in in the system's browser: the app sends the hash of a
// secret it keeps, the browser comes back through `cubehaus://auth` with a one-time code,
// and only that secret turns the code into a session.

use crate::database::Error;
use crate::words::Text;
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tokio::sync::oneshot;

const SITE: &str = "https://cubehaus.app";
const KEYRING_SERVICE: &str = "app.cubehaus.desktop";
const KEYRING_USER: &str = "cubehaus.app";
/// How long the app waits for the browser before it gives up.
const BROWSER_WAIT: Duration = Duration::from_secs(10 * 60);
/// How long the secret of a sign-in waits for its provider to be linked.
const PENDING: Duration = Duration::from_secs(15 * 60);

/// Answers that carry a new session token.
const TOKEN_PATHS: [&str; 3] = ["/api/auth/login", "/api/auth/handoff", "/api/auth/apple/native"];
/// Answers after which the session is gone.
const END_PATHS: [&str; 2] = ["/api/auth/logout", "/api/auth/delete"];
/// Requests that may name a provider waiting to be linked.
/// The anonymous usage counts (apps/web/server/usage.ts): sent without the session token.
const USAGE_PATH: &str = "/api/usage";
const PENDING_PATHS: [&str; 3] = ["/api/auth/login", "/api/auth/pending", "/api/auth/handoff"];

struct Waiting {
    verifier: String,
    done: oneshot::Sender<String>,
}

#[derive(Default)]
pub struct Account {
    waiting: Mutex<Option<Waiting>>,
    pending: Mutex<Option<(String, Instant)>>,
}

#[derive(Debug, Deserialize)]
pub struct Ask {
    method: String,
    path: String,
    body: Option<String>,
    #[serde(rename = "type")]
    kind: Option<String>,
    encoding: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Answer {
    status: u16,
    body: String,
    #[serde(rename = "type")]
    kind: Option<String>,
}

fn lower_word(text: &str) -> bool {
    !text.is_empty() && text.bytes().all(|byte| byte.is_ascii_lowercase())
}

/// Only the account's own endpoints, on the site's own host.
pub fn allowed(path: &str) -> bool {
    if path == "/api/wca/records"
        || path == "/api/sync/push"
        || path == "/api/sync/pull"
        || path == "/api/rooms"
        || path == USAGE_PATH
    {
        return true;
    }
    if let Some(cursor) = path.strip_prefix("/api/sync/pull?cursor=") {
        return !cursor.is_empty() && cursor.len() <= 16 && cursor.bytes().all(|b| b.is_ascii_digit());
    }
    // The profile: its own actions, another profile by its handle, a photo by its id.
    if let Some(rest) = path.strip_prefix("/api/social/") {
        if let Some(handle) = rest.strip_prefix("user?h=") {
            return (3..=20).contains(&handle.len())
                && handle
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_');
        }
        // A photo by its id, or one of the account's own pictures to choose from.
        if let Some(id) = rest.strip_prefix("photo/").or_else(|| rest.strip_prefix("myphoto?id=")) {
            return id.len() == 32
                && id.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
        }
        return lower_word(rest);
    }
    match path.strip_prefix("/api/auth/") {
        Some(rest) => {
            let mut parts = rest.split('/');
            let first = parts.next().unwrap_or("");
            let second = parts.next();
            parts.next().is_none() && lower_word(first) && second.is_none_or(lower_word)
        }
        None => false,
    }
}

fn entry() -> Result<keyring::Entry, Error> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).map_err(|error| Error(error.to_string()))
}

fn read_token() -> Option<String> {
    entry().ok()?.get_password().ok()
}

fn write_token(token: &str) -> Result<(), Error> {
    entry()?
        .set_password(token)
        .map_err(|error| Error(error.to_string()))
}

pub fn forget() {
    if let Ok(entry) = entry() {
        let _ = entry.delete_credential();
    }
}

fn token_like(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// A new token in an answer is kept and taken out; the rest goes to the page.
fn keep_token(body: &[u8]) -> Result<Vec<u8>, Error> {
    let Ok(serde_json::Value::Object(mut object)) = serde_json::from_slice(body) else {
        return Ok(body.to_vec());
    };
    let Some(serde_json::Value::String(token)) = object.get("token") else {
        return Ok(body.to_vec());
    };
    if !token_like(token) {
        return Ok(body.to_vec());
    }
    write_token(token)?;
    object.remove("token");
    serde_json::to_vec(&object).map_err(|error| Error(error.to_string()))
}

fn client() -> Result<reqwest::Client, Error> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .connect_timeout(Duration::from_secs(20))
        .build()
        .map_err(|error| Error(error.to_string()))
}

impl Account {
    fn held_pending(&self) -> Option<String> {
        let slot = self.pending.lock().ok()?;
        slot.as_ref()
            .filter(|(_, until)| *until > Instant::now())
            .map(|(secret, _)| secret.clone())
    }

    pub async fn request(&self, ask: Ask) -> Result<Answer, Error> {
        if !matches!(ask.method.as_str(), "GET" | "POST")
            || (ask.path == "/api/rooms" && ask.method != "POST")
            || !allowed(&ask.path)
        {
            return Err(Error("Not an account request".into()));
        }
        let url = format!("{SITE}{}", ask.path);
        let route = ask.path.split('?').next().unwrap_or("").to_string();
        let client = client()?;
        let mut request = if ask.method == "POST" {
            client.post(&url)
        } else {
            client.get(&url)
        };
        request = request.header("Accept", "application/json");
        // The usage counts are anonymous: they never carry the account's token.
        if route != USAGE_PATH
            && let Some(token) = read_token()
        {
            request = request.header("Authorization", format!("Bearer {token}"));
        }
        if PENDING_PATHS.contains(&route.as_str())
            && let Some(secret) = self.held_pending()
        {
            request = request.header("X-Cubehaus-Pending", secret);
        }
        if let Some(kind) = &ask.kind {
            request = request.header("Content-Type", kind);
        }
        if let Some(encoding) = &ask.encoding {
            request = request.header("Content-Encoding", encoding);
        }
        if let Some(body) = &ask.body {
            let bytes = STANDARD
                .decode(body)
                .map_err(|_| Error("The body is not base64".into()))?;
            request = request.body(bytes);
        }
        let response = request
            .send()
            .await
            .map_err(|_| Error("network".into()))?;
        let status = response.status().as_u16();
        let kind = response
            .headers()
            .get("content-type")
            .and_then(|value| value.to_str().ok())
            .map(str::to_string);
        let mut body = response
            .bytes()
            .await
            .map_err(|_| Error("network".into()))?
            .to_vec();
        if (200..300).contains(&status) {
            if TOKEN_PATHS.contains(&route.as_str()) {
                body = keep_token(&body)?;
                if let Ok(mut slot) = self.pending.lock() {
                    slot.take();
                }
            }
            if END_PATHS.contains(&route.as_str()) {
                forget();
            }
        }
        Ok(Answer {
            status,
            body: STANDARD.encode(body),
            kind,
        })
    }

    async fn post_json(&self, path: &str, value: serde_json::Value) -> Result<(u16, serde_json::Value), Error> {
        let answer = self
            .request(Ask {
                method: "POST".into(),
                path: path.into(),
                body: Some(STANDARD.encode(value.to_string())),
                kind: Some("application/json".into()),
                encoding: None,
            })
            .await?;
        let bytes = STANDARD
            .decode(answer.body)
            .map_err(|error| Error(error.to_string()))?;
        Ok((
            answer.status,
            serde_json::from_slice(&bytes).unwrap_or(serde_json::Value::Null),
        ))
    }

    /// Starts a sign-in in the system browser; the address to open, and the wait for it.
    pub async fn start_browser(
        &self,
        provider: &str,
        link: bool,
        device: Option<String>,
        name: &str,
    ) -> Result<Result<(String, oneshot::Receiver<String>), String>, Error> {
        let verifier = secret()?;
        let mut start = serde_json::json!({
            "provider": provider,
            "challenge": sha256_hex(&verifier),
            "name": name,
        });
        if link {
            start["link"] = true.into();
        } else if let Some(device) = device {
            start["device"] = device.into();
        }
        let (status, answer) = self.post_json("/api/auth/native", start).await?;
        let url = answer["url"].as_str().unwrap_or("");
        if status != 200 || !url.starts_with(&format!("{SITE}/api/auth/browser?hop=")) {
            return Ok(Err(if status == 503 { "unavailable" } else { "failed" }.into()));
        }
        let (done, wait) = oneshot::channel();
        let previous = self
            .waiting
            .lock()
            .map_err(|_| Error(Text::SignInUnavailable.into()))?
            .replace(Waiting { verifier, done });
        if let Some(previous) = previous {
            let _ = previous.done.send("cancelled".into());
        }
        Ok(Ok((url.to_string(), wait)))
    }

    /// `cubehaus://auth?result=…&code=…`: finishes the sign-in that waits for it.
    pub async fn returned(&self, url: &str) {
        let Some(query) = url.strip_prefix("cubehaus://auth?") else {
            return;
        };
        let Some(waiting) = self.waiting.lock().ok().and_then(|mut slot| slot.take()) else {
            return;
        };
        let mut result = "failed".to_string();
        let mut code = None;
        for pair in query.split('&') {
            match pair.split_once('=') {
                Some(("result", value)) if lower_word(value) && value.len() <= 16 => {
                    result = value.to_string();
                }
                Some(("code", value)) if token_like(value) => code = Some(value.to_string()),
                _ => {}
            }
        }
        if result == "confirm"
            && let Ok(mut slot) = self.pending.lock()
        {
            *slot = Some((waiting.verifier.clone(), Instant::now() + PENDING));
        }
        if result == "ok" {
            result = match code {
                Some(code) => match self
                    .post_json(
                        "/api/auth/handoff",
                        serde_json::json!({ "code": code, "verifier": waiting.verifier }),
                    )
                    .await
                {
                    Ok((200, answer)) if answer["linked"].is_string() => "linked".into(),
                    Ok((200, _)) => "ok".into(),
                    _ => "failed".into(),
                },
                None => "failed".into(),
            };
        }
        let _ = waiting.done.send(result);
    }

    pub fn forget(&self) {
        forget();
        if let Ok(mut slot) = self.pending.lock() {
            slot.take();
        }
    }
}

/// Waits for the browser to come back, at most BROWSER_WAIT.
pub async fn wait(receiver: oneshot::Receiver<String>) -> String {
    match tokio::time::timeout(BROWSER_WAIT, receiver).await {
        Ok(Ok(result)) => result,
        _ => "cancelled".into(),
    }
}

fn secret() -> Result<String, Error> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|error| Error(error.to_string()))?;
    Ok(hex(&bytes))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

pub fn sha256_hex(text: &str) -> String {
    hex(&Sha256::digest(text.as_bytes()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_account_paths_leave_the_app() {
        for path in [
            "/api/auth/login",
            "/api/auth/passkey/remove",
            "/api/sync/push",
            "/api/sync/pull?cursor=42",
            "/api/wca/records",
            "/api/usage",
            "/api/rooms",
            "/api/social/me",
            "/api/social/photo",
            "/api/social/user?h=ann_lee9",
            "/api/social/photo/0123456789abcdef0123456789abcdef",
            "/api/social/myphoto",
            "/api/social/myphoto?id=0123456789abcdef0123456789abcdef",
        ] {
            assert!(allowed(path), "{path}");
        }
        for path in [
            "/api/social/user?h=Ann",
            "/api/social/user?h=ann&x=1",
            "/api/social/photo/../me",
            "/api/social/myphoto?id=../me",
            "/api/social/myphoto?id=0123456789abcdef0123456789abcdef&x=1",
            "/api/rooms/other",
            "/api/rooms?key=x",
            "/api/social/me/x",
            "/api/admin/profile",
            "/api/usage?x=1",
            "/api/usage/x",
            "/api/pad/x",
            "/api/auth/../pad",
            "/api/auth/a/b/c",
            "/api/sync/pull?cursor=1&x=2",
            "https://evil.example/api/auth/login",
            "/api/auth/Login",
            "/",
        ] {
            assert!(!allowed(path), "{path}");
        }
    }

    #[test]
    fn hashes_the_secret_as_the_server_does() {
        assert_eq!(
            sha256_hex("abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn keeps_only_token_shaped_values() {
        let body = br#"{"linked":"github"}"#;
        assert_eq!(keep_token(body).unwrap(), body.to_vec());
        let odd = br#"{"token":"not-a-token"}"#;
        assert_eq!(keep_token(odd).unwrap(), odd.to_vec());
    }
}
