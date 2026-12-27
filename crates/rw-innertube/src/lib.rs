//! Client for the `YouTube Music` web API, as the site itself calls it.
//!
//! Answers are read defensively: an item of an unknown shape is skipped, never guessed.

mod account;
mod client;
mod entity;
mod items;
mod json;
mod library;
mod next;
mod page;
mod playlists;
mod search;
#[cfg(test)]
mod tests;

pub use client::{Client, Credentials, Error, Picture};
