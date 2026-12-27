#![allow(
    clippy::assert_is_empty,
    reason = "a comparison with an empty array of the type says less"
)]

use rw_domain::VideoId;
use rw_domain::catalog::Rating;

use crate::{
    Blocked, Command, Effect, Engine, Kept, Last, PageMessage, ProblemKind, QueueEvent, QueueRow,
    Repeat, Report, RowLink, is_player_navigation,
};

fn video(id: &str) -> VideoId {
    id.parse().unwrap()
}

fn from(doc: &str, report: Report) -> PageMessage {
    PageMessage {
        doc: doc.to_owned(),
        report,
    }
}

fn song(id: &str) -> Report {
    Report::Song {
        video_id: id.to_owned(),
        playlist_id: None,
        title: "Обійми (Official Video)".to_owned(),
        author: "Океан Ельзи - Topic".to_owned(),
        seconds: Some(240.0),
        artwork: Some("https://lh3.googleusercontent.com/a".to_owned()),
        video_type: None,
        owner: None,
    }
}

fn scripts(effects: &[Effect]) -> Vec<&str> {
    effects
        .iter()
        .filter_map(|effect| match effect {
            Effect::Run(script) => Some(script.as_str()),
            _ => None,
        })
        .collect()
}

fn address(effects: &[Effect]) -> String {
    effects
        .iter()
        .find_map(|effect| match effect {
            Effect::Navigate(url) => Some(url.to_string()),
            _ => None,
        })
        .unwrap()
}

fn load(effects: &[Effect]) -> u64 {
    effects
        .iter()
        .find_map(|effect| match effect {
            Effect::Watch { load, .. } => Some(*load),
            _ => None,
        })
        .unwrap()
}

/// A player with a track playing in the page load `a`.
fn playing() -> Engine {
    let mut engine = Engine::default();
    engine.play(video("one"), None, true, false);
    engine.report(from("a", Report::Ready));
    engine.report(from("a", song("one")));
    engine.report(from(
        "a",
        Report::Playback {
            paused: false,
            time: 0.0,
        },
    ));
    engine
}

#[test]
fn a_track_alone_brings_its_radio_and_is_told_to_play() {
    let mut engine = Engine::default();
    let effects = engine.play(video("one"), None, true, false);
    assert_eq!(
        address(&effects),
        "https://music.youtube.com/watch?v=one&list=RDAMVMone"
    );
    assert_eq!(engine.view().starting, Some(video("one")));
    assert!(scripts(&engine.report(from("a", Report::Ready))).is_empty());

    let effects = engine.report(from("a", song("one")));
    assert_eq!(scripts(&effects), ["window.__rwBridge?.run(\"play\",null)"]);
    let view = engine.view();
    let current = view.song.as_ref().unwrap();
    assert_eq!(
        (
            current.title.as_str(),
            current.artist.as_str(),
            view.starting.clone()
        ),
        ("Обійми", "Океан Ельзи", None)
    );
}

#[test]
fn signed_in_playback_goes_through_the_account_switch() {
    let mut engine = Engine::default();
    let effects = engine.play(video("one"), "PL1".parse().ok(), false, true);
    assert_eq!(
        address(&effects),
        "https://music.youtube.com/signin?action_handle_signin=true&authuser=0\
         &skip_identity_prompt=true&next=%2Fwatch%3Fv%3Done%26list%3DPL1"
    );
}

#[test]
fn a_replaced_page_is_not_heard() {
    let mut engine = playing();
    engine.play(video("two"), None, false, false);
    assert!(engine.report(from("a", song("one"))).is_empty());
    engine.report(from("a", Report::Time { time: 9.0 }));
    assert_eq!(engine.view().starting, Some(video("two")));
    assert_eq!(engine.view().elapsed_ms, 0);

    engine.report(from("b", Report::Ready));
    engine.report(from("b", song("two")));
    assert_eq!(engine.view().starting, None);
}

#[test]
fn a_report_before_the_page_is_ready_is_ignored() {
    let mut engine = Engine::default();
    engine.play(video("one"), None, false, false);
    assert!(engine.report(from("a", song("one"))).is_empty());
    assert_eq!(engine.view().song, None);
}

#[test]
fn pause_while_starting_keeps_the_track_quiet() {
    let mut engine = Engine::default();
    engine.play(video("one"), None, false, false);
    assert!(engine.command(Command::Toggle).is_empty());
    assert_eq!(engine.view().starting, None);

    engine.report(from("a", Report::Ready));
    assert!(scripts(&engine.report(from("a", song("one")))).is_empty());
    let effects = engine.report(from(
        "a",
        Report::Playback {
            paused: false,
            time: 0.1,
        },
    ));
    assert_eq!(
        scripts(&effects),
        ["window.__rwBridge?.run(\"pause\",null)"]
    );

    engine.report(from(
        "a",
        Report::Playback {
            paused: true,
            time: 0.1,
        },
    ));
    let effects = engine.report(from(
        "a",
        Report::Playback {
            paused: false,
            time: 0.1,
        },
    ));
    assert!(effects.is_empty(), "after that the person decides");
}

#[test]
fn a_silent_page_is_loaded_twice_more_and_then_given_up() {
    let mut engine = Engine::default();
    let mut effects = engine.play(video("one"), None, false, false);
    for _ in 0..2 {
        effects = engine.timed_out(load(&effects));
        assert_eq!(address(&effects), "https://music.youtube.com/watch?v=one");
    }
    assert!(engine.timed_out(load(&effects)).is_empty());
    let view = engine.view();
    assert_eq!(view.starting, None);
    assert_eq!(
        view.problem.map(|problem| problem.kind),
        Some(ProblemKind::Timeout)
    );
}

#[test]
fn an_old_timer_and_a_loaded_page_are_left_alone() {
    let mut engine = Engine::default();
    let first = load(&engine.play(video("one"), None, false, false));
    let second = load(&engine.play(video("two"), None, false, false));
    assert!(engine.timed_out(first).is_empty());
    engine.report(from("a", Report::Ready));
    engine.report(from("a", song("two")));
    assert!(engine.timed_out(second).is_empty());
}

#[test]
fn a_refused_track_is_a_problem_with_a_new_number_each_time() {
    let mut engine = playing();
    for number in 1..=2 {
        engine.report(from(
            "a",
            Report::Unavailable {
                video_id: "one".to_owned(),
            },
        ));
        assert_eq!(
            engine
                .view()
                .problem
                .map(|problem| (problem.number, problem.kind)),
            Some((number, ProblemKind::Unavailable))
        );
    }
}

#[test]
fn an_advertisement_blocks_skipping_and_keeps_the_song() {
    let mut engine = playing();
    engine.report(from("a", Report::Ad { on: true }));
    for command in [
        Command::Next,
        Command::SeekTo { ms: 10_000 },
        Command::SeekBy { ms: 10_000 },
    ] {
        assert!(engine.command(command.clone()).is_empty(), "{command:?}");
    }
    assert!(!engine.command(Command::Pause).is_empty());
    engine.report(from("a", song("advert")));
    assert_eq!(
        engine.view().song.as_ref().map(|song| &song.video_id),
        Some(&video("one"))
    );
}

#[test]
fn volume_is_kept_across_pages_and_unmutes() {
    let mut engine = playing();
    engine.report(from(
        "a",
        Report::Volume {
            volume: 80.0,
            muted: true,
        },
    ));
    let effects = engine.command(Command::SetVolume { level: 40 });
    assert_eq!(
        scripts(&effects),
        [
            "window.__rwBridge?.run(\"unmute\",null)",
            "window.__rwBridge?.run(\"setVolume\",40)"
        ]
    );
    engine.play(video("two"), None, false, false);
    let effects = engine.report(from("b", Report::Ready));
    assert_eq!(
        scripts(&effects),
        ["window.__rwBridge?.run(\"setVolume\",40)"]
    );
    engine.reset();
    assert!(engine.view().song.is_none());
    assert_eq!(engine.view().volume, 40);
}

#[test]
fn times_that_make_no_sense_are_not_used() {
    let mut engine = playing();
    for time in [f64::NAN, f64::INFINITY, -1.0, 1e12] {
        engine.report(from("a", Report::Time { time }));
        assert_eq!(engine.view().elapsed_ms, 0, "{time}");
    }
    engine.report(from("a", Report::Time { time: 1.2345 }));
    assert_eq!(engine.view().elapsed_ms, 1235);
    assert_eq!(
        scripts(&engine.command(Command::SeekTo { ms: 1500 })),
        ["window.__rwBridge?.run(\"seekTo\",1.5)"]
    );
}

#[test]
fn nothing_is_sent_before_there_is_a_page() {
    let mut engine = Engine::default();
    for command in [Command::Play, Command::Next, Command::ToggleShuffle] {
        assert!(engine.command(command.clone()).is_empty(), "{command:?}");
    }
}

#[test]
fn a_message_is_read_only_when_it_is_one() {
    let message = PageMessage::parse(r#"{"doc":"a","report":{"type":"repeat","mode":"all"}}"#);
    assert_eq!(
        message,
        Some(from("a", Report::Repeat { mode: Repeat::All }))
    );
    for bad in [
        "",
        "{}",
        r#"{"doc":"","report":{"type":"ready"}}"#,
        r#"{"doc":"a","report":{"type":"eval"}}"#,
        &format!(
            r#"{{"doc":"a","report":{{"type":"ready"}},"x":"{}"}}"#,
            "x".repeat(600_000)
        ),
    ] {
        assert_eq!(PageMessage::parse(bad), None);
    }
}

#[test]
fn the_player_window_stays_on_the_music_site() {
    let allowed = |text: &str| is_player_navigation(&text.parse().unwrap());
    assert!(allowed("https://music.youtube.com/watch?v=a"));
    for other in [
        "http://music.youtube.com/",
        "https://music.youtube.com:444/",
        "https://music.youtube.com.evil.example/",
        "https://www.youtube.com/",
    ] {
        assert!(!allowed(other), "{other}");
    }
}

fn row(id: &str, selected: bool) -> QueueRow {
    QueueRow {
        links: Vec::new(),
        video_id: id.to_owned(),
        title: "Обійми (Official Video)".to_owned(),
        artist: "Океан Ельзи".to_owned(),
        artwork: Some("http://example.com/a.jpg".to_owned()),
        length: Some("4:00".to_owned()),
        selected,
    }
}

fn queued(rows: Vec<QueueRow>) -> Report {
    Report::Queue { offset: 3, rows }
}

#[test]
fn the_queue_of_the_page_is_kept_and_counted() {
    let mut engine = playing();
    let (queue, before) = engine.queue();
    assert!(queue.entries.is_empty());

    engine.report(from("a", queued(vec![row("one", true), row("two", false)])));
    let (queue, after) = engine.queue();
    assert_eq!(queue.offset, 3);
    assert_eq!(queue.entries.len(), 2);
    let first = queue.entries.first().unwrap();
    assert_eq!(
        (first.title.as_str(), first.selected, first.artwork.as_ref()),
        ("Обійми", true, None)
    );
    assert_ne!(before, after);

    // The same again changes nothing.
    engine.report(from("a", queued(vec![row("one", true), row("two", false)])));
    assert_eq!(engine.queue().1, after);
}

#[test]
fn a_queue_that_cannot_be_read_whole_is_left_out() {
    let mut engine = playing();
    engine.report(from("a", queued(vec![row("one", true)])));
    let kept = engine.queue().1;
    engine.report(from(
        "a",
        queued(vec![row("two", true), row("no way", false)]),
    ));
    engine.report(from("a", queued(vec![row("two", false); 501])));
    engine.report(from("stale", queued(vec![row("two", true)])));
    assert_eq!(engine.queue().1, kept);
    assert_eq!(engine.queue().0.entries.len(), 1);
}

#[test]
fn another_account_starts_with_an_empty_queue() {
    let mut engine = playing();
    engine.report(from("a", queued(vec![row("one", true)])));
    let before = engine.queue().1;
    engine.reset();
    assert!(engine.queue().0.entries.is_empty());
    assert_ne!(engine.queue().1, before);
}

#[test]
fn a_row_is_played_by_its_place_and_its_track() {
    let mut engine = playing();
    let jump = Command::Jump {
        index: 4,
        video_id: video("two"),
    };
    let effects = engine.command(jump.clone());
    assert_eq!(
        scripts(&effects),
        ["window.__rwBridge?.run(\"jump\",4,\"two\")"]
    );
    engine.report(from("a", Report::Ad { on: true }));
    assert!(engine.command(jump).is_empty());
}

#[test]
fn a_very_long_name_is_cut_between_letters() {
    let mut engine = playing();
    let mut long = row("one", true);
    long.artist = "я".repeat(1000);
    engine.report(from("a", queued(vec![long])));
    let artist = &engine.queue().0.entries.first().unwrap().artist;
    assert_eq!(artist.chars().count(), 512);
}

#[test]
fn tracks_are_added_only_where_there_is_a_queue() {
    let mut engine = playing();
    // Nothing is queued yet, so nothing can be added to.
    assert!(engine.enqueue(&[video("two")], false).is_empty());
    let failed = engine.view().queue_change.unwrap();
    assert_eq!(failed.event, QueueEvent::AddFailed);

    engine.report(from("a", queued(vec![row("one", true)])));
    let effects = engine.enqueue(&[video("two"), video("three")], true);
    assert_eq!(
        scripts(&effects),
        [r#"window.__rwBridge?.add(["two","three"],true,2)"#]
    );
    engine.report(from(
        "a",
        Report::Added {
            next: true,
            added: 2,
            total: 2,
        },
    ));
    let added = engine.view().queue_change.unwrap();
    assert_eq!(
        added.event,
        QueueEvent::Added {
            next: true,
            added: 2,
            total: 2
        }
    );
    assert_ne!(added.number, failed.number);

    engine.report(from("a", Report::Ad { on: true }));
    assert!(engine.enqueue(&[video("two")], false).is_empty());
}

#[test]
fn a_very_long_selection_is_added_as_far_as_one_request_goes() {
    let mut engine = playing();
    engine.report(from("a", queued(vec![row("one", true)])));
    let many: Vec<VideoId> = (0..250)
        .map(|number| video(&format!("v{number}")))
        .collect();
    let effects = engine.enqueue(&many, false);
    let script = scripts(&effects).join("");
    assert!(script.contains("\"v199\"") && !script.contains("\"v200\""));
    assert!(script.ends_with(",false,250)"));
}

#[test]
fn a_row_is_removed_or_moved_up_by_its_place_and_its_track() {
    let mut engine = playing();
    let remove = Command::Remove {
        index: 4,
        video_id: video("two"),
    };
    assert_eq!(
        scripts(&engine.command(remove.clone())),
        [r#"window.__rwBridge?.run("remove",4,"two")"#]
    );
    let next = Command::PlayNext {
        index: 4,
        video_id: video("two"),
    };
    assert_eq!(
        scripts(&engine.command(next)),
        [r#"window.__rwBridge?.run("playNext",4,"two")"#]
    );
    engine.report(from("a", Report::Removed));
    let removed = engine.view().queue_change.unwrap();
    assert_eq!(removed.event, QueueEvent::Removed);
    let dragged = Command::Move {
        index: 4,
        video_id: video("two"),
        to: 1,
    };
    assert_eq!(
        scripts(&engine.command(dragged)),
        [r#"window.__rwBridge?.run("move",4,"two",1)"#]
    );
    engine.report(from("a", Report::Moved));
    assert_eq!(engine.view().queue_change.unwrap().event, QueueEvent::Moved);
    engine.report(from("a", Report::Ad { on: true }));
    assert!(engine.command(remove).is_empty());
}

#[test]
fn a_queue_row_leads_to_the_pages_of_its_artists_and_album() {
    let mut engine = playing();
    let mut linked = row("one", true);
    linked.links = [
        ("Гурт", "UC123"),
        ("Альбом", "MPREb_1"),
        ("Завантажений гурт", "MPLAUC456"),
        ("Щось інше", "FEmusic_home"),
        ("Зламане", "a b"),
    ]
    .into_iter()
    .map(|(name, browse_id)| RowLink {
        name: name.to_owned(),
        browse_id: browse_id.to_owned(),
    })
    .collect();
    engine.report(from("a", queued(vec![linked])));
    let entry = engine.queue().0.entries.first().unwrap();
    let artists: Vec<&str> = entry
        .artists
        .iter()
        .map(|credit| credit.name.as_str())
        .collect();
    assert_eq!(artists, ["Гурт", "Завантажений гурт"]);
    assert_eq!(
        entry.album.as_ref().unwrap().page.browse_id.as_str(),
        "MPREb_1"
    );
}

fn left_at(elapsed_ms: u32) -> Kept {
    Kept {
        last: Some(Last {
            video_id: video("one"),
            playlist_id: None,
            elapsed_ms,
        }),
        ..Kept::default()
    }
}

fn kept_place(engine: &Engine) -> u32 {
    engine.kept().0.last.as_ref().unwrap().elapsed_ms
}

fn playback(paused: bool, time: f64) -> PageMessage {
    from("a", Report::Playback { paused, time })
}

#[test]
fn the_last_track_is_kept_with_its_place_every_few_seconds() {
    let mut engine = playing();
    let last = engine.kept().0.last.clone().unwrap();
    assert_eq!(last.video_id, video("one"));
    assert_eq!(last.playlist_id.unwrap().as_str(), "RDAMVMone");

    engine.report(from("a", Report::Time { time: 3.0 }));
    assert_eq!(kept_place(&engine), 0);
    engine.report(from("a", Report::Time { time: 5.5 }));
    assert_eq!(kept_place(&engine), 5_500);
    // A pause is kept at once, and so is the place at quitting.
    engine.report(playback(true, 6.0));
    assert_eq!(kept_place(&engine), 6_000);
    engine.report(from("a", Report::Time { time: 8.0 }));
    engine.keep_position();
    assert_eq!(kept_place(&engine), 8_000);
}

#[test]
fn a_track_is_brought_back_quiet_and_where_it_was() {
    let mut engine = Engine::default();
    engine.restore(left_at(90_000));
    let effects = engine.resume(false);
    assert!(address(&effects).contains("watch?v=one"));

    engine.report(from("a", Report::Ready));
    let effects = engine.report(from("a", song("one")));
    assert_eq!(scripts(&effects), ["window.__rwBridge?.run(\"seekTo\",90)"]);
    // The fresh page is at its start, which is not the place to keep.
    engine.report(playback(true, 0.0));
    assert_eq!(kept_place(&engine), 90_000);
    let effects = engine.report(playback(false, 0.0));
    assert_eq!(
        scripts(&effects),
        ["window.__rwBridge?.run(\"pause\",null)"]
    );

    // There: from here on the person decides.
    engine.report(playback(true, 90.0));
    assert!(engine.report(playback(false, 91.0)).is_empty());
    engine.report(from("a", Report::Time { time: 99.0 }));
    assert_eq!(kept_place(&engine), 99_000);
}

#[test]
fn play_pressed_while_a_track_comes_back_starts_it_at_its_place() {
    let mut engine = Engine::default();
    engine.restore(left_at(90_000));
    engine.resume(false);
    engine.report(from("a", Report::Ready));
    engine.command(Command::Toggle);
    let effects = engine.report(from("a", song("one")));
    assert_eq!(
        scripts(&effects),
        [
            "window.__rwBridge?.run(\"seekTo\",90)",
            "window.__rwBridge?.run(\"play\",null)"
        ]
    );
}

#[test]
fn nothing_is_brought_back_once_something_was_chosen() {
    let mut engine = Engine::default();
    engine.restore(left_at(90_000));
    engine.play(video("two"), None, true, false);
    assert!(engine.resume(false).is_empty());
    // And only the first time.
    let mut engine = Engine::default();
    engine.restore(left_at(90_000));
    assert!(!engine.resume(false).is_empty());
    assert!(engine.resume(false).is_empty());
}

#[test]
fn another_account_keeps_the_choices_but_not_the_track() {
    let mut engine = playing();
    engine.command(Command::SetVolume { level: 30 });
    let before = engine.kept().1;
    engine.reset();
    let (kept, revision) = engine.kept();
    assert_eq!(kept.last, None);
    assert_eq!(kept.volume, Some(30));
    assert_ne!(revision, before);
    assert_eq!(engine.view().volume, 30);
    assert!(engine.resume(false).is_empty());
}

#[test]
fn choices_are_kept_and_told_to_a_new_page() {
    let mut engine = playing();
    engine.command(Command::SetVolume { level: 40 });
    engine.command(Command::ToggleMute);
    engine.command(Command::CycleRepeat);
    engine.command(Command::ToggleShuffle);
    let kept = engine.kept().0.clone();
    assert_eq!(kept.volume, Some(40));
    assert!(kept.muted);
    assert_eq!(kept.repeat, Repeat::All);
    assert!(kept.shuffle);

    let mut engine = Engine::default();
    engine.restore(Kept {
        repeat: Repeat::One,
        ..kept
    });
    engine.play(video("one"), None, true, false);
    let effects = engine.report(from("a", Report::Ready));
    assert_eq!(
        scripts(&effects),
        ["window.__rwBridge?.run(\"setVolume\",40)"]
    );
    let effects = engine.report(from(
        "a",
        Report::Volume {
            volume: 100.0,
            muted: false,
        },
    ));
    assert_eq!(
        scripts(&effects),
        ["window.__rwBridge?.run(\"toggleMute\",null)"]
    );
    let effects = engine.report(from("a", Report::Repeat { mode: Repeat::Off }));
    assert_eq!(effects.len(), 2);
    let effects = engine.report(from("a", Report::Shuffle { on: false }));
    assert_eq!(
        scripts(&effects),
        ["window.__rwBridge?.run(\"toggleShuffle\",null)"]
    );
    // What the page says afterwards is only shown.
    assert!(
        engine
            .report(from("a", Report::Shuffle { on: false }))
            .is_empty()
    );
}

#[test]
fn a_rating_is_told_on_for_the_track_that_plays_only() {
    let mut engine = playing();
    engine.rated(&video("two"), Rating::Like);
    assert_eq!(engine.view().rated, None);
    engine.rated(&video("one"), Rating::Like);
    assert_eq!(engine.view().rated, Some(Rating::Like));
    engine.report(from("a", song("two")));
    assert_eq!(engine.view().rated, None);
}

#[test]
fn each_track_is_announced_once_when_it_can_be_heard() {
    let mut engine = playing();
    assert_eq!(engine.announce().unwrap().video_id, video("one"));
    assert!(engine.announce().is_none());

    // Named while paused: not yet.
    engine.report(from(
        "a",
        Report::Playback {
            paused: true,
            time: 3.0,
        },
    ));
    engine.report(from("a", song("two")));
    assert!(engine.announce().is_none());
    engine.report(from(
        "a",
        Report::Playback {
            paused: false,
            time: 0.0,
        },
    ));
    assert_eq!(engine.announce().unwrap().video_id, video("two"));
    assert!(engine.still_news(&video("two")));
    assert!(!engine.still_news(&video("one")));
}

#[test]
fn an_ad_puts_the_announcement_off() {
    let mut engine = playing();
    engine.announce().unwrap();
    engine.report(from("a", Report::Ad { on: true }));
    assert!(!engine.still_news(&video("one")));
    assert!(engine.announce().is_none());
    engine.report(from("a", Report::Ad { on: false }));
    assert_eq!(engine.announce().unwrap().video_id, video("one"));
}

#[test]
fn the_track_of_the_last_launch_is_not_news() {
    let mut engine = Engine::default();
    engine.restore(Kept {
        last: Some(Last {
            video_id: video("one"),
            playlist_id: None,
            elapsed_ms: 0,
        }),
        ..Kept::default()
    });
    engine.resume(false);
    engine.report(from("a", Report::Ready));
    engine.report(from("a", song("one")));
    engine.command(Command::Play);
    engine.report(from(
        "a",
        Report::Playback {
            paused: false,
            time: 0.0,
        },
    ));
    assert!(engine.announce().is_none());
}

fn report_playing(engine: &mut Engine, doc: &str) -> Vec<Effect> {
    engine.report(from(
        doc,
        Report::Playback {
            paused: false,
            time: 1.0,
        },
    ))
}

fn report_paused(engine: &mut Engine, doc: &str) -> Vec<Effect> {
    engine.report(from(
        doc,
        Report::Playback {
            paused: true,
            time: 1.0,
        },
    ))
}

#[test]
fn a_call_pauses_and_its_end_plays_again() {
    let mut engine = playing();
    assert_eq!(
        scripts(&engine.call_started()),
        [r#"window.__rwBridge?.run("pause",null)"#]
    );
    report_paused(&mut engine, "a");
    // Whatever the page starts by itself is stopped.
    assert_eq!(
        scripts(&report_playing(&mut engine, "a")),
        [r#"window.__rwBridge?.run("pause",null)"#]
    );
    report_paused(&mut engine, "a");
    assert!(!engine.view().held);
    assert_eq!(
        scripts(&engine.call_ended(true)),
        [r#"window.__rwBridge?.run("play",null)"#]
    );
}

#[test]
fn without_resume_the_pause_stays() {
    let mut engine = playing();
    engine.call_started();
    report_paused(&mut engine, "a");
    assert!(scripts(&engine.call_ended(false)).is_empty());
    assert!(scripts(&report_playing(&mut engine, "a")).is_empty());
}

#[test]
fn the_person_takes_over_from_a_call() {
    let mut engine = playing();
    engine.call_started();
    report_paused(&mut engine, "a");
    assert_eq!(
        scripts(&engine.command(Command::Toggle)),
        [r#"window.__rwBridge?.run("play",null)"#]
    );
    assert!(scripts(&report_playing(&mut engine, "a")).is_empty());
    assert!(scripts(&engine.call_ended(true)).is_empty());
}

#[test]
fn a_pause_of_ones_own_outlasts_a_call() {
    let mut engine = playing();
    report_paused(&mut engine, "a");
    assert!(scripts(&engine.call_started()).is_empty());
    assert!(scripts(&engine.call_ended(true)).is_empty());
}

#[test]
fn a_track_on_its_way_waits_for_the_end_of_the_call() {
    let mut engine = Engine::default();
    engine.play(video("one"), None, true, false);
    engine.call_started();
    assert!(engine.view().held);
    engine.report(from("a", Report::Ready));
    let loaded = engine.report(from("a", song("one")));
    assert!(scripts(&loaded).is_empty());
    assert_eq!(
        scripts(&report_playing(&mut engine, "a")),
        [r#"window.__rwBridge?.run("pause",null)"#]
    );
    report_paused(&mut engine, "a");
    assert!(engine.view().held);
    assert_eq!(
        scripts(&engine.call_ended(true)),
        [r#"window.__rwBridge?.run("play",null)"#]
    );
    assert!(!engine.view().held);
    assert!(scripts(&report_playing(&mut engine, "a")).is_empty());
}

#[test]
fn a_call_that_ends_before_the_track_comes_up_lets_it_start() {
    let mut engine = Engine::default();
    engine.play(video("one"), None, true, false);
    engine.call_started();
    assert!(scripts(&engine.call_ended(true)).is_empty());
    engine.report(from("a", Report::Ready));
    let loaded = engine.report(from("a", song("one")));
    assert_eq!(scripts(&loaded), [r#"window.__rwBridge?.run("play",null)"#]);
}

#[test]
fn a_pick_during_a_call_plays_at_once() {
    let mut engine = playing();
    engine.call_started();
    engine.play(video("two"), None, true, false);
    engine.report(from("b", Report::Ready));
    let loaded = engine.report(from("b", song("two")));
    assert_eq!(scripts(&loaded), [r#"window.__rwBridge?.run("play",null)"#]);
    assert!(scripts(&report_playing(&mut engine, "b")).is_empty());
}

#[test]
fn turning_the_pause_off_drops_the_way_back() {
    let mut engine = playing();
    engine.call_started();
    report_paused(&mut engine, "a");
    engine.forget_call(false);
    assert!(scripts(&engine.call_ended(true)).is_empty());
    assert!(scripts(&report_playing(&mut engine, "a")).is_empty());
}

#[test]
fn a_chosen_channel_is_named_when_a_signed_in_page_loads() {
    let mut engine = Engine::default();
    engine.act_as(Some("123".parse().unwrap()));
    let url = address(&engine.play(video("one"), None, false, true));
    assert!(url.contains("&pageid=123&next="), "{url}");
    // A guest has no channels.
    let url = address(&engine.play(video("two"), None, false, false));
    assert!(!url.contains("pageid"), "{url}");
    engine.act_as(None);
    let url = address(&engine.play(video("three"), None, false, true));
    assert!(!url.contains("pageid"), "{url}");
}

#[test]
fn an_episode_is_by_its_channel_unless_the_host_is_asked_for() {
    let mut engine = playing();
    let episode = |id: &str| Report::Song {
        video_id: id.to_owned(),
        playlist_id: None,
        title: "Випуск".to_owned(),
        author: "Ведучий".to_owned(),
        seconds: Some(60.0),
        artwork: None,
        video_type: Some("MUSIC_VIDEO_TYPE_PODCAST_EPISODE".to_owned()),
        owner: Some("Канал".to_owned()),
    };
    let artist = |engine: &Engine| engine.view().song.clone().unwrap().artist;

    engine.report(from("a", episode("first")));
    assert_eq!(artist(&engine), "Канал");
    engine.show_host(true);
    engine.report(from("a", episode("second")));
    assert_eq!(artist(&engine), "Ведучий");
}

fn refused(id: &str) -> Report {
    Report::Unavailable {
        video_id: id.to_owned(),
    }
}

fn skip_of(effects: &[Effect]) -> Option<u64> {
    effects.iter().find_map(|effect| match effect {
        Effect::Skip { ticket, .. } => Some(*ticket),
        _ => None,
    })
}

#[test]
fn a_track_that_cannot_be_played_is_passed_after_a_moment() {
    let mut engine = playing();
    engine.report(from("a", queued(vec![row("one", true), row("two", false)])));
    let ticket = skip_of(&engine.report(from("a", refused("one")))).unwrap();
    assert_eq!(
        scripts(&engine.skip_due(ticket)),
        ["window.__rwBridge?.run(\"next\",null)"]
    );
    assert!(engine.skip_due(ticket).is_empty());
}

#[test]
fn what_the_person_does_first_takes_the_place_of_the_move() {
    let mut engine = playing();
    engine.report(from("a", queued(vec![row("one", true), row("two", false)])));
    let ticket = skip_of(&engine.report(from("a", refused("one")))).unwrap();
    engine.command(Command::Pause);
    assert!(engine.skip_due(ticket).is_empty());
}

#[test]
fn nothing_is_passed_at_the_end_or_when_the_whole_queue_refuses() {
    let mut engine = playing();
    engine.report(from("a", queued(vec![row("one", false), row("two", true)])));
    assert_eq!(skip_of(&engine.report(from("a", refused("two")))), None);

    let mut engine = playing();
    engine.report(from("a", Report::Repeat { mode: Repeat::All }));
    engine.report(from("a", queued(vec![row("one", true), row("two", false)])));
    assert!(skip_of(&engine.report(from("a", refused("one")))).is_some());
    // The second in a row is all there is.
    assert_eq!(skip_of(&engine.report(from("a", refused("two")))), None);
}

#[test]
fn what_played_when_the_network_went_is_loaded_again_where_it_was() {
    let mut engine = playing();
    engine.report(from(
        "a",
        Report::Playback {
            paused: false,
            time: 42.0,
        },
    ));
    assert!(engine.network(false).is_empty());
    let effects = engine.network(true);
    assert_eq!(
        address(&effects),
        "https://music.youtube.com/watch?v=one&list=RDAMVMone"
    );
    engine.report(from("b", Report::Ready));
    let effects = engine.report(from("b", song("one")));
    assert_eq!(
        scripts(&effects),
        [
            "window.__rwBridge?.run(\"seekTo\",42)",
            "window.__rwBridge?.run(\"play\",null)"
        ]
    );
    // Once is enough, and a pause is left alone.
    assert!(engine.network(true).is_empty());
    engine.report(from(
        "b",
        Report::Playback {
            paused: true,
            time: 42.0,
        },
    ));
    engine.network(false);
    assert!(engine.network(true).is_empty());
}

/// Lets `turns` turns of listening pass, with nothing said by the page.
fn silent(engine: &mut Engine, turns: u8) -> Vec<Effect> {
    let mut effects = Vec::new();
    for _ in 0..turns {
        engine.listen();
        effects.extend(engine.listened());
    }
    effects
}

#[test]
fn a_page_that_stops_speaking_while_it_plays_is_loaded_again_where_it_was() {
    let mut engine = playing();
    engine.report(from("a", Report::Time { time: 42.0 }));
    assert!(matches!(engine.listen(), Some(Effect::Listen { .. })));
    // Asked for once at a time.
    assert!(engine.listen().is_none());
    // The page spoke since, so all is well.
    engine.report(from("a", Report::Time { time: 43.0 }));
    assert!(engine.listened().is_empty());
    assert!(silent(&mut engine, 2).is_empty());

    let effects = silent(&mut engine, 1);
    assert_eq!(
        address(&effects),
        "https://music.youtube.com/watch?v=one&list=RDAMVMone"
    );
    engine.report(from("b", Report::Ready));
    let effects = engine.report(from("b", song("one")));
    assert_eq!(
        scripts(&effects),
        [
            "window.__rwBridge?.run(\"seekTo\",43)",
            "window.__rwBridge?.run(\"play\",null)"
        ]
    );
}

#[test]
fn a_quiet_page_is_left_alone_while_nothing_is_expected_of_it() {
    let mut engine = playing();
    engine.report(from(
        "a",
        Report::Playback {
            paused: true,
            time: 7.0,
        },
    ));
    assert!(engine.listen().is_none());
    // A pause of what is paused changes nothing, so no answer is due.
    engine.command(Command::Pause);
    assert!(engine.listen().is_none());
    // A play is answered by a living page.
    engine.command(Command::Toggle);
    assert!(!address(&silent(&mut engine, 3)).is_empty());
}

#[test]
fn a_page_that_waits_a_minute_for_its_sound_is_loaded_again() {
    let mut engine = playing();
    engine.report(from("a", Report::Time { time: 42.0 }));
    engine.report(from("a", Report::Buffering { on: true }));
    // A slow network is given far longer than a frozen page.
    assert!(silent(&mut engine, 11).is_empty());
    assert!(!address(&silent(&mut engine, 1)).is_empty());
}

#[test]
fn waiting_for_sound_without_a_network_is_left_to_its_return() {
    let mut engine = playing();
    engine.report(from("a", Report::Buffering { on: true }));
    engine.network(false);
    assert!(silent(&mut engine, 20).is_empty());
    assert!(!address(&engine.network(true)).is_empty());
}

#[test]
fn a_page_that_freezes_again_and_again_is_given_up() {
    let mut engine = playing();
    for doc in ["b", "c"] {
        assert!(!address(&silent(&mut engine, 3)).is_empty());
        engine.report(from(doc, Report::Ready));
        engine.report(from(doc, song("one")));
        engine.report(from(
            doc,
            Report::Playback {
                paused: false,
                time: 0.0,
            },
        ));
    }
    assert!(silent(&mut engine, 3).is_empty());
    assert!(engine.view().paused);
    assert_eq!(
        engine.view().problem.as_ref().map(|problem| problem.kind),
        Some(ProblemKind::Timeout)
    );
    assert!(engine.listen().is_none());
}

const NEXT: &str = "window.__rwBridge?.run(\"next\",null)";

fn blocked_song(id: &str) -> Blocked {
    Blocked::Song {
        video_id: video(id),
        name: String::new(),
    }
}

fn heard() -> Report {
    Report::Playback {
        paused: false,
        time: 0.1,
    }
}

#[test]
fn a_blocked_track_is_moved_past_once_as_it_comes_up() {
    let mut engine = playing();
    assert!(scripts(&engine.block(vec![blocked_song("two")], true)).is_empty());
    assert_eq!(scripts(&engine.report(from("a", song("two")))), [NEXT]);
    assert!(scripts(&engine.report(from("a", heard()))).is_empty());
    assert!(scripts(&engine.report(from("a", song("three")))).is_empty());

    // Going back goes on back.
    engine.command(Command::Previous);
    assert_eq!(
        scripts(&engine.report(from("a", song("two")))),
        ["window.__rwBridge?.run(\"previous\",null)"]
    );
}

#[test]
fn a_blocked_artist_is_known_by_name_in_any_case() {
    let mut engine = playing();
    let artist = |name: &str| Blocked::Artist {
        browse_id: None,
        name: name.to_owned(),
    };
    assert!(scripts(&engine.block(vec![artist("Океан")], true)).is_empty());
    assert_eq!(
        scripts(&engine.block(vec![artist("океан ельзи")], true)),
        [NEXT]
    );
}

#[test]
fn an_unwanted_row_ahead_is_taken_out_without_a_word() {
    let mut engine = playing();
    engine.block(vec![blocked_song("two")], true);
    let rows = vec![row("one", true), row("two", false), row("three", false)];
    assert_eq!(
        scripts(&engine.report(from("a", queued(rows)))),
        ["window.__rwBridge?.run(\"remove\",4,\"two\")"]
    );
    engine.report(from("a", Report::Removed));
    assert_eq!(engine.view().queue_change, None);
    // A removal the person asks for is told as ever.
    engine.report(from("a", Report::Removed));
    assert!(engine.view().queue_change.is_some());
}

#[test]
fn a_disliked_track_is_moved_past_unless_the_person_picked_it() {
    let mut engine = playing();
    engine.block(Vec::new(), true);
    assert_eq!(
        scripts(&engine.rated(&video("one"), Rating::Dislike)),
        [NEXT]
    );

    assert!(scripts(&engine.known_rating(&video("two"), Rating::Dislike)).is_empty());
    assert_eq!(scripts(&engine.report(from("a", song("two")))), [NEXT]);

    engine.play(video("two"), None, false, false);
    engine.report(from("b", Report::Ready));
    assert_eq!(
        scripts(&engine.report(from("b", song("two")))),
        ["window.__rwBridge?.run(\"play\",null)"]
    );

    let mut off = playing();
    off.block(Vec::new(), false);
    assert!(scripts(&off.rated(&video("one"), Rating::Dislike)).is_empty());
}

#[test]
fn with_nothing_to_move_on_to_it_stops_and_says_why() {
    let mut engine = playing();
    engine.report(from("a", queued(vec![row("one", true)])));
    let effects = engine.block(vec![blocked_song("one")], true);
    assert_eq!(
        scripts(&effects),
        ["window.__rwBridge?.run(\"pause\",null)"]
    );
    assert_eq!(
        engine.view().problem.map(|problem| problem.kind),
        Some(ProblemKind::Unwanted)
    );
    // Pressing play only pauses it again.
    engine.command(Command::Play);
    let effects = engine.report(from("a", heard()));
    assert_eq!(
        scripts(&effects),
        ["window.__rwBridge?.run(\"pause\",null)"]
    );
}
