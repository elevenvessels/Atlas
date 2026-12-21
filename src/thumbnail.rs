use crate::{err, Result, MAX_FILE};
use std::{fs, io::{Cursor, Read, Write}, path::Path, time::{SystemTime, UNIX_EPOCH}};

// Managed asset names are immutable. Change this directory when the filter changes.
const CACHE: &str = "thumbs-v1";
const EDGE: usize = 288;
const LIMIT: usize = 64 * 1024 * 1024;

pub fn load(root: &Path, file: &str) -> Result<Vec<u8>> {
    let source = fs::File::open(root.join("assets").join(file)).map_err(err)?;
    let dir = root.join(CACHE);
    let path = dir.join(format!("{file}.png"));
    if let Ok(cache) = fs::File::open(&path) {
        let mut data = Vec::new();
        if cache.take(512 * 1024).read_to_end(&mut data).is_ok()
            && data.ends_with(b"IEND\xaeB\x60\x82") && crate::validate_png(&data).is_ok() {
            return Ok(data);
        }
    }
    let mut data = Vec::new();
    source.take(MAX_FILE + 1).read_to_end(&mut data).map_err(err)?;
    if data.len() as u64 > MAX_FILE { return Err("Файл слишком большой.".into()); }
    let (_,thumb) = generate(&data)?;
    cache(root,file,&thumb);
    Ok(thumb)
}

pub fn cache(root:&Path,file:&str,thumb:&[u8]) {
    let dir = root.join(CACHE);
    let path = dir.join(format!("{file}.png"));
    // Cache failure must not block viewing or modify the original.
    if fs::create_dir_all(&dir).is_ok() {
        let stamp = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
        let temp = dir.join(format!("{file}-{}-{stamp}.tmp",std::process::id()));
        if let Ok(mut out) = fs::File::create_new(&temp) {
            let written = out.write_all(thumb);
            drop(out);
            if written.is_err() || fs::rename(&temp, &path).is_err() {
                let _ = fs::remove_file(temp);
            }
        }
    }
}

pub fn generate(data:&[u8]) -> Result<(&'static str,Vec<u8>)> {
    scaled(data, EDGE)
}

// Limit each of the two detail slots to 64 MiB of estimated RGBA pixels.
// The viewer, eyedropper and stored originals always use the source bytes.
pub fn board_detail(data:Vec<u8>)->Result<Vec<u8>> {
    let (w,h)=if data.starts_with(b"\x89PNG") {
        png::Decoder::new(Cursor::new(&data)).read_info().map_err(err)?.info().size()
    }else{
        image::ImageReader::new(Cursor::new(&data)).with_guessed_format()
            .map_err(err)?.into_dimensions().map_err(err)?
    };
    if u64::from(w)*u64::from(h)>LIMIT as u64/4 {
        return Ok(scaled(&data,4096)?.1);
    }
    Ok(data)
}

pub fn scaled(data:&[u8],edge:usize)->Result<(&'static str,Vec<u8>)> {
    use image::{ImageDecoder, ImageFormat, ImageReader, DynamicImage, Limits};
    let format=image::guess_format(data).map_err(|_|"Неизвестный формат изображения.")?;
    let ext=match format {
        ImageFormat::Png => return Ok(("png",resize(data,edge)?)),
        ImageFormat::Jpeg => "jpg",
        ImageFormat::WebP => "webp",
        _ => return Err("Поддерживаются PNG, JPEG и WebP.".into())
    };
    let mut limits=Limits::default();
    limits.max_alloc=Some(LIMIT as u64);
    let mut reader=ImageReader::with_format(Cursor::new(data),format);
    reader.limits(limits);
    let mut decoder=reader.into_decoder().map_err(err)?;
    if decoder.total_bytes()>LIMIT as u64 {return Err("Слишком большие размеры изображения.".into());}
    let orientation=decoder.orientation().map_err(err)?;
    let mut img=DynamicImage::from_decoder(decoder).map_err(err)?;
    img.apply_orientation(orientation);
    if img.width().max(img.height())>edge as u32 {
        img=img.thumbnail(edge as u32,edge as u32);
    }
    let pixels=img.to_rgba8();
    let mut out=Vec::new();
    let mut encoder=png::Encoder::new(&mut out,pixels.width(),pixels.height());
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_compression(png::Compression::Fast);
    encoder.write_header().map_err(err)?.write_image_data(&pixels).map_err(err)?;
    Ok((ext,out))
}

fn resize(data: &[u8],edge:usize) -> Result<Vec<u8>> {
    let mut decoder = png::Decoder::new_with_limits(Cursor::new(data),png::Limits{bytes:LIMIT});
    decoder.set_transformations(png::Transformations::normalize_to_color8());
    let mut reader = decoder.read_info().map_err(err)?;
    let len = reader.output_buffer_size().filter(|n| *n <= LIMIT).ok_or("Слишком большие размеры PNG.")?;
    let mut pixels = vec![0;len];
    let frame = reader.next_frame(&mut pixels).map_err(err)?;
    let (w,h) = (frame.width as usize, frame.height as usize);
    if w.max(h) <= edge && data.len() < 512 * 1024 { return Ok(data.to_vec()); }
    let scale = w.max(h).max(edge);
    let (tw,th) = ((w*edge/scale).max(1),(h*edge/scale).max(1));
    let n = frame.color_type.samples();
    let colors = if n <= 2 { 1 } else { 3 };
    let mut small = Vec::with_capacity(tw*th*n);
    // Area average with premultiplied alpha for transparent edges.
    for y in 0..th {
        for x in 0..tw {
            let mut sum = [0u64;3];
            let mut weight = 0u64;
            let mut count = 0;
            for sy in y*h/th..(y+1)*h/th {
                let row = &pixels[(sy*w+x*w/tw)*n..(sy*w+(x+1)*w/tw)*n];
                for p in row.chunks_exact(n) {
                    let alpha = if n%2==0 { p[n-1] as u64 } else { 1 };
                    for c in 0..colors { sum[c]+=alpha*p[c] as u64; }
                    weight+=alpha;
                    count+=1;
                }
            }
            for s in &sum[..colors] { small.push(((s+weight/2)/weight.max(1)) as u8); }
            if n%2==0 { small.push(((weight+count/2)/count) as u8); }
        }
    }
    let mut out = Vec::new();
    let mut encoder = png::Encoder::new(&mut out,tw as u32,th as u32);
    encoder.set_color(frame.color_type);
    encoder.set_compression(png::Compression::Fast);
    encoder.write_header().map_err(err)?.write_image_data(&small).map_err(err)?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn dimensions_and_transparency() {
        for (w,h,dims) in [(576,2,(288,1)),(2,576,(1,288)),(2,1,(2,1))] {
            let mut input = Vec::new();
            let mut encoder = png::Encoder::new(&mut input,w,h);
            encoder.set_color(png::ColorType::Rgba);
            let pixels = [255,0,0,255,0,255,0,0].repeat((w*h/2) as usize);
            encoder.write_header().unwrap().write_image_data(&pixels).unwrap();
            let large=scaled(&input,1024).unwrap().1;
            let info=png::Decoder::new(Cursor::new(large)).read_info().unwrap();
            assert_eq!(info.info().size(),(w,h));
            let output = resize(&input,EDGE).unwrap();
            let mut reader = png::Decoder::new(Cursor::new(output)).read_info().unwrap();
            let mut data = vec![0; reader.output_buffer_size().unwrap()];
            let frame = reader.next_frame(&mut data).unwrap();
            assert_eq!((frame.width,frame.height),dims);
            if w==2 && h==1 { assert_eq!(data,pixels); }
            else { assert_eq!(&data[..4], &[255,0,0,128]); }
        }
        assert!(resize(b"invalid",EDGE).is_err());
    }
}
