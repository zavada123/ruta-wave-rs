//! Looking things up in an answer without trusting its shape.

use serde_json::Value;

/// The array at `path`, or nothing.
pub(crate) fn list<'a>(value: &'a Value, path: &str) -> &'a [Value] {
    value
        .pointer(path)
        .and_then(Value::as_array)
        .map_or(&[], Vec::as_slice)
}

/// The string at `path`.
pub(crate) fn string<'a>(value: &'a Value, path: &str) -> Option<&'a str> {
    value.pointer(path).and_then(Value::as_str)
}

/// The words of a text object, `None` when there are none.
pub(crate) fn text(value: &Value) -> Option<String> {
    let joined: String = match value.get("runs").and_then(Value::as_array) {
        Some(runs) => runs.iter().filter_map(|run| string(run, "/text")).collect(),
        None => string(value, "/simpleText")?.to_owned(),
    };
    (!joined.is_empty()).then_some(joined)
}

/// The words of the text object at `path`.
pub(crate) fn text_at(value: &Value, path: &str) -> Option<String> {
    value.pointer(path).and_then(text)
}
