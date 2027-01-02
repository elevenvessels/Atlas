use super::*;
use std::collections::{BTreeMap, BTreeSet};

const LEGACY: u64 = 128 << 20;
const LIMIT: u64 = 1024 << 20;
const MANIFEST: u64 = 16 << 20;
const MAGIC: &[u8; 8] = b"ATLAS2\r\n";
const INVALID: &str = "Некорректный файл Atlas.";
const LARGE: &str = "Пакет слишком большой. Разделите доску на несколько пространств (до 1 ГиБ, старый формат до 128 МиБ).";

#[derive(Serialize, serde::Deserialize)]
struct Package {
    format: String,
    title: String,
    brief: String,
    emoji: String,
    reference: Option<i64>,
    items: Vec<BoardItem>,
    images: BTreeMap<i64, Picture>,
}
#[derive(Serialize, serde::Deserialize)]
struct Picture {
    name: String,
    tags: String,
    description: String,
    data: String,
    #[serde(default)]
    bytes: u64,
}

impl Package {
    fn sources(&self) -> Result<BTreeSet<i64>> {
        let mut ids: BTreeSet<_> = self.reference.into_iter().collect();
        for p in &self.items {
            if p.asset >= COPY_BASE {
                ids.insert(p.body.as_deref().ok_or(INVALID)?.parse().map_err(err)?);
            } else if p.asset > 0 {
                ids.insert(p.asset);
            }
        }
        if ids.iter().any(|id| !(1..COPY_BASE).contains(id)) {
            return Err(INVALID.into());
        }
        Ok(ids)
    }
}

fn collect_space(store: &Storage, board: i64) -> Result<Package> {
    let mut db = store.connection()?;
    let tx = db.transaction().map_err(err)?;
    let (title,brief,emoji,reference)=tx.query_row(
        "SELECT title,brief,coalesce(m.emoji,''),r.asset FROM workspace w
         LEFT JOIN map_state m ON m.board=w.id LEFT JOIN brief_reference r ON r.board=w.id WHERE w.id=?1",
        [board],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?))).map_err(err)?;
    let mut pkg = Package {
        format: "Atlas/2".into(),
        title,
        brief,
        emoji,
        reference,
        items: read_layout(&tx, Some(board))?,
        images: BTreeMap::new(),
    };

    for id in pkg.sources()? {
        let path = store.0.join("assets").join(store.asset_file(id)?);
        let bytes = fs::metadata(path).map_err(err)?.len();
        if bytes == 0 || bytes > MAX_FILE {
            return Err(INVALID.into());
        }
        let image = tx
            .query_row(
                "SELECT name,tags,description FROM asset WHERE id=?1",
                [id],
                |r| {
                    Ok(Picture {
                        name: r.get(0)?,
                        tags: r.get(1)?,
                        description: r.get(2)?,
                        data: String::new(),
                        bytes,
                    })
                },
            )
            .map_err(err)?;
        pkg.images.insert(id, image);
    }
    Ok(pkg)
}

fn prepare(store: &Storage, board: i64) -> Result<(Package, Vec<u8>, u64)> {
    let pkg = collect_space(store, board)?;
    let mut size = 16 + pkg.images.values().map(|pic| pic.bytes + 32).sum::<u64>();
    if size > LIMIT {
        return Err(LARGE.into());
    }
    let header = serde_json::to_vec(&pkg).map_err(err)?;
    size += header.len() as u64;
    if size > LIMIT || header.len() as u64 > MANIFEST {
        return Err(LARGE.into());
    }
    Ok((pkg, header, size))
}

// A bounded JSON manifest followed by originals in ascending library ID order.
// Each payload ends in its SHA-256 checksum. No user paths are stored.
fn stream(store: &Storage, pkg: &Package, header: &[u8], out: &mut impl Write) -> Result<()> {
    out.write_all(MAGIC)
        .and_then(|_| out.write_all(&(header.len() as u64).to_le_bytes()))
        .and_then(|_| out.write_all(header))
        .map_err(err)?;
    for (&id, pic) in &pkg.images {
        let data = store.original(id)?;
        if data.len() as u64 != pic.bytes {
            return Err(INVALID.into());
        }
        out.write_all(&data)
            .and_then(|_| out.write_all(&Sha256::digest(&data)))
            .map_err(err)?;
    }
    Ok(())
}

fn inspect(input: &mut impl Read, len: u64) -> Result<Package> {
    if len > LIMIT {
        return Err(LARGE.into());
    }
    let mut prefix = [0; 8];
    input.read_exact(&mut prefix).map_err(|_| INVALID)?;
    let modern = &prefix == MAGIC;
    let mut data = if modern {
        let mut length = [0; 8];
        input.read_exact(&mut length).map_err(|_| INVALID)?;
        let size = u64::from_le_bytes(length);
        if size > MANIFEST || size + 16 > len {
            return Err(INVALID.into());
        }
        vec![0; size as usize]
    } else {
        if len > LEGACY {
            return Err(LARGE.into());
        }
        if len < 8 {
            return Err(INVALID.into());
        }
        let mut data = vec![0; len as usize];
        data[..8].copy_from_slice(&prefix);
        data
    };
    let offset = if modern { 0 } else { 8 };
    input.read_exact(&mut data[offset..]).map_err(|_| INVALID)?;
    let pkg: Package = serde_json::from_slice(&data).map_err(|_| INVALID)?;
    if modern {
        let mut total = 16 + data.len() as u64;
        for pic in pkg.images.values() {
            if !(1..=MAX_FILE).contains(&pic.bytes) || !pic.data.is_empty() {
                return Err(INVALID.into());
            }
            total += pic.bytes + 32;
        }
        if total != len || pkg.format != "Atlas/2" {
            return Err(INVALID.into());
        }
    } else if pkg.format != "Atlas/1" {
        return Err(INVALID.into());
    }
    if pkg.title.trim().is_empty()
        || pkg.title.chars().count() > 100
        || pkg.emoji.chars().count() > 32
        || !pkg.sources()?.iter().eq(pkg.images.keys())
    {
        return Err(INVALID.into());
    }
    Ok(pkg)
}

fn unpack(store: &Storage, pkg: Package, input: &mut impl Read) -> Result<i64> {
    let modern = pkg.format == "Atlas/2";
    insert_space(store, pkg, None, |_, pic| {
        if modern {
            let mut bytes = vec![0; pic.bytes as usize];
            let mut digest = [0; 32];
            input
                .read_exact(&mut bytes)
                .and_then(|_| input.read_exact(&mut digest))
                .map_err(|_| INVALID)?;
            if Sha256::digest(&bytes)[..] != digest {
                return Err(INVALID.into());
            }
            Ok(bytes)
        } else {
            if pic.data.len() as u64 > MAX_FILE.div_ceil(3) * 4 {
                return Err(INVALID.into());
            }
            STANDARD.decode(&pic.data).map_err(|_| INVALID.into())
        }
    })
}

// The source stays local. Only the new managed originals are written to disk.
fn duplicate(store: &Storage, board: i64, english: bool) -> Result<i64> {
    let pkg = collect_space(store, board)?;
    let suffix = if english {
        " — copy"
    } else {
        " — копия"
    };
    insert_space(store, pkg, Some(suffix), |id, pic| {
        let data = store.original(id)?;
        if data.len() as u64 != pic.bytes {
            return Err(INVALID.into());
        }
        Ok(data)
    })
}

fn insert_space(
    store: &Storage,
    mut pkg: Package,
    suffix: Option<&str>,
    mut read_image: impl FnMut(i64, &Picture) -> Result<Vec<u8>>,
) -> Result<i64> {
    let mut db = store.connection()?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(err)?;
    let mut files = Vec::new();
    let result = (|| {
        tx.execute("UPDATE space_sequence SET last_id=last_id+1", [])
            .map_err(err)?;
        let candidate = |n: u64| {
            let tail = match suffix {
                Some(label) if n == 1 => label.to_string(),
                Some(label) => format!("{label} {n}"),
                None => format!(" · {n}"),
            };
            let mut stem = pkg.title.chars().take(100).collect::<String>();
            while stem.encode_utf16().count() + tail.encode_utf16().count() > 100 {
                stem.pop();
            }
            format!("{}{tail}", stem.trim_end())
        };
        let mut n = if suffix.is_some() { 1 } else { 2 };
        let mut title = candidate(n);
        while tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM workspace WHERE title=?1)",
                [&title],
                |r| r.get::<_, bool>(0),
            )
            .map_err(err)?
        {
            n += 1;
            title = candidate(n);
        }
        tx.execute(
            "INSERT INTO workspace SELECT last_id,?1,?2 FROM space_sequence",
            params![title, pkg.brief],
        )
        .map_err(err)?;
        let board = tx.last_insert_rowid();
        tx.execute(
            "INSERT INTO map_state(board,emoji) VALUES(?1,?2)",
            params![board, pkg.emoji],
        )
        .map_err(err)?;
        let mut ids = BTreeMap::new();
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(err)?
            .as_nanos();
        for (old, pic) in pkg.images {
            let bytes = read_image(old, &pic)?;
            if bytes.len() as u64 > MAX_FILE {
                return Err(INVALID.into());
            }
            let (ext, _) = thumbnail::generate(&bytes)?;
            let name = format!("{board}-{stamp}-{old}.{ext}");
            let path = store.0.join("assets").join(&name);
            let mut f = fs::File::create_new(&path).map_err(err)?;
            files.push(path);
            f.write_all(&bytes)
                .and_then(|_| f.sync_all())
                .map_err(err)?;
            tx.execute(
                "INSERT INTO asset(name,file,tags,description) VALUES(?1,?2,?3,?4)",
                params![pic.name, name, pic.tags, pic.description],
            )
            .map_err(err)?;
            let id = tx.last_insert_rowid();
            tx.execute(
                "INSERT INTO asset_fingerprint VALUES(?1,?2)",
                params![id, &Sha256::digest(&bytes)[..]],
            )
            .map_err(err)?;
            ids.insert(old, id);
        }
        if let Some(old) = pkg.reference {
            tx.execute(
                "INSERT INTO brief_reference(board,asset) VALUES(?1,?2)",
                params![board, ids[&old]],
            )
            .map_err(err)?;
        }
        let copies: BTreeSet<_> = pkg
            .items
            .iter()
            .filter(|p| p.asset >= COPY_BASE)
            .map(|p| p.asset)
            .collect();
        for p in &mut pkg.items {
            p.board = board;
            if p.asset >= COPY_BASE {
                let old: i64 = p.body.as_deref().ok_or(INVALID)?.parse().map_err(err)?;
                p.body = Some(ids[&old].to_string());
            } else if p.asset > 0 {
                p.asset = ids[&p.asset];
            } else if p.style == 128 {
                let (key, rest) = p
                    .body
                    .as_deref()
                    .and_then(|s| s.split_once(':'))
                    .ok_or(INVALID)?;
                let key: i64 = key.parse().map_err(err)?;
                let source = if copies.contains(&key) {
                    key
                } else {
                    ids.get(&key).copied().unwrap_or(0)
                };
                p.body = Some(format!("{source}:{rest}"));
            }
        }
        write_layout_tx(&tx, board, &[], &pkg.items, false)?;
        tx.commit().map_err(err)?;
        Ok(board)
    })();
    if result.is_err() {
        for path in files {
            let _ = fs::remove_file(path);
        }
    }
    result
}

#[tauri::command]
pub async fn duplicate_space(app: tauri::AppHandle, board: i64, english: bool) -> Result<i64> {
    tauri::async_runtime::spawn_blocking(move || duplicate(&app.state::<Storage>(), board, english))
        .await
        .map_err(err)?
}

#[tauri::command]
pub async fn transfer_space(
    app: tauri::AppHandle,
    board: Option<i64>,
    english: bool,
) -> Result<Option<i64>> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = app.state::<Storage>();
        let dialog = app.dialog().file().add_filter("Atlas", &["atlas"]);
        let dialog = if let Some(window) = app.get_webview_window("main") {
            dialog.set_parent(&window)
        } else {
            dialog
        };
        let confirm=|pkg:&Package,size:u64|{
            let notes=pkg.items.iter().filter(|p|p.asset<0).count();
            let images=pkg.images.len();
            let name=pkg.title.replace(['\n','\r']," ");
            let mib=size as f64/1048576.;
            let message=if english{
                let action=if board.is_some(){"Export space?"}else{"Import as a new space?"};
                format!("{action}\n{name}\nOriginals: {images} · Notes: {notes}\n{mib:.2} MiB ({size} bytes)")
            }else{
                let action=if board.is_some(){"Экспортировать пространство?"}else{"Импортировать как новое пространство?"};
                format!("{action}\n{name}\nОригиналы: {images} · Заметки: {notes}\n{mib:.2} МиБ ({size} байт)")
            };
            let prompt=app.dialog().message(message).title("Atlas")
                .buttons(tauri_plugin_dialog::MessageDialogButtons::OkCancel);
            if let Some(window)=app.get_webview_window("main"){
                prompt.parent(&window).blocking_show()
            }else{prompt.blocking_show()}
        };
        if let Some(id)=board{
            let (pkg,header,size)=prepare(&store,id)?;
            if !confirm(&pkg,size){return Ok(None);}
            let Some(file)=dialog.set_file_name(export::filename(&pkg.title,"atlas")).blocking_save_file() else{return Ok(None)};
            export::save_stream(&file.into_path().map_err(err)?,&app.path().app_local_data_dir().map_err(err)?,"atlas",
                |out|stream(&store,&pkg,&header,out))?;
            Ok(Some(id))
        }else{
            let Some(file)=dialog.blocking_pick_file() else{return Ok(None)};
            let mut file=fs::File::open(file.into_path().map_err(err)?).map_err(err)?;
            let len=file.metadata().map_err(err)?.len();
            let pkg=inspect(&mut file,len)?;
            if !confirm(&pkg,len){return Ok(None);}
            unpack(&store,pkg,&mut file).map(Some)
        }
    })
    .await
    .map_err(err)?
}

#[test]
fn portable_round_trip() {
    let root = PathBuf::from("target").join(format!(
        "portable-{}",
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let store = Storage::open(root.clone()).unwrap();
    let db = store.connection().unwrap();
    let mut png = Vec::new();
    let mut enc = png::Encoder::new(&mut png, 4, 2);
    enc.set_color(png::ColorType::Rgb);
    enc.write_header()
        .unwrap()
        .write_image_data(&[70; 24])
        .unwrap();
    let source = root.join("assets/1.png");
    fs::write(&source, &png).unwrap();
    db.execute_batch(
        "UPDATE workspace SET brief='Brief';
        INSERT INTO asset(id,name,file) VALUES(1,'Original','1.png');
        INSERT INTO brief_reference(board,asset) VALUES(1,1);
        INSERT INTO placement VALUES(1,1,7,9,220);
        INSERT INTO board_note(board,id,x,y,width,body) VALUES(1,-1,30,40,120,'Note');",
    )
    .unwrap();
    let (mut pkg, header, size) = prepare(&store, 1).unwrap();
    let mut bytes = Vec::new();
    stream(&store, &pkg, &header, &mut bytes).unwrap();
    assert_eq!(size, bytes.len() as u64);
    pkg.format = "Atlas/1".into();
    pkg.images.get_mut(&1).unwrap().data = STANDARD.encode(&png);
    let legacy = serde_json::to_vec(&pkg).unwrap();
    let old = inspect(&mut legacy.as_slice(), legacy.len() as u64).unwrap();
    assert_eq!(old.brief, "Brief");
    fs::rename(&source, root.join("offline.png")).unwrap();
    assert!(!source.exists());
    let mut input = bytes.as_slice();
    let mut bad = inspect(&mut input, size).unwrap();
    bad.items[0].width = 0.;
    assert!(unpack(&store, bad, &mut input).is_err());
    assert_eq!(fs::read_dir(root.join("assets")).unwrap().count(), 0);
    assert_eq!(
        db.query_row("SELECT count(*) FROM workspace", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        1
    );
    let mut input = bytes.as_slice();
    let package = inspect(&mut input, size).unwrap();
    let copy = unpack(&store, package, &mut input).unwrap();
    assert_ne!(copy, 1);
    let lookup = |id: i64| {
        db.query_row("SELECT brief,body,asset,name FROM workspace w JOIN board_note n ON n.board=w.id JOIN placement p ON p.board=w.id JOIN asset a ON a.id=p.asset WHERE w.id=?1",[id],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,i64>(2)?,r.get::<_,String>(3)?))).unwrap()
    };
    let original = lookup(1);
    let mut expected = original.clone();
    let image = lookup(copy).2;
    assert_ne!(image, 1);
    expected.2 = image;
    assert_eq!(lookup(copy), expected);
    assert_eq!(store.original(image).unwrap(), png);
    validate_png(&store.original(image).unwrap()).unwrap();
    db.execute("UPDATE workspace SET brief='Edited' WHERE id=?1", [copy])
        .unwrap();
    db.execute("UPDATE board_note SET body='Edited' WHERE board=?1", [copy])
        .unwrap();
    db.execute("UPDATE asset SET name='Edited' WHERE id=?1", [image])
        .unwrap();
    assert_eq!(
        lookup(copy),
        ("Edited".into(), "Edited".into(), image, "Edited".into())
    );
    assert_eq!(lookup(1), original);
    drop(db);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn duplicate_independent_space() {
    let root = PathBuf::from("target").join(format!(
        "duplicate-{}",
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let store = Storage::open(root.clone()).unwrap();
    let db = store.connection().unwrap();
    let mut png = Vec::new();
    let mut encoder = png::Encoder::new(&mut png, 4, 2);
    encoder.set_color(png::ColorType::Rgb);
    encoder
        .write_header()
        .unwrap()
        .write_image_data(&[81; 24])
        .unwrap();
    let assets = root.join("assets");
    fs::write(assets.join("1.png"), &png).unwrap();
    fs::write(assets.join("2.png"), b"invalid").unwrap();
    db.execute_batch("UPDATE workspace SET title='Studio',brief='Brief';
        INSERT INTO asset(id,name,file,tags,description) VALUES(1,'A','1.png','warm','sun'),(2,'B','2.png','cool','sky');
        INSERT INTO brief_reference(board,asset) VALUES(1,2);
        INSERT INTO placement VALUES(1,1,7,9,220);
        INSERT INTO board_copy VALUES(1,1099511627776,1,8,12,170);
        INSERT INTO board_note(board,id,x,y,width,body) VALUES(1,-1,30,40,120,'Note');").unwrap();
    assert!(duplicate(&store, 1, false).is_err());
    assert_eq!(fs::read_dir(&assets).unwrap().count(), 2);
    assert_eq!(
        db.query_row("SELECT count(*) FROM workspace", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        1
    );
    fs::write(assets.join("2.png"), &png).unwrap();
    let id = duplicate(&store, 1, false).unwrap();
    let next = duplicate(&store, 1, false).unwrap();
    let copy = collect_space(&store, id).unwrap();
    assert_eq!(copy.title, "Studio — копия");
    assert_eq!(
        collect_space(&store, next).unwrap().title,
        "Studio — копия 2"
    );
    assert_eq!(copy.brief, "Brief");
    assert_eq!(copy.images.len(), 2);
    let image = copy
        .items
        .iter()
        .find(|p| p.asset > 0 && p.asset < COPY_BASE)
        .unwrap()
        .asset;
    assert!(image > 2 && copy.reference.unwrap() > 2);
    assert_eq!(copy.images[&image].tags, "warm");
    assert_eq!(copy.images[&copy.reference.unwrap()].description, "sky");
    assert_eq!(
        copy.items
            .iter()
            .find(|p| p.asset == COPY_BASE)
            .unwrap()
            .body,
        Some(image.to_string())
    );
    assert_eq!(
        copy.items
            .iter()
            .find(|p| p.asset == -1)
            .unwrap()
            .body
            .as_deref(),
        Some("Note")
    );
    db.execute("UPDATE workspace SET brief='Edit' WHERE id=?1", [id])
        .unwrap();
    db.execute("UPDATE asset SET tags='Edit' WHERE id=?1", [image])
        .unwrap();
    let original = collect_space(&store, 1).unwrap();
    assert_eq!(original.brief, "Brief");
    assert_eq!(original.images[&1].tags, "warm");
    fs::rename(assets.join("1.png"), root.join("offline.png")).unwrap();
    assert_eq!(store.original(image).unwrap(), png);
    drop(db);
    fs::remove_dir_all(root).unwrap();
}
