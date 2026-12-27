//! The colours the window takes from the cover of the current track.

use std::io::Cursor;

use image::{ImageReader, Limits};
use rw_domain::tint::{Rgb, Tint, tint};
use rw_innertube::Client;
use tauri::{AppHandle, Manager};

/// No cover is wider or higher than this; a picture that says it is, is not decoded.
const MAX_SIDE: u32 = 2048;
/// The side of the copy that is averaged.
const SAMPLE: u32 = 32;

/// The average colour of a JPEG or PNG picture.
fn average(bytes: &[u8]) -> Option<Rgb> {
    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .ok()?;
    let mut limits = Limits::default();
    limits.max_image_width = Some(MAX_SIDE);
    limits.max_image_height = Some(MAX_SIDE);
    reader.limits(limits);
    let small = reader
        .decode()
        .ok()?
        .thumbnail_exact(SAMPLE, SAMPLE)
        .into_rgb8();
    let mut sums = [0.0_f64; 3];
    for pixel in small.pixels() {
        for (sum, part) in sums.iter_mut().zip(pixel.0) {
            *sum += f64::from(part);
        }
    }
    let full = f64::from(SAMPLE * SAMPLE) * f64::from(u8::MAX);
    Some(sums.map(|sum| sum / full))
}

/// The colours for the cover at `address`; `None` when it cannot be had.
#[tauri::command]
pub(crate) async fn artwork_tint(app: AppHandle, address: String) -> Option<Tint> {
    let picture = app.state::<Client>().picture(&address).await.ok()?;
    average(&picture.bytes).map(tint)
}

#[cfg(test)]
mod tests {
    use std::io::Cursor;

    use image::{ImageFormat, Rgb, RgbImage};

    use super::average;

    fn picture(format: ImageFormat, colour: [u8; 3]) -> Vec<u8> {
        let mut bytes = Cursor::new(Vec::new());
        RgbImage::from_pixel(64, 48, Rgb(colour))
            .write_to(&mut bytes, format)
            .expect("a picture in memory");
        bytes.into_inner()
    }

    #[test]
    fn averages_a_cover() {
        for format in [ImageFormat::Png, ImageFormat::Jpeg] {
            let [red, green, blue] =
                average(&picture(format, [255, 0, 0])).expect("the picture to be read");
            assert!(red > 0.98 && green < 0.02 && blue < 0.02, "{format:?}");
        }
        assert_eq!(average(b"not a picture"), None);
    }
}
