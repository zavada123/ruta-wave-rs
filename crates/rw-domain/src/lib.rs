//! Core types of `RutaWave`. No input or output happens here.

pub mod account;
pub mod artwork;
pub mod catalog;
mod google_domains;
mod id;
mod link;
pub mod playlist;
pub mod release;
pub mod sign_in;
pub mod tint;

pub use id::{BrowseId, ChannelId, InvalidId, PageId, PlaylistId, VideoId};
pub use link::{LinkSection, MusicLink};
