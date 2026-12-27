//! Core types of `RutaWave`. No input or output happens here.

pub mod artwork;
pub mod catalog;
mod google_domains;
mod id;
pub mod playlist;
pub mod sign_in;

pub use id::{BrowseId, InvalidId, PlaylistId, VideoId};
