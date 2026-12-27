//! The buttons under the thumbnail of a window on the Windows task bar: previous, play or
//! pause, and next.
//!
//! Neither Tauri nor the `windows` crate offers them without unsafe code, so the calls are
//! here, in one small place. Everything runs on the thread that owns the window.
#![cfg(windows)]

use std::cell::RefCell;
use std::rc::Rc;

use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, CoCreateInstance};
use windows::Win32::UI::Shell::{
    DefSubclassProc, ITaskbarList3, RemoveWindowSubclass, SetWindowSubclass, THB_FLAGS, THB_ICON,
    THB_TOOLTIP, THBF_DISABLED, THBF_ENABLED, THBN_CLICKED, THUMBBUTTON, TaskbarList,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateIconFromResourceEx, DestroyIcon, HICON, LR_DEFAULTCOLOR, RegisterWindowMessageW,
    WM_COMMAND, WM_NCDESTROY,
};
use windows::core::{Error, Result, w};

/// Tells our hook on the window from others.
const HOOK: usize = 0x5257;
const PREVIOUS: u32 = 0;
const TOGGLE: u32 = 1;
const NEXT: u32 = 2;
/// The size the icons are drawn at; Windows scales them down.
const ICON: i32 = 32;

/// One of the three buttons.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Button {
    /// To the track before.
    Previous,
    /// Play or pause.
    Toggle,
    /// To the track after.
    Next,
}

/// What the buttons show.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Shown {
    /// Without a track the buttons are greyed out.
    pub has_track: bool,
    /// Whether the middle button offers to pause.
    pub playing: bool,
}

/// The words under the pointer.
#[derive(Debug, Clone, Default)]
pub struct Tips {
    /// Of the first button.
    pub previous: String,
    /// Of the middle one while paused.
    pub play: String,
    /// Of the middle one while playing.
    pub pause: String,
    /// Of the last button.
    pub next: String,
}

/// An icon of ours, freed with the value.
struct Icon(HICON);

impl Icon {
    fn read(png: &[u8]) -> Result<Self> {
        // The version of the resource format, which every Windows since 3.0 reads.
        const VERSION: u32 = 0x0003_0000;
        // SAFETY: the slice carries its own length, and Windows copies what it reads.
        unsafe { CreateIconFromResourceEx(png, true, VERSION, ICON, ICON, LR_DEFAULTCOLOR) }
            .map(Self)
    }
}

impl Drop for Icon {
    fn drop(&mut self) {
        // SAFETY: the handle was made by us and is destroyed once. The task bar holds a copy.
        let _gone = unsafe { DestroyIcon(self.0) };
    }
}

struct Icons {
    previous: Icon,
    play: Icon,
    pause: Icon,
    next: Icon,
}

/// What the buttons of the thread's window are made of.
struct Bar {
    window: HWND,
    taskbar: ITaskbarList3,
    icons: Icons,
    tips: Tips,
    shown: Shown,
    clicked: Rc<dyn Fn(Button)>,
    /// The message Windows sends when the window gets its place on the task bar.
    placed: u32,
}

impl Bar {
    fn buttons(&self) -> [THUMBBUTTON; 3] {
        let (middle, tip) = if self.shown.playing {
            (&self.icons.pause, &self.tips.pause)
        } else {
            (&self.icons.play, &self.tips.play)
        };
        let button = |id, icon: &Icon, tip: &str| THUMBBUTTON {
            dwMask: THB_ICON | THB_TOOLTIP | THB_FLAGS,
            iId: id,
            hIcon: icon.0,
            szTip: written(tip),
            dwFlags: if self.shown.has_track {
                THBF_ENABLED
            } else {
                THBF_DISABLED
            },
            ..THUMBBUTTON::default()
        };
        [
            button(PREVIOUS, &self.icons.previous, &self.tips.previous),
            button(TOGGLE, middle, tip),
            button(NEXT, &self.icons.next, &self.tips.next),
        ]
    }
}

thread_local! {
    static BAR: RefCell<Option<Bar>> = const { RefCell::new(None) };
}

/// A text as Windows takes it: cut to fit, and ended by a zero.
fn written<const N: usize>(text: &str) -> [u16; N] {
    let mut units = [0; N];
    for (slot, unit) in units.iter_mut().take(N - 1).zip(text.encode_utf16()) {
        *slot = unit;
    }
    units
}

/// Puts the buttons under the thumbnail of `window`, a handle of this thread's, and calls
/// `clicked` when one is pressed. One window in a thread has them.
///
/// # Errors
///
/// When Windows gives no task bar, cannot read the icons or does not let the window be watched.
pub fn attach(window: usize, tips: Tips, clicked: impl Fn(Button) + 'static) -> Result<()> {
    let window = HWND(std::ptr::with_exposed_provenance_mut(window));
    // SAFETY: a plain creation of a shell object; COM is set up on the thread of a window.
    let taskbar: ITaskbarList3 =
        unsafe { CoCreateInstance(&TaskbarList, None, CLSCTX_INPROC_SERVER) }?;
    // SAFETY: the call takes nothing and is asked of every new task bar object.
    unsafe { taskbar.HrInit() }?;
    // SAFETY: the name is a constant ended by a zero.
    let placed = unsafe { RegisterWindowMessageW(w!("TaskbarButtonCreated")) };
    let icons = Icons {
        previous: Icon::read(include_bytes!("../icons/previous.png"))?,
        play: Icon::read(include_bytes!("../icons/play.png"))?,
        pause: Icon::read(include_bytes!("../icons/pause.png"))?,
        next: Icon::read(include_bytes!("../icons/next.png"))?,
    };
    BAR.set(Some(Bar {
        window,
        taskbar,
        icons,
        tips,
        shown: Shown::default(),
        clicked: Rc::new(clicked),
        placed,
    }));
    // SAFETY: `hook` has the signature asked for and lives as long as the program.
    let hooked = unsafe { SetWindowSubclass(window, Some(hook), HOOK, 0) };
    if !hooked.as_bool() {
        drop(BAR.take());
        return Err(Error::from_thread());
    }
    // The window may have its place on the task bar already; if not, the message brings it.
    put(true);
    Ok(())
}

/// Changes what the buttons show. Only on the thread that attached them.
pub fn show(shown: Shown) {
    BAR.with_borrow_mut(|bar| {
        if let Some(bar) = bar {
            bar.shown = shown;
        }
    });
    put(false);
}

/// Hands the buttons to the task bar, as new ones or as a change of them.
fn put(new: bool) {
    // Nothing of ours is borrowed during the call: Windows may run the window's messages in it.
    let Some((window, taskbar, buttons)) = BAR.with_borrow(|bar| {
        bar.as_ref()
            .map(|bar| (bar.window, bar.taskbar.clone(), bar.buttons()))
    }) else {
        return;
    };
    // SAFETY: the window is this thread's, and the buttons outlive the call. A window with no
    // place on the task bar is answered with an error, which changes nothing.
    let _shown = unsafe {
        if new {
            taskbar.ThumbBarAddButtons(window, &buttons)
        } else {
            taskbar.ThumbBarUpdateButtons(window, &buttons)
        }
    };
}

/// Sees the window's messages before the window does.
///
/// # Safety
///
/// Called by Windows alone, on the thread of the window.
unsafe extern "system" fn hook(
    window: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _hook: usize,
    _data: usize,
) -> LRESULT {
    // A press comes as a command: what happened in the upper half, which button in the lower.
    if message == WM_COMMAND && (wparam.0 >> 16) & 0xFFFF == THBN_CLICKED as usize {
        let button = match u32::try_from(wparam.0 & 0xFFFF) {
            Ok(PREVIOUS) => Some(Button::Previous),
            Ok(TOGGLE) => Some(Button::Toggle),
            Ok(NEXT) => Some(Button::Next),
            _ => None,
        };
        let clicked = BAR.with_borrow(|bar| bar.as_ref().map(|bar| Rc::clone(&bar.clicked)));
        if let (Some(button), Some(clicked)) = (button, clicked) {
            clicked(button);
            return LRESULT(0);
        }
    } else if message == WM_NCDESTROY {
        // SAFETY: the same window, hook and number as when it was set.
        let _removed = unsafe { RemoveWindowSubclass(window, Some(hook), HOOK) };
        drop(BAR.take());
    } else if BAR.with_borrow(|bar| bar.as_ref().is_some_and(|bar| bar.placed == message)) {
        put(true);
    }
    // SAFETY: what came in is passed on as it was.
    unsafe { DefSubclassProc(window, message, wparam, lparam) }
}

#[cfg(test)]
mod tests {
    use windows::Win32::System::Com::{COINIT_APARTMENTTHREADED, CoInitializeEx};
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DestroyWindow, SendMessageW, WINDOW_EX_STYLE, WS_OVERLAPPEDWINDOW,
    };

    use super::*;

    #[test]
    fn the_icons_are_read_and_a_press_reaches_the_app() {
        // SAFETY: the first thing this test's thread does with COM.
        unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }
            .ok()
            .unwrap();
        // SAFETY: a plain window of the system's own class, never shown.
        let window = unsafe {
            CreateWindowExW(
                WINDOW_EX_STYLE::default(),
                w!("STATIC"),
                w!("thumbbar test"),
                WS_OVERLAPPEDWINDOW,
                0,
                0,
                200,
                100,
                None,
                None,
                None,
                None,
            )
        }
        .unwrap();
        let pressed = Rc::new(RefCell::new(Vec::new()));
        let seen = Rc::clone(&pressed);
        attach(
            window.0.expose_provenance(),
            Tips::default(),
            move |button| seen.borrow_mut().push(button),
        )
        .unwrap();
        show(Shown {
            has_track: true,
            playing: true,
        });
        for id in [PREVIOUS, TOGGLE, NEXT, 7] {
            let what = (THBN_CLICKED as usize) << 16 | id as usize;
            // SAFETY: the window made above, on its own thread.
            unsafe { SendMessageW(window, WM_COMMAND, Some(WPARAM(what)), Some(LPARAM(0))) };
        }
        assert_eq!(
            *pressed.borrow(),
            [Button::Previous, Button::Toggle, Button::Next]
        );
        // SAFETY: the window made above, on its own thread.
        unsafe { DestroyWindow(window) }.unwrap();
        assert!(BAR.with_borrow(Option::is_none));
    }

    #[test]
    fn a_long_word_is_cut_and_still_ended() {
        assert_eq!(written::<4>("абвгд"), [0x0430, 0x0431, 0x0432, 0]);
        assert_eq!(written::<4>("a"), [0x61, 0, 0, 0]);
    }
}
