//! What of the card has to be told again. The player says where it is several times a second;
//! Windows counts on by itself and needs to hear only of changes, jumps, and now and then.

use std::time::{Duration, Instant};

use crate::Now;

/// A position this far off what Windows counts to is a jump.
const DRIFT_MS: u32 = 2_000;
/// While a track plays, its progress is told again this often.
const RETELL: Duration = Duration::from_secs(5);

/// The parts of the card to tell again.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Change {
    /// The track's names and cover.
    pub name: bool,
    /// Whether it plays.
    pub state: bool,
    /// Where it is.
    pub progress: bool,
}

/// Remembers what the card was last told.
#[derive(Debug, Default)]
pub struct Pace {
    told: Option<(Now, Instant)>,
}

impl Pace {
    /// What of `now`, seen at `at`, the card has yet to hear. It is taken as told.
    pub fn change(&mut self, now: &Now, at: Instant) -> Change {
        let change = self.told.as_ref().map_or(
            Change {
                name: true,
                state: true,
                progress: true,
            },
            |(before, then)| {
                let name = before.track != now.track;
                let state = name || before.playing != now.playing;
                let since = at.saturating_duration_since(*then);
                let counted = if before.playing {
                    u32::try_from(since.as_millis()).unwrap_or(u32::MAX)
                } else {
                    0
                };
                let expected = before.position_ms.saturating_add(counted);
                let progress = state
                    || before.duration_ms != now.duration_ms
                    || now.position_ms.abs_diff(expected) > DRIFT_MS
                    || (now.playing && since >= RETELL);
                Change {
                    name,
                    state,
                    progress,
                }
            },
        );
        if change != Change::default() {
            self.told = Some((now.clone(), at));
        }
        change
    }
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    use super::{Change, Pace};
    use crate::{Now, Track};

    fn playing(position_ms: u32) -> Now {
        Now {
            track: Some(Track {
                title: "Обійми".to_owned(),
                ..Track::default()
            }),
            playing: true,
            position_ms,
            duration_ms: 240_000,
        }
    }

    const ALL: Change = Change {
        name: true,
        state: true,
        progress: true,
    };
    const PROGRESS: Change = Change {
        name: false,
        state: false,
        progress: true,
    };

    #[test]
    fn only_changes_jumps_and_the_odd_reminder_are_told() {
        let mut pace = Pace::default();
        let start = Instant::now();
        let after = |ms| start + Duration::from_millis(ms);
        assert_eq!(pace.change(&playing(0), start), ALL);
        // The position moving on as expected is nothing new.
        assert_eq!(
            pace.change(&playing(1_000), after(1_000)),
            Change::default()
        );
        // Now and then Windows is told again, so that it does not drift.
        assert_eq!(pace.change(&playing(5_000), after(5_000)), PROGRESS);
        // A jump is told at once.
        assert_eq!(pace.change(&playing(90_000), after(5_200)), PROGRESS);
        let paused = Now {
            playing: false,
            ..playing(91_000)
        };
        assert_eq!(
            pace.change(&paused, after(6_200)),
            Change {
                name: false,
                state: true,
                progress: true
            }
        );
        // A paused track stays where it is, however long.
        assert_eq!(pace.change(&paused, after(600_000)), Change::default());
        assert_eq!(pace.change(&Now::default(), after(600_001)), ALL);
    }
}
