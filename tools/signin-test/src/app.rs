use std::{
    collections::BTreeSet,
    env, fs,
    path::PathBuf,
    time::{Duration, Instant},
};

use rutawave_signin_test::{
    MUSIC_URL, SIGN_IN_URL, is_allowed_navigation, is_music_site, is_rejection, redacted,
};
use tao::{
    dpi::LogicalSize,
    event::{Event, StartCause, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    window::{Window, WindowBuilder},
};
use url::Url;
use wry::{NewWindowResponse, WebContext, WebView, WebViewBuilder};

/// Google's sign-in moves between steps without page loads, so the address is polled.
const POLL: Duration = Duration::from_millis(500);

const REPORT_FILE: &str = "rutawave-signin-result.txt";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Verdict {
    Pending,
    SignedIn,
    Rejected,
    Failed,
}

impl Verdict {
    const fn title(self) -> &'static str {
        match self {
            Self::Pending => "RutaWave: тест входу Google. Увійдіть у свій акаунт",
            Self::SignedIn => {
                "✅ Вхід вдався. Увімкніть трек, щоб перевірити звук, і закрийте вікно"
            }
            Self::Rejected => "❌ Google відхилив вхід. Закрийте вікно і напишіть мені",
            Self::Failed => "❌ Не вдалося запустити WebView2. Деталі у rutawave-signin-result.txt",
        }
    }

    const fn summary(self) -> &'static str {
        match self {
            Self::Pending => "вхід не завершено",
            Self::SignedIn => "вхід вдався",
            Self::Rejected => "Google відхилив вхід",
            Self::Failed => "WebView2 не запустився",
        }
    }
}

struct Report {
    verdict: Verdict,
    last_page: String,
    session_cookie: bool,
    blocked: BTreeSet<String>,
    error: Option<String>,
}

impl Report {
    fn write(&self) {
        let blocked = if self.blocked.is_empty() {
            "немає".to_owned()
        } else {
            self.blocked.iter().cloned().collect::<Vec<_>>().join(", ")
        };
        let text = format!(
            "Результат: {}\nWebView2: {}\nОстання сторінка: {}\nCookie SAPISID: {}\nЗаблоковані адреси: {}\nПомилка: {}\n",
            self.verdict.summary(),
            wry::webview_version().unwrap_or_else(|_| "не знайдено".to_owned()),
            self.last_page,
            if self.session_cookie {
                "є"
            } else {
                "немає"
            },
            blocked,
            self.error.as_deref().unwrap_or("немає"),
        );
        // The window title already shows the verdict, so a read-only folder only loses the file.
        let _ = fs::write(report_path(), text);
    }

    fn set(&mut self, verdict: Verdict, window: &Window) {
        if self.verdict != verdict {
            self.verdict = verdict;
            window.set_title(verdict.title());
            self.write();
        }
    }
}

fn report_path() -> PathBuf {
    env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|dir| dir.join(REPORT_FILE)))
        .unwrap_or_else(|| env::temp_dir().join(REPORT_FILE))
}

fn profile_dir() -> PathBuf {
    env::var_os("LOCALAPPDATA")
        .map_or_else(env::temp_dir, PathBuf::from)
        .join("RutaWaveSignInTest")
}

/// Reads the address and, on the music site, whether the session cookie arrived.
fn inspect(webview: &WebView, window: &Window, report: &mut Report) {
    let Some(url) = webview.url().ok().and_then(|text| Url::parse(&text).ok()) else {
        return;
    };
    report.last_page = redacted(&url);
    if is_rejection(&url) {
        report.set(Verdict::Rejected, window);
    } else if is_music_site(&url) && report.verdict != Verdict::SignedIn {
        let signed_in = webview
            .cookies_for_url(MUSIC_URL)
            .is_ok_and(|cookies| cookies.iter().any(|cookie| cookie.name() == "SAPISID"));
        if signed_in {
            report.session_cookie = true;
            report.set(Verdict::SignedIn, window);
        }
    }
}

pub fn run() -> Result<(), Box<dyn std::error::Error>> {
    let event_loop = EventLoopBuilder::<String>::with_user_event().build();
    let window = WindowBuilder::new()
        .with_title(Verdict::Pending.title())
        .with_inner_size(LogicalSize::new(1100.0, 780.0))
        .build(&event_loop)?;

    let proxy = event_loop.create_proxy();
    let mut context = WebContext::new(Some(profile_dir()));
    let built = WebViewBuilder::new_with_web_context(&mut context)
        .with_url(SIGN_IN_URL)
        .with_incognito(true)
        .with_devtools(false)
        .with_navigation_handler(move |target| match Url::parse(&target) {
            Ok(url) if is_allowed_navigation(&url) => true,
            Ok(url) => {
                // Sending fails only when the event loop is gone, and then there is nothing to tell.
                let _ = proxy.send_event(url.host_str().unwrap_or("?").to_owned());
                false
            }
            Err(_) => false,
        })
        .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
        .build(&window);

    let mut report = Report {
        verdict: Verdict::Pending,
        last_page: "немає".to_owned(),
        session_cookie: false,
        blocked: BTreeSet::new(),
        error: None,
    };
    let webview = match built {
        Ok(webview) => Some(webview),
        Err(error) => {
            report.error = Some(error.to_string());
            report.set(Verdict::Failed, &window);
            None
        }
    };

    event_loop.run(move |event, _, control_flow| match event {
        Event::NewEvents(StartCause::Init) => {
            *control_flow = ControlFlow::WaitUntil(Instant::now() + POLL);
        }
        Event::NewEvents(StartCause::ResumeTimeReached { .. }) => {
            if let Some(webview) = &webview {
                inspect(webview, &window, &mut report);
            }
            *control_flow = ControlFlow::WaitUntil(Instant::now() + POLL);
        }
        Event::UserEvent(host) => {
            report.blocked.insert(host);
        }
        Event::WindowEvent {
            event: WindowEvent::CloseRequested,
            ..
        } => {
            report.write();
            *control_flow = ControlFlow::Exit;
        }
        _ => {}
    })
}
