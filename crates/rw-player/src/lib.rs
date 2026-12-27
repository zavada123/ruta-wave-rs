//! The player is the music site itself in a window nobody sees. This crate holds the rules:
//! what that page may report, what it may be told, and what the app knows in between.
//! It does no input or output; the app carries out the [`Effect`]s it asks for.

mod engine;
mod page;
mod report;
#[cfg(test)]
mod tests;
mod title;
mod view;

pub use engine::{Effect, Engine, Kept, Last};
pub use page::is_player_navigation;
pub use report::{PageMessage, QueueRow, Report, RowLink};
pub use view::{
    Blocked, Command, Problem, ProblemKind, Queue, QueueChange, QueueEntry, QueueEvent, Repeat,
    Song, View,
};
