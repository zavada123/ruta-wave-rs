//! The calls Windows asks for.

use std::sync::{Arc, Mutex, PoisonError};
use std::time::Instant;

use windows::Foundation::{TimeSpan, TypedEventHandler, Uri};
use windows::Media::{
    MediaPlaybackStatus, MediaPlaybackType, PlaybackPositionChangeRequestedEventArgs,
    SystemMediaTransportControls, SystemMediaTransportControlsButton,
    SystemMediaTransportControlsButtonPressedEventArgs,
    SystemMediaTransportControlsTimelineProperties,
};
use windows::Storage::Streams::RandomAccessStreamReference;
use windows::Win32::Foundation::HWND;
use windows::Win32::System::WinRT::ISystemMediaTransportControlsInterop;
use windows::core::{HSTRING, Ref, Result, factory};

use crate::{Asked, Now, Pace, Track};

/// The media controls of one window.
#[derive(Debug)]
pub struct MediaCard {
    controls: SystemMediaTransportControls,
    pace: Mutex<Pace>,
}

/// A time as Windows counts it, in steps of 100 nanoseconds.
fn span(ms: u32) -> TimeSpan {
    TimeSpan {
        Duration: i64::from(ms) * 10_000,
    }
}

/// Milliseconds of a time of Windows', zero where it makes no sense.
fn millis(span: TimeSpan) -> u32 {
    u32::try_from(span.Duration / 10_000).unwrap_or(0)
}

impl MediaCard {
    /// The controls of `window`, a handle of this process, empty at first. `asked` hears of
    /// presses, on a thread of Windows'.
    ///
    /// # Errors
    ///
    /// When Windows gives no controls or does not let them be listened to.
    pub fn attach(window: usize, asked: impl Fn(Asked) + Send + Sync + 'static) -> Result<Self> {
        let interop =
            factory::<SystemMediaTransportControls, ISystemMediaTransportControlsInterop>()?;
        let window = HWND(std::ptr::with_exposed_provenance_mut(window));
        // SAFETY: the handle is a window of this process, and the answer is the object of the
        // type asked for.
        let controls: SystemMediaTransportControls = unsafe { interop.GetForWindow(window) }?;
        controls.SetIsEnabled(false)?;
        controls.SetIsPlayEnabled(true)?;
        controls.SetIsPauseEnabled(true)?;
        controls.SetIsStopEnabled(true)?;
        controls.SetIsNextEnabled(true)?;
        controls.SetIsPreviousEnabled(true)?;

        let asked = Arc::new(asked);
        let pressed = Arc::clone(&asked);
        controls.ButtonPressed(&TypedEventHandler::new(
            move |_, args: Ref<SystemMediaTransportControlsButtonPressedEventArgs>| {
                let button = args.ok()?.Button()?;
                let wish = match button {
                    SystemMediaTransportControlsButton::Play => Some(Asked::Play),
                    SystemMediaTransportControlsButton::Pause
                    | SystemMediaTransportControlsButton::Stop => Some(Asked::Pause),
                    SystemMediaTransportControlsButton::Next => Some(Asked::Next),
                    SystemMediaTransportControlsButton::Previous => Some(Asked::Previous),
                    _ => None,
                };
                if let Some(wish) = wish {
                    pressed(wish);
                }
                Ok(())
            },
        ))?;
        controls.PlaybackPositionChangeRequested(&TypedEventHandler::new(
            move |_, args: Ref<PlaybackPositionChangeRequestedEventArgs>| {
                asked(Asked::Seek(millis(args.ok()?.RequestedPlaybackPosition()?)));
                Ok(())
            },
        ))?;
        Ok(Self {
            controls,
            pace: Mutex::default(),
        })
    }

    /// Shows `now`, telling Windows what it has not heard yet.
    ///
    /// # Errors
    ///
    /// When Windows refuses a part of it.
    pub fn show(&self, now: &Now) -> Result<()> {
        let change = self
            .pace
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .change(now, Instant::now());
        if change.name {
            self.name(now.track.as_ref())?;
        }
        if now.track.is_none() {
            return Ok(());
        }
        if change.state {
            self.controls.SetPlaybackStatus(if now.playing {
                MediaPlaybackStatus::Playing
            } else {
                MediaPlaybackStatus::Paused
            })?;
        }
        if change.progress {
            self.progress(now.position_ms, now.duration_ms)?;
        }
        Ok(())
    }

    fn name(&self, track: Option<&Track>) -> Result<()> {
        let updater = self.controls.DisplayUpdater()?;
        updater.ClearAll()?;
        let Some(track) = track else {
            updater.Update()?;
            self.controls
                .SetPlaybackStatus(MediaPlaybackStatus::Closed)?;
            return self.controls.SetIsEnabled(false);
        };
        updater.SetType(MediaPlaybackType::Music)?;
        let music = updater.MusicProperties()?;
        music.SetTitle(&HSTRING::from(&track.title))?;
        music.SetArtist(&HSTRING::from(&track.artist))?;
        music.SetAlbumTitle(&HSTRING::from(&track.album))?;
        if let Some(address) = &track.artwork {
            // Windows fetches the cover itself. A card without one is still a card.
            let cover = Uri::CreateUri(&HSTRING::from(address))
                .and_then(|uri| RandomAccessStreamReference::CreateFromUri(&uri));
            if let Ok(cover) = cover {
                updater.SetThumbnail(&cover)?;
            }
        }
        updater.Update()?;
        self.controls.SetIsEnabled(true)
    }

    fn progress(&self, position_ms: u32, duration_ms: u32) -> Result<()> {
        let timeline = SystemMediaTransportControlsTimelineProperties::new()?;
        timeline.SetStartTime(span(0))?;
        timeline.SetMinSeekTime(span(0))?;
        timeline.SetEndTime(span(duration_ms))?;
        timeline.SetMaxSeekTime(span(duration_ms))?;
        timeline.SetPosition(span(position_ms.min(duration_ms)))?;
        self.controls.UpdateTimelineProperties(&timeline)
    }
}

#[cfg(test)]
mod tests {
    use super::{millis, span};

    #[test]
    fn a_time_goes_to_windows_and_back() {
        assert_eq!(span(3_500).Duration, 35_000_000);
        assert_eq!(millis(span(u32::MAX)), u32::MAX);
        assert_eq!(
            millis(windows::Foundation::TimeSpan {
                Duration: -5_000_000
            }),
            0
        );
    }
}
