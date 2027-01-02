use crate::{err, valid_file, Result, Storage, MAX_FILE};
use base64::{engine::general_purpose::STANDARD, Engine};
use image::{ImageDecoder, ImageReader};
use std::{
    fs::{self, File},
    io::{BufReader, Cursor, Write},
    path::Path,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;

// Use source metadata even for offscreen cards whose previews have never loaded.
fn dimensions(file: File, png_file: bool) -> Result<(u32, u32)> {
    if file.metadata().map_err(err)?.len() > MAX_FILE { return Err("size".into()); }
    let input = BufReader::new(file);
    let ((w,h),orientation) = if png_file {
        let reader = png::Decoder::new_with_limits(input, png::Limits { bytes: 64 << 20 })
            .read_info().map_err(err)?;
        let info = reader.info();
        let orientation = info.exif_metadata.as_deref()
            .and_then(image::metadata::Orientation::from_exif_chunk)
            .map_or(1, |value|value.to_exif());
        (info.size(),orientation)
    } else {
        let mut decoder = ImageReader::new(input).with_guessed_format()
            .map_err(err)?.into_decoder().map_err(err)?;
        (decoder.dimensions(),decoder.orientation().map_err(err)?.to_exif())
    };
    Ok(if orientation >= 5 { (h,w) } else { (w,h) })
}

#[tauri::command]
pub async fn export_sizes(app: tauri::AppHandle, ids: Vec<i64>) -> Result<Vec<(u32,u32)>> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = app.state::<Storage>();
        let db = store.connection()?;
        let mut query = db.prepare("SELECT file FROM asset WHERE id=?1").map_err(err)?;
        ids.into_iter().map(|id| {
            let name: String = query.query_row([id], |r|r.get(0)).map_err(err)?;
            if !valid_file(&name) { return Err("asset".into()); }
            let file = File::open(store.0.join("assets").join(&name)).map_err(err)?;
            dimensions(file, name.ends_with(".png"))
        }).collect()
    }).await.map_err(err)?
}

// A single JPEG XObject at 144 dpi. Offsets and lengths refer to bytes, not text.
fn pdf(jpeg: &[u8], width: u32, height: u32) -> Vec<u8> {
    let (w,h) = (width as f64 / 2., height as f64 / 2.);
    let page = format!("q\n{w} 0 0 {h} 0 0 cm\n/Board Do\nQ\n");
    let mut data = Vec::with_capacity(jpeg.len()+1024);
    data.extend_from_slice(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n");
    let mut offsets = Vec::new();
    for (i, body) in [
        "<< /Type /Catalog /Pages 2 0 R >>".to_string(),
        "<< /Type /Pages /Count 1 /Kids [3 0 R] >>".to_string(),
        format!("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {w} {h}] /Resources << /XObject << /Board 5 0 R >> >> /Contents 4 0 R >>"),
        format!("<< /Length {} >>\nstream\n{page}endstream",page.len()),
    ].into_iter().enumerate() {
        offsets.push(data.len());
        writeln!(data, "{} 0 obj\n{body}\nendobj", i+1).unwrap();
    }
    offsets.push(data.len());
    writeln!(data, "5 0 obj\n<< /Type /XObject /Subtype /Image /Width {width} /Height {height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length {} >>\nstream",jpeg.len()).unwrap();
    data.extend_from_slice(jpeg);
    data.extend_from_slice(b"\nendstream\nendobj\n");
    let start = data.len();
    data.extend_from_slice(b"xref\n0 6\n0000000000 65535 f \n");
    for offset in offsets { writeln!(data, "{offset:010} 00000 n ").unwrap(); }
    writeln!(data, "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{start}\n%%EOF").unwrap();
    data
}

// Palette exports only accept 1–12 RGB hex values, never arbitrary CSS.
fn palette_bytes(data:&[u8],ext:&str)->Result<Vec<u8>>{
    if data.is_empty() || data.len()>96 {return Err("format".into());}
    let text=std::str::from_utf8(data).map_err(|_|"format")?;
    let mut output=String::new();
    if ext=="css"{output.push_str(":root {\n");}
    for (i,color) in text.lines().enumerate(){
        if i>=12 || color.len()!=7 || !color.starts_with('#') ||
            !color[1..].bytes().all(|b|b.is_ascii_hexdigit()){
            return Err("format".into());
        }
        if ext=="css"{output.push_str(&format!("  --atlas-{}: {color};\n",i+1));}
        else{output.push_str(color);output.push('\n');}
    }
    if ext=="css"{output.push_str("}\n");}
    Ok(output.into_bytes())
}

#[test]
fn palette_formats(){
    let input=b"#1199FF\n#222222\n";
    assert_eq!(palette_bytes(input,"txt").unwrap(),input);
    assert_eq!(palette_bytes(input,"css").unwrap(),b":root {\n  --atlas-1: #1199FF;\n  --atlas-2: #222222;\n}\n");
    assert!(palette_bytes(b"#11FF00\n@import","css").is_err());
    assert!(palette_bytes(&b"#123456\n".repeat(13),"txt").is_err());
}

fn encode(data: Vec<u8>, ext: &str) -> Result<Vec<u8>> {
    if matches!(ext,"css"|"txt"){return palette_bytes(&data,ext);}
    if ext == "html" {
        if data.len() > 64 << 20 { return Err("size".into()); }
        let page = std::str::from_utf8(&data).map_err(|_| "format")?;
        if !page.starts_with("<!doctype html>\n<html lang=\"") || !page.ends_with("</script></body></html>") {
            return Err("format".into());
        }
        return Ok(data);
    }
    let (w,h) = match ext {
        "png" if data.ends_with(b"IEND\xaeB\x60\x82") =>
            png::Decoder::new(Cursor::new(&data)).read_info().map_err(err)?.info().size(),
        "pdf" if data.ends_with(&[0xff,0xd9]) =>
            ImageReader::with_format(Cursor::new(&data),image::ImageFormat::Jpeg)
                .into_dimensions().map_err(err)?,
        _ => return Err("format".into()),
    };
    if w.max(h)>8192 || w as u64*h as u64>16_777_216 { return Err("size".into()); }
    Ok(if ext=="pdf" { pdf(&data,w,h) } else { data })
}

pub(super) fn filename(title: &str, ext: &str) -> String {
    let clean: String = title.chars().take(80).map(|c| {
        if c.is_control() || r#"\/:*?"<>|"#.contains(c) { '_' } else { c }
    }).collect();
    format!("Atlas - {}.{ext}", clean.trim())
}

// Only a path picked by the native dialog is accepted. Never silently change
// the extension after its overwrite confirmation or write inside Atlas data.
fn save(path: &Path, base: &Path, ext: &str, data: &[u8]) -> Result<()> {
    save_stream(path,base,ext,|file|file.write_all(data).map_err(err))
}

pub(super) fn save_stream(path:&Path,base:&Path,ext:&str,write:impl FnOnce(&mut File)->Result<()>)->Result<()> {
    let dir = path.parent().ok_or("path")?.canonicalize().map_err(err)?;
    if !path.extension().is_some_and(|s|s.eq_ignore_ascii_case(ext))
        || path.file_name().is_none_or(|s|s.to_string_lossy().contains(':'))
        || dir.starts_with(base.canonicalize().map_err(err)?) {
        return Err("path".into());
    }
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map_err(err)?.as_nanos();
    let temp = dir.join(format!(".atlas-{}-{stamp}.tmp",std::process::id()));
    let mut file = File::create_new(&temp).map_err(err)?;
    let written = write(&mut file).and_then(|_|file.sync_all().map_err(err));
    drop(file);
    if let Err(e) = written.and_then(|_|fs::rename(&temp,path).map_err(err)) {
        let _ = fs::remove_file(temp);
        return Err(err(e));
    }
    Ok(())
}

#[tauri::command]
pub async fn save_export(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<bool> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else { return Err("format".into()); };
    if data.len()>72<<20 { return Err("size".into()); }
    let header = |key:&str| request.headers().get(key).and_then(|h|h.to_str().ok()).ok_or("header");
    let ext = match header("x-format")? {
        "png" => "png",
        "pdf" => "pdf",
        "html" => "html",
        "css" => "css",
        "txt" => "txt",
        _ => return Err("format".into())
    };
    let name = String::from_utf8(STANDARD.decode(header("x-name")?).map_err(err)?).map_err(err)?;
    let data = data.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = encode(data,ext)?;
        let dialog = app.dialog().file().add_filter(ext.to_uppercase(),&[ext])
            .set_file_name(filename(&name,ext));
        let dialog = if let Some(window) = app.get_webview_window("main") {
            dialog.set_parent(&window)
        } else { dialog };
        let Some(file) = dialog.blocking_save_file() else { return Ok(false); };
        let base = app.path().app_local_data_dir().map_err(err)?;
        save(&file.into_path().map_err(err)?,&base,ext,&bytes)?;
        Ok(true)
    }).await.map_err(err)?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pdf_embeds_image_and_cross_references() {
        let mut jpeg=Vec::new();
        image::codecs::jpeg::JpegEncoder::new(&mut jpeg)
            .encode(&[10;18],3,2,image::ExtendedColorType::Rgb8).unwrap();
        let bytes=encode(jpeg.clone(),"pdf").unwrap();
        assert!(bytes.windows(jpeg.len()).any(|s|s==jpeg));
        assert!(bytes.starts_with(b"%PDF-1.4"));
        let tail=bytes.windows(5).position(|s|s==b"xref\n").unwrap();
        let table=std::str::from_utf8(&bytes[tail..]).unwrap();
        assert!(table.ends_with(&format!("startxref\n{tail}\n%%EOF\n")));
        for (i,line) in table.lines().skip(3).take(5).enumerate() {
            let offset=line[..10].parse::<usize>().unwrap();
            assert!(bytes[offset..].starts_with(format!("{} 0 obj\n",i+1).as_bytes()));
        }
        assert!(encode(jpeg,"png").is_err());
    }

    #[test]
    fn png_roundtrip_and_safe_destination() {
        let mut data=Vec::new();
        png::Encoder::new(&mut data,2,1).write_header().unwrap().write_image_data(&[0,255]).unwrap();
        assert_eq!(encode(data.clone(),"png").unwrap(),data);
        assert!(encode(data[..data.len()-1].to_vec(),"png").is_err());
        let root=Path::new("target").join(format!("export-{}",SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        let base=root.join("workspace");
        fs::create_dir_all(&base).unwrap();
        let out=root.join(filename("../../тест","png"));
        assert_eq!(out.parent(),Some(root.as_path()));
        save(&out,&base,"png",&data).unwrap();
        assert_eq!(dimensions(File::open(&out).unwrap(),true).unwrap(),(2,1));
        assert!(save(&out,&base,"pdf",b"bad").is_err());
        assert!(save(&base.join("1.png"),&base,"png",&data).is_err());
        assert_eq!(fs::read(&out).unwrap(),data);
        fs::remove_dir_all(&root).unwrap();
    }
}
