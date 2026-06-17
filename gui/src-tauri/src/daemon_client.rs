// Persistent client for the vault daemon socket (Phase 4 §6B).
//
// Speaks the newline-delimited JSON protocol from src/vault/daemonServer.ts: one
// request line, one response line, matched by id. v1 is strictly
// request→await→response (no pipelining), so a single connection guarded by a
// Mutex (in daemon_lifecycle) is all we need.
//
// std-only: a Unix domain socket on macOS/Linux, and on Windows the named pipe is
// opened as a file (a Node/libuv byte pipe accepts a CreateFile client). No extra
// crates, no socket-library API churn.

use std::io::{BufRead, BufReader, Read, Write};
use serde_json::{json, Value};

trait Duplex: Read + Write + Send {}
impl<T: Read + Write + Send> Duplex for T {}

pub struct DaemonClient {
    reader: BufReader<Box<dyn Duplex>>,
    next_id: u64,
}

impl DaemonClient {
    pub fn connect(socket_path: &str) -> Result<Self, String> {
        let stream = open_stream(socket_path)
            .map_err(|e| format!("could not connect to the vault daemon socket: {e}"))?;
        Ok(Self {
            reader: BufReader::new(stream),
            next_id: 0,
        })
    }

    /// Send one request and return its `result` (or the daemon's error message).
    pub fn request(&mut self, op: &str, payload: Value) -> Result<Value, String> {
        self.next_id += 1;
        let id = format!("g{}", self.next_id);
        let line = serde_json::to_string(&json!({ "id": id, "op": op, "payload": payload }))
            .map_err(|e| e.to_string())?;

        {
            let s = self.reader.get_mut();
            s.write_all(line.as_bytes()).map_err(|e| format!("daemon write failed: {e}"))?;
            s.write_all(b"\n").map_err(|e| format!("daemon write failed: {e}"))?;
            s.flush().map_err(|e| format!("daemon flush failed: {e}"))?;
        }

        let mut resp_line = String::new();
        let n = self
            .reader
            .read_line(&mut resp_line)
            .map_err(|e| format!("daemon read failed: {e}"))?;
        if n == 0 {
            return Err("the vault daemon closed the connection".into());
        }
        let resp: Value = serde_json::from_str(resp_line.trim())
            .map_err(|e| format!("malformed daemon response: {e}"))?;

        if resp.get("ok").and_then(Value::as_bool).unwrap_or(false) {
            Ok(resp.get("result").cloned().unwrap_or(Value::Null))
        } else {
            let msg = resp
                .get("error")
                .and_then(|e| e.get("message"))
                .and_then(Value::as_str)
                .unwrap_or("vault daemon error")
                .to_string();
            Err(msg)
        }
    }
}

fn open_stream(path: &str) -> std::io::Result<Box<dyn Duplex>> {
    #[cfg(windows)]
    {
        use std::fs::OpenOptions;
        let f = OpenOptions::new().read(true).write(true).open(path)?;
        Ok(Box::new(f))
    }
    #[cfg(unix)]
    {
        use std::os::unix::net::UnixStream;
        Ok(Box::new(UnixStream::connect(path)?))
    }
}
