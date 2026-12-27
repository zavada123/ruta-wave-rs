//! The colour the window takes from a cover: its hue, kept dark and soft enough that the
//! text stays readable on it.

use serde::Serialize;
use specta::Type;

const MAX_SATURATION: f64 = 0.45;
const DARKEST: f64 = 0.18;
const LIGHTEST: f64 = 0.28;
/// How much lighter the top of a page's header is than the window.
const HEADER_LIFT: f64 = 0.15;

/// The colours taken from a cover, as `#rrggbb`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Tint {
    /// The window's.
    pub base: String,
    /// The top of the header of an album or a playlist.
    pub header_top: String,
}

/// A colour as red, green and blue, each from 0 to 1.
pub type Rgb = [f64; 3];

/// The colour as hue, from 0 to 6, saturation and brightness.
fn hsb([red, green, blue]: Rgb) -> (f64, f64, f64) {
    let [red, green, blue] = [red, green, blue].map(|part| part.clamp(0.0, 1.0));
    let high = red.max(green).max(blue);
    let delta = high - red.min(green).min(blue);
    let hue = if delta <= 0.0 {
        0.0
    } else if red >= high {
        ((green - blue) / delta).rem_euclid(6.0)
    } else if green >= high {
        (blue - red) / delta + 2.0
    } else {
        (red - green) / delta + 4.0
    };
    let saturation = if high <= 0.0 { 0.0 } else { delta / high };
    (hue, saturation, high)
}

fn rgb(hue: f64, saturation: f64, brightness: f64) -> Rgb {
    let chroma = brightness * saturation;
    let middle = chroma * (1.0 - (hue.rem_euclid(2.0) - 1.0).abs());
    let parts = match hue {
        ..1.0 => [chroma, middle, 0.0],
        ..2.0 => [middle, chroma, 0.0],
        ..3.0 => [0.0, chroma, middle],
        ..4.0 => [0.0, middle, chroma],
        ..5.0 => [middle, 0.0, chroma],
        _ => [chroma, 0.0, middle],
    };
    parts.map(|part| part + brightness - chroma)
}

fn hex(colour: Rgb) -> String {
    #[expect(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "clamped to what a byte holds"
    )]
    let [red, green, blue] = colour.map(|part| (part * 255.0).round().clamp(0.0, 255.0) as u8);
    format!("#{red:02x}{green:02x}{blue:02x}")
}

/// The colours for a cover whose pixels average to `average`.
#[must_use]
pub fn tint(average: Rgb) -> Tint {
    let (hue, saturation, brightness) = hsb(average);
    let saturation = saturation.min(MAX_SATURATION);
    let brightness = brightness.clamp(DARKEST, LIGHTEST);
    Tint {
        base: hex(rgb(hue, saturation, brightness)),
        header_top: hex(rgb(hue, saturation, brightness * (1.0 + HEADER_LIFT))),
    }
}

#[cfg(test)]
mod tests {
    use super::{Tint, tint};

    fn colours(base: &str, header_top: &str) -> Tint {
        Tint {
            base: base.to_owned(),
            header_top: header_top.to_owned(),
        }
    }

    #[test]
    fn keeps_the_hue_and_stays_dark() {
        // A vivid red is dulled and darkened, and stays red.
        assert_eq!(tint([1.0, 0.0, 0.0]), colours("#472727", "#522d2d"));
        assert_eq!(tint([0.0, 0.0, 1.0]), colours("#272747", "#2d2d52"));
        assert_eq!(tint([0.0, 1.0, 1.0]), colours("#274747", "#2d5252"));
    }

    #[test]
    fn black_and_white_are_pulled_into_range() {
        assert_eq!(tint([0.0; 3]), colours("#2e2e2e", "#353535"));
        assert_eq!(tint([1.0; 3]), colours("#474747", "#525252"));
    }

    #[test]
    fn a_colour_in_range_is_kept() {
        let grey = f64::from(0x40_u8) / 255.0;
        assert_eq!(tint([grey; 3]).base, "#404040");
    }
}
