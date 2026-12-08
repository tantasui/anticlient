use crate::agy::AgyError;
use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::env;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_IMAGE_BYTES: usize = 25 * 1024 * 1024; // 25 MB

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageAttachment {
    /// Path accessible to `agy` (staged inside the attachments workspace directory).
    pub path: String,
    /// Display file name.
    pub name: String,
    /// Detected MIME type (e.g. `image/png`).
    pub mime_type: String,
    /// Inline `data:image/...;base64,...` URL for instant thumbnail rendering.
    pub data_url: String,
    /// File size in bytes.
    pub size_bytes: u64,
}

/// Returns the local directory where pasted and uploaded reference images are staged,
/// creating it if it does not yet exist.
///
/// This directory is automatically passed via `--add-dir` when spawning `agy`, ensuring
/// the CLI agent has read access to reference images even when attached mid-session.
pub fn ensure_attachments_dir() -> Result<PathBuf, AgyError> {
    let base = if let Ok(xdg) = env::var("XDG_CACHE_HOME") {
        let trimmed = xdg.trim();
        if !trimmed.is_empty() {
            PathBuf::from(trimmed)
        } else {
            default_cache_root()
        }
    } else {
        default_cache_root()
    };

    let dir = base.join("anticlient").join("attachments");
    std::fs::create_dir_all(&dir).map_err(AgyError::AttachmentIo)?;
    Ok(dir)
}

fn default_cache_root() -> PathBuf {
    if let Ok(home) = env::var("HOME") {
        let trimmed = home.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed).join(".cache");
        }
    }
    env::temp_dir()
}

fn mime_from_extension(ext: &str) -> Option<&'static str> {
    match ext.to_ascii_lowercase().as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        "bmp" => Some("image/bmp"),
        "svg" => Some("image/svg+xml"),
        "tif" | "tiff" => Some("image/tiff"),
        "ico" => Some("image/x-icon"),
        _ => None,
    }
}

fn extension_from_mime(mime: &str) -> Option<&'static str> {
    match mime.trim().to_ascii_lowercase().as_str() {
        "image/png" => Some("png"),
        "image/jpeg" | "image/jpg" => Some("jpg"),
        "image/webp" => Some("webp"),
        "image/gif" => Some("gif"),
        "image/bmp" => Some("bmp"),
        "image/svg+xml" => Some("svg"),
        "image/tiff" => Some("tiff"),
        "image/x-icon" | "image/vnd.microsoft.icon" => Some("ico"),
        _ => None,
    }
}

fn sanitize_filename(raw: &str, fallback_ext: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '.' || ch == '-' || ch == '_' {
                ch
            } else {
                '_'
            }
        })
        .collect();

    let trimmed = cleaned.trim_matches('_').trim_matches('.');
    if trimmed.is_empty() {
        format!("image.{fallback_ext}")
    } else if Path::new(trimmed).extension().is_none() {
        format!("{trimmed}.{fallback_ext}")
    } else {
        trimmed.to_string()
    }
}

fn unique_staged_path(dir: &Path, safe_name: &str) -> PathBuf {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    dir.join(format!("{stamp}-{safe_name}"))
}

/// Loads an image file selected from disk, stages a copy into the `anticlient`
/// attachments workspace directory so `agy` can always read it without outside-workspace
/// permission prompts, and returns its metadata + thumbnail `data_url`.
pub async fn stage_disk_image(source_path: &str) -> Result<ImageAttachment, AgyError> {
    let src = Path::new(source_path.trim());
    if !src.is_file() {
        return Err(AgyError::InvalidAttachment(format!(
            "Image file not found: {}",
            src.display()
        )));
    }

    let ext = src
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("");
    let mime_type = mime_from_extension(ext).ok_or_else(|| {
        AgyError::InvalidAttachment(format!(
            "Unsupported image extension '{}'. Supported: png, jpg, jpeg, webp, gif, bmp, svg, tiff",
            ext
        ))
    })?;

    let metadata = tokio::fs::metadata(src)
        .await
        .map_err(AgyError::AttachmentIo)?;
    if metadata.len() as usize > MAX_IMAGE_BYTES {
        return Err(AgyError::InvalidAttachment(
            "Image exceeds maximum size limit of 25 MB".to_string(),
        ));
    }

    let bytes = tokio::fs::read(src).await.map_err(AgyError::AttachmentIo)?;
    if bytes.len() > MAX_IMAGE_BYTES {
        return Err(AgyError::InvalidAttachment(
            "Image exceeds maximum size limit of 25 MB".to_string(),
        ));
    }

    let original_name = src
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("image.png");
    let safe_name = sanitize_filename(original_name, ext);

    let cache_dir = ensure_attachments_dir()?;
    let staged_path = if src.starts_with(&cache_dir) {
        src.to_path_buf()
    } else {
        let dest = unique_staged_path(&cache_dir, &safe_name);
        tokio::fs::write(&dest, &bytes)
            .await
            .map_err(AgyError::AttachmentIo)?;
        dest
    };

    let encoded = BASE64_STANDARD.encode(&bytes);
    let data_url = format!("data:{mime_type};base64,{encoded}");

    Ok(ImageAttachment {
        path: staged_path.to_string_lossy().into_owned(),
        name: original_name.to_string(),
        mime_type: mime_type.to_string(),
        data_url,
        size_bytes: bytes.len() as u64,
    })
}

/// Decodes a base64-encoded image from clipboard paste or drag-and-drop, saves it
/// into the `anticlient` attachments workspace directory, and returns its metadata.
pub async fn save_base64_image(
    file_name: &str,
    mime_type: &str,
    data_base64: &str,
) -> Result<ImageAttachment, AgyError> {
    let raw_b64 = match data_base64.split_once(";base64,") {
        Some((_, b64)) => b64.trim(),
        None => data_base64.trim(),
    };

    let fallback_ext = extension_from_mime(mime_type)
        .or_else(|| {
            Path::new(file_name)
                .extension()
                .and_then(|e| e.to_str())
                .and_then(|ext| mime_from_extension(ext).map(|_| ext))
        })
        .ok_or_else(|| {
            AgyError::InvalidAttachment(format!(
                "Unsupported image type '{}'. Supported: PNG, JPEG, WebP, GIF, BMP, SVG, TIFF",
                mime_type
            ))
        })?;

    let resolved_mime = mime_from_extension(fallback_ext)
        .or_else(|| {
            if mime_type.starts_with("image/") {
                Some("image/png")
            } else {
                None
            }
        })
        .ok_or_else(|| AgyError::InvalidAttachment("Unsupported image format".to_string()))?;

    let bytes = BASE64_STANDARD
        .decode(raw_b64)
        .map_err(|err| AgyError::InvalidAttachment(format!("Invalid base64 image data: {err}")))?;

    if bytes.is_empty() {
        return Err(AgyError::InvalidAttachment(
            "Attached image is empty".to_string(),
        ));
    }
    if bytes.len() > MAX_IMAGE_BYTES {
        return Err(AgyError::InvalidAttachment(
            "Image exceeds maximum size limit of 25 MB".to_string(),
        ));
    }

    let safe_name = sanitize_filename(file_name, fallback_ext);
    let cache_dir = ensure_attachments_dir()?;
    let dest = unique_staged_path(&cache_dir, &safe_name);

    tokio::fs::write(&dest, &bytes)
        .await
        .map_err(AgyError::AttachmentIo)?;

    let normalized_b64 = BASE64_STANDARD.encode(&bytes);
    let data_url = format!("data:{resolved_mime};base64,{normalized_b64}");

    Ok(ImageAttachment {
        path: dest.to_string_lossy().into_owned(),
        name: safe_name,
        mime_type: resolved_mime.to_string(),
        data_url,
        size_bytes: bytes.len() as u64,
    })
}

/// Saves raw PNG/image bytes (e.g. from the native GTK system clipboard) into the
/// `anticlient` attachments workspace directory and returns its metadata + thumbnail `data_url`.
pub async fn save_raw_image_bytes(
    file_name: &str,
    mime_type: &str,
    bytes: &[u8],
) -> Result<ImageAttachment, AgyError> {
    if bytes.is_empty() {
        return Err(AgyError::InvalidAttachment(
            "Clipboard image is empty".to_string(),
        ));
    }
    if bytes.len() > MAX_IMAGE_BYTES {
        return Err(AgyError::InvalidAttachment(
            "Image exceeds maximum size limit of 25 MB".to_string(),
        ));
    }

    let ext = extension_from_mime(mime_type).unwrap_or("png");
    let resolved_mime = mime_from_extension(ext).unwrap_or("image/png");
    let safe_name = sanitize_filename(file_name, ext);
    let cache_dir = ensure_attachments_dir()?;
    let dest = unique_staged_path(&cache_dir, &safe_name);

    tokio::fs::write(&dest, bytes)
        .await
        .map_err(AgyError::AttachmentIo)?;

    let encoded = BASE64_STANDARD.encode(bytes);
    let data_url = format!("data:{resolved_mime};base64,{encoded}");

    Ok(ImageAttachment {
        path: dest.to_string_lossy().into_owned(),
        name: safe_name,
        mime_type: resolved_mime.to_string(),
        data_url,
        size_bytes: bytes.len() as u64,
    })
}

/// Decodes percent-encoded `file:///...` URIs copied from Ubuntu Files (Nautilus).
pub fn file_uri_to_path(uri: &str) -> Option<String> {
    let trimmed = uri.trim();
    let raw_path = trimmed.strip_prefix("file://")?;
    let mut out = Vec::with_capacity(raw_path.len());
    let bytes = raw_path.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push((h << 4) | l);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).ok()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

pub fn is_supported_image_path(path: &str) -> bool {
    Path::new(path.trim())
        .extension()
        .and_then(|e| e.to_str())
        .and_then(mime_from_extension)
        .is_some()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn saves_and_stages_base64_png() {
        // 1x1 transparent PNG
        let tiny_png_b64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
        let saved = save_base64_image("mockup.png", "image/png", tiny_png_b64)
            .await
            .expect("should save valid png");
        assert!(Path::new(&saved.path).is_file());
        assert_eq!(saved.mime_type, "image/png");
        assert!(saved.data_url.starts_with("data:image/png;base64,"));
        let _ = tokio::fs::remove_file(&saved.path).await;
    }
}
