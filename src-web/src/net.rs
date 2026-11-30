//! HTTP listener limits: a cap on concurrent connections, a deadline for receiving request headers
//! and an idle timeout between requests. Plain HTTP/1.1 only sees these limits (TLS terminates at the
//! ingress); cleartext HTTP/2 connections are recognized by their preface and only count against the cap.

use axum::{
    extract::connect_info::Connected,
    serve::{IncomingStream, Listener},
};
use std::{
    future::Future,
    io,
    net::SocketAddr,
    pin::Pin,
    sync::Arc,
    task::{Context, Poll},
    time::Duration,
};
use tokio::{
    io::{AsyncRead, AsyncWrite, ReadBuf},
    net::{TcpListener, TcpStream},
    sync::{OwnedSemaphorePermit, Semaphore},
    time::{Instant, Sleep},
};

/// Time allowed from a request's first byte to the end of its headers.
const HEADER_TIMEOUT: Duration = Duration::from_secs(15);
/// A connection without a request in progress closes after this long.
const IDLE_TIMEOUT: Duration = Duration::from_secs(120);
/// Request heads are smaller; past this many bytes the request is a body upload in progress.
const HEAD_BYTES: usize = 16 * 1024;

/// The socket peer of a connection (proxy headers are interpreted separately).
#[derive(Clone, Copy, Debug)]
pub struct Peer(pub SocketAddr);

impl Connected<IncomingStream<'_, LimitedListener>> for Peer {
    fn connect_info(stream: IncomingStream<'_, LimitedListener>) -> Self {
        *stream.remote_addr()
    }
}

pub struct LimitedListener {
    inner: TcpListener,
    permits: Arc<Semaphore>,
}

impl LimitedListener {
    pub fn new(inner: TcpListener, max_connections: usize) -> Self {
        LimitedListener {
            inner,
            permits: Arc::new(Semaphore::new(max_connections)),
        }
    }
}

impl Listener for LimitedListener {
    type Io = GuardedIo;
    type Addr = Peer;

    async fn accept(&mut self) -> (GuardedIo, Peer) {
        // At the cap, wait for a connection to close before accepting another one.
        let permit = self
            .permits
            .clone()
            .acquire_owned()
            .await
            .expect("the connection semaphore is never closed");
        loop {
            match self.inner.accept().await {
                Ok((stream, addr)) => {
                    let _ = stream.set_nodelay(true);
                    return (GuardedIo::new(stream, permit), Peer(addr));
                }
                Err(error) => {
                    // Per-connection failures (reset before accept) are not listener failures.
                    if !matches!(
                        error.kind(),
                        io::ErrorKind::ConnectionAborted
                            | io::ErrorKind::ConnectionReset
                            | io::ErrorKind::ConnectionRefused
                    ) {
                        eprintln!("DataTrip web accept error: {error}");
                        tokio::time::sleep(Duration::from_secs(1)).await;
                    }
                }
            }
        }
    }

    fn local_addr(&self) -> io::Result<Peer> {
        self.inner.local_addr().map(Peer)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Phase {
    /// Before the first byte of the next request (idle timeout).
    Idle { first: bool },
    /// Receiving a request head; `matched` counts the bytes of "\r\n\r\n" seen (header timeout).
    Head { matched: u8, bytes: usize },
    /// Head received: body and response may take as long as the handler allows.
    Busy,
    /// Cleartext HTTP/2: framing is not inspected.
    Off,
}

/// Advances the phase over received bytes.
fn on_read(phase: Phase, data: &[u8]) -> Phase {
    if data.is_empty() {
        return phase;
    }
    let (matched, bytes) = match phase {
        Phase::Idle { first: true } if data.starts_with(b"PRI * HTTP/2") => return Phase::Off,
        Phase::Idle { .. } => (0, 0),
        Phase::Head { matched, bytes } => (matched, bytes),
        Phase::Busy | Phase::Off => return phase,
    };
    let mut state = matched;
    for byte in data {
        state = match (state, *byte) {
            (0 | 2, b'\r') => state + 1,
            (1 | 3, b'\n') => state + 1,
            (_, b'\r') => 1,
            _ => 0,
        };
        if state == 4 {
            return Phase::Busy;
        }
    }
    let bytes = bytes.saturating_add(data.len());
    if bytes >= HEAD_BYTES {
        Phase::Busy
    } else {
        Phase::Head {
            matched: state,
            bytes,
        }
    }
}

pub struct GuardedIo {
    stream: TcpStream,
    _permit: OwnedSemaphorePermit,
    phase: Phase,
    timer: Pin<Box<Sleep>>,
}

impl GuardedIo {
    fn new(stream: TcpStream, permit: OwnedSemaphorePermit) -> Self {
        GuardedIo {
            stream,
            _permit: permit,
            phase: Phase::Idle { first: true },
            timer: Box::pin(tokio::time::sleep(IDLE_TIMEOUT)),
        }
    }

    fn set_phase(&mut self, phase: Phase) {
        let deadline = match (self.phase, phase) {
            (Phase::Idle { .. }, Phase::Head { .. }) => Some(HEADER_TIMEOUT),
            (Phase::Head { .. } | Phase::Busy, Phase::Idle { .. }) => Some(IDLE_TIMEOUT),
            _ => None,
        };
        if let Some(after) = deadline {
            self.timer.as_mut().reset(Instant::now() + after);
        }
        self.phase = phase;
    }

    fn wrote(&mut self, written: usize) {
        if written > 0 && !matches!(self.phase, Phase::Off | Phase::Idle { .. }) {
            self.set_phase(Phase::Idle { first: false });
        } else if written > 0 && matches!(self.phase, Phase::Idle { .. }) {
            // Responses that stream (downloads, events) keep the connection alive.
            self.timer.as_mut().reset(Instant::now() + IDLE_TIMEOUT);
        }
    }
}

impl AsyncRead for GuardedIo {
    fn poll_read(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        let this = &mut *self;
        let before = buf.filled().len();
        match Pin::new(&mut this.stream).poll_read(cx, buf) {
            Poll::Ready(Ok(())) => {
                let phase = on_read(this.phase, &buf.filled()[before..]);
                this.set_phase(phase);
                Poll::Ready(Ok(()))
            }
            Poll::Ready(Err(error)) => Poll::Ready(Err(error)),
            Poll::Pending => {
                let timed = matches!(this.phase, Phase::Idle { .. } | Phase::Head { .. });
                if timed && this.timer.as_mut().poll(cx).is_ready() {
                    return Poll::Ready(Err(io::Error::new(
                        io::ErrorKind::TimedOut,
                        "HTTP request header or idle timeout",
                    )));
                }
                Poll::Pending
            }
        }
    }
}

impl AsyncWrite for GuardedIo {
    fn poll_write(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        data: &[u8],
    ) -> Poll<io::Result<usize>> {
        let this = &mut *self;
        let result = Pin::new(&mut this.stream).poll_write(cx, data);
        if let Poll::Ready(Ok(written)) = result {
            this.wrote(written);
        }
        result
    }

    fn poll_write_vectored(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        data: &[io::IoSlice<'_>],
    ) -> Poll<io::Result<usize>> {
        let this = &mut *self;
        let result = Pin::new(&mut this.stream).poll_write_vectored(cx, data);
        if let Poll::Ready(Ok(written)) = result {
            this.wrote(written);
        }
        result
    }

    fn is_write_vectored(&self) -> bool {
        self.stream.is_write_vectored()
    }

    fn poll_flush(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.stream).poll_flush(cx)
    }

    fn poll_shutdown(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.stream).poll_shutdown(cx)
    }
}

#[cfg(test)]
mod tests {
    use super::{on_read, Phase, HEAD_BYTES};

    #[test]
    fn request_heads_end_at_blank_line() {
        let idle = Phase::Idle { first: false };
        assert_eq!(on_read(idle, b""), idle);
        let head = on_read(idle, b"GET / HTTP/1.1\r\nHost: x\r\n");
        assert!(matches!(head, Phase::Head { .. }));
        assert_eq!(on_read(head, b"\r\n"), Phase::Busy);
        let split = on_read(on_read(idle, b"GET / HTTP/1.1\r\n\r"), b"\nbody");
        assert_eq!(split, Phase::Busy);
        assert_eq!(on_read(idle, b"GET / HTTP/1.1\r\n\r\n{}"), Phase::Busy);
        assert!(matches!(on_read(idle, b"a\r\r\n"), Phase::Head { .. }));
        assert_eq!(on_read(idle, &vec![b'a'; HEAD_BYTES]), Phase::Busy);
        assert_eq!(on_read(Phase::Busy, b"more body"), Phase::Busy);
    }

    #[test]
    fn cleartext_http2_is_not_inspected() {
        let first = Phase::Idle { first: true };
        assert_eq!(
            on_read(first, b"PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n"),
            Phase::Off
        );
        assert!(matches!(
            on_read(Phase::Idle { first: false }, b"PRI * HTTP/2.0"),
            Phase::Head { .. }
        ));
        assert_eq!(on_read(Phase::Off, b"\r\n\r\n"), Phase::Off);
    }
}
