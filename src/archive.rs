use super::*;
use sha2::{Digest, Sha256};
use rusqlite::OpenFlags;

const DB: &str = "atlas.sqlite3";
const VERSION: i32 = 4;
const V1: &str = "
CREATE TABLE asset(id INTEGER PRIMARY KEY, name TEXT NOT NULL, file TEXT NOT NULL UNIQUE);
CREATE TABLE placement(board TEXT NOT NULL CHECK(board IN ('one','two')),
 asset INTEGER NOT NULL REFERENCES asset(id), x INTEGER NOT NULL, y INTEGER NOT NULL,
 PRIMARY KEY(board,asset));
PRAGMA user_version=1;";
const V2: &str = "
CREATE TABLE workspace(id INTEGER PRIMARY KEY CHECK(id=1), title TEXT NOT NULL, brief TEXT NOT NULL);
INSERT INTO workspace VALUES(1,'Моё пространство','');
PRAGMA user_version=2;";

pub fn migrate(c: &mut Connection) -> Result<()> {
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate).map_err(err)?;
    let v: i32 = tx.query_row("PRAGMA user_version",[],|r|r.get(0)).map_err(err)?;
    if !(0..=VERSION).contains(&v) { return Err(format!("Неизвестная версия данных {v}")); }
    if v == 0 {
        if tx.prepare("SELECT 1 FROM sqlite_schema").map_err(err)?.exists([]).map_err(err)? {
            return Err("Неизвестная база без версии.".into());
        }
        tx.execute_batch(V1).map_err(err)?;
    }
    if v < 2 { tx.execute_batch(V2).map_err(err)?; }
    if v < 3 {
        tx.execute_batch("ALTER TABLE asset ADD COLUMN tags TEXT NOT NULL DEFAULT '';
            ALTER TABLE asset ADD COLUMN description TEXT NOT NULL DEFAULT '';
            PRAGMA user_version=3;").map_err(err)?;
    }
    if v < 4 {
        tx.execute_batch("
            ALTER TABLE workspace RENAME TO single_workspace;
            CREATE TABLE workspace(id INTEGER PRIMARY KEY, title TEXT NOT NULL, brief TEXT NOT NULL);
            INSERT INTO workspace SELECT id,title,brief FROM single_workspace;
            DROP TABLE single_workspace;
            ALTER TABLE placement RENAME TO legacy;
            CREATE TABLE placement(
                board INTEGER NOT NULL REFERENCES workspace(id),
                asset INTEGER NOT NULL REFERENCES asset(id),
                x REAL NOT NULL, y REAL NOT NULL,
                width REAL NOT NULL DEFAULT 220 CHECK(width BETWEEN 32 AND 8192),
                PRIMARY KEY(board,asset));").map_err(err)?;
        if v>0 {
            tx.execute("INSERT INTO workspace VALUES(2,'Доска B','')",[]).map_err(err)?;
        }
        tx.execute_batch("
            INSERT INTO placement(board,asset,x,y,width)
              SELECT CASE board WHEN 'one' THEN 1 WHEN 'two' THEN 2 END,asset,x,y,146 FROM legacy;
            DROP TABLE legacy;
            PRAGMA user_version=4;").map_err(err)?;
    }
    // Optional relation: older v4 workspaces and backups need no data rewrite.
    tx.execute_batch("CREATE TABLE IF NOT EXISTS group_frame(
        board INTEGER NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
        cluster INTEGER NOT NULL, color INTEGER NOT NULL, x REAL NOT NULL, y REAL NOT NULL,
        width REAL NOT NULL, height REAL NOT NULL, PRIMARY KEY(board,cluster));
        CREATE TABLE IF NOT EXISTS empty_group(
        board INTEGER NOT NULL,cluster INTEGER NOT NULL,label TEXT NOT NULL,
        PRIMARY KEY(board,cluster), FOREIGN KEY(board,cluster) REFERENCES group_frame(board,cluster) ON DELETE CASCADE);
        CREATE TABLE IF NOT EXISTS board_style(
        board INTEGER NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
        item INTEGER NOT NULL, label TEXT NOT NULL, style INTEGER NOT NULL, PRIMARY KEY(board,item));
        CREATE TABLE IF NOT EXISTS board_note(
        board INTEGER NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
        id INTEGER NOT NULL CHECK(id<0), x REAL NOT NULL, y REAL NOT NULL,
        width REAL NOT NULL CHECK(width BETWEEN 32 AND 8192), body TEXT NOT NULL,
        PRIMARY KEY(board,id));
        CREATE TABLE IF NOT EXISTS board_group(
        board INTEGER NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
        item INTEGER NOT NULL, cluster INTEGER NOT NULL, PRIMARY KEY(board,item));
        CREATE TABLE IF NOT EXISTS brief_reference(
        board INTEGER PRIMARY KEY REFERENCES workspace(id) ON DELETE CASCADE,
        asset INTEGER NOT NULL REFERENCES asset(id));").map_err(err)?;
    let has_radius=tx.prepare("SELECT 1 FROM pragma_table_info('group_frame') WHERE name='radius'")
        .map_err(err)?.exists([]).map_err(err)?;
    if !has_radius {
        tx.execute_batch("ALTER TABLE group_frame ADD COLUMN radius INTEGER NOT NULL DEFAULT 19").map_err(err)?;
    }
    tx.commit().map_err(err)
}

pub fn numeric(s:&str)->bool { !s.is_empty() && s.bytes().all(|b|b.is_ascii_digit()) }

fn folder(base:&Path, prefix:&str) -> Result<(PathBuf,PathBuf)> {
    let stamp=SystemTime::now().duration_since(UNIX_EPOCH).map_err(err)?.as_nanos();
    let dest=base.join(format!("{prefix}-{stamp}"));
    let stage=dest.with_extension("partial");
    fs::create_dir(&stage).map_err(err)?;
    fs::create_dir(stage.join("assets")).map_err(err)?;
    Ok((stage,dest))
}

fn digest(path:&Path) -> Result<String> {
    let mut f=fs::File::open(path).map_err(err)?;
    let mut hash=Sha256::new();
    let mut buf=[0;65536];
    loop {
        let n=f.read(&mut buf).map_err(err)?;
        if n==0 {break;}
        hash.update(&buf[..n]);
    }
    Ok(hash.finalize().iter().map(|b|format!("{b:02x}")).collect())
}

fn copy_checked(src:&Path, dst:&Path) -> Result<()> {
    let mut input=fs::File::open(src).map_err(err)?;
    let mut output=fs::File::create_new(dst).map_err(err)?;
    std::io::copy(&mut input,&mut output).map_err(err)?;
    output.sync_all().map_err(err)?;
    if digest(src)?!=digest(dst)? {return Err("Ошибка копирования файла.".into());}
    Ok(())
}

// The snapshot selects immutable asset names, even if a later import commits during copying.
fn collect(src:&Path, stage:&Path) -> Result<String> {
    let db=stage.join(DB);
    let c=Connection::open_with_flags(&db,OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(err)?;
    let check:String=c.query_row("PRAGMA integrity_check",[],|r|r.get(0)).map_err(err)?;
    let version:i32=c.query_row("PRAGMA user_version",[],|r|r.get(0)).map_err(err)?;
    if check!="ok" || !(1..=VERSION).contains(&version) || c.prepare("PRAGMA foreign_key_check").map_err(err)?.exists([]).map_err(err)? {
        return Err("Нарушена целостность базы или неизвестна версия.".into());
    }
    if version>=4 { c.prepare("SELECT id,title,brief FROM workspace").map_err(err)?; }
    else if version>=2 { c.query_row("SELECT title,brief FROM workspace WHERE id=1",[],|_|Ok(())).map_err(err)?; }
    c.prepare("SELECT board,asset,x,y FROM placement").map_err(err)?;
    let mut manifest=format!("{}  {DB}\n",digest(&db)?);
    let mut stmt=c.prepare("SELECT file FROM asset ORDER BY id").map_err(err)?;
    for item in stmt.query_map([],|r|r.get::<_,String>(0)).map_err(err)? {
        let file=item.map_err(err)?;
        if !valid_file(&file) {return Err("Недопустимый путь оригинала.".into());}
        let target=stage.join("assets").join(&file);
        copy_checked(&src.join("assets").join(&file),&target)?;
        manifest.push_str(&format!("{}  assets/{file}\n",digest(&target)?));
    }
    Ok(manifest)
}

impl Storage {
    fn base(&self)->&Path {self.0.parent().unwrap()}
    fn backup(&self)->Result<String>{
        let (stage,dest)=folder(self.base(),"backup")?;
        let path=stage.join(DB);
        self.connection()?.execute("VACUUM INTO ?1",[path.to_str().ok_or("Недопустимый путь")?]).map_err(err)?;
        let manifest=collect(&self.0,&stage)?;
        let mut f=fs::File::create_new(stage.join("SHA256.txt")).map_err(err)?;
        f.write_all(manifest.as_bytes()).map_err(err)?;
        f.sync_all().map_err(err)?;
        drop(f);
        fs::rename(stage,&dest).map_err(err)?;
        Ok(dest.display().to_string())
    }
    fn restore(&self)->Result<String>{
        let src=fs::read_dir(self.base()).map_err(err)?.filter_map(|e|e.ok())
            .filter_map(|e| e.file_name().to_str()?.strip_prefix("backup-")?.parse::<u128>().ok())
            .max().map(|n|self.base().join(format!("backup-{n}"))).ok_or("Нет готовых резервных копий.")?;
        let (stage,dest)=folder(self.base(),"restored")?;
        copy_checked(&src.join(DB),&stage.join(DB))?;
        let expected=fs::read_to_string(src.join("SHA256.txt")).map_err(err)?;
        if collect(&src,&stage)?!=expected {return Err("Контрольные суммы копии не совпадают.".into());}
        let workspace=Storage::open(stage.clone())?;
        workspace.snapshot()?;
        fs::rename(stage,&dest).map_err(err)?;
        Ok(dest.display().to_string())
    }
}

#[tauri::command]
pub async fn archive(app:tauri::AppHandle, restore:bool)->Result<String>{
    tauri::async_runtime::spawn_blocking(move || {
        let store=app.state::<Storage>();
        if restore {store.restore()} else {store.backup()}
    }).await.map_err(err)?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn migrate_preserves_links_and_rejects_future() {
        let mut c=Connection::open_in_memory().unwrap();
        c.execute_batch(V1).unwrap();
        c.execute_batch("INSERT INTO asset VALUES(5,'a','5.png');
            INSERT INTO placement VALUES('two',5,8,9);").unwrap();
        migrate(&mut c).unwrap();
        migrate(&mut c).unwrap();
        assert!(c.prepare("SELECT 1 FROM placement WHERE asset=5 AND x=8 AND y=9").unwrap().exists([]).unwrap());
        assert!(c.prepare("SELECT 1 FROM workspace WHERE id=1").unwrap().exists([]).unwrap());
        assert_eq!(c.query_row("SELECT tags||description FROM asset WHERE id=5",[],|r|r.get::<_,String>(0)).unwrap(),"");
        c.execute_batch("PRAGMA user_version=99").unwrap();
        assert!(migrate(&mut c).is_err());
        assert_eq!(c.query_row("PRAGMA user_version",[],|r|r.get::<_,i32>(0)).unwrap(),99);
    }

    #[test]
    fn brief_reference_survives_backup_and_is_independent_of_board() {
        let base=PathBuf::from("target").join(format!("reference-{}",SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        let store=Storage::open(base.join("workspace")).unwrap();
        let db=store.connection().unwrap();
        db.execute_batch("DROP TABLE brief_reference; INSERT INTO asset(id,name,file) VALUES(3,'ref','3.png');
            INSERT INTO workspace VALUES(2,'two','old');").unwrap();
        fs::write(store.0.join("assets/3.png"),b"original").unwrap();
        let store=Storage::open(store.0).unwrap();
        assert_eq!(store.snapshot().unwrap().spaces[1].brief,"old");
        store.edit(3,"library",Some("keep, tags"),"description").unwrap();
        store.edit(3,"canvas",None,"new").unwrap();
        assert_eq!(store.snapshot().unwrap().assets[0].tags,"keep, tags");
        store.set_reference(1,Some(3)).unwrap();
        assert!(store.set_reference(1,Some(99)).is_err());
        let snap=store.snapshot().unwrap();
        assert_eq!(snap.spaces[0].reference,Some(3));
        assert_eq!(snap.spaces[1].reference,None);
        assert!(snap.placements.is_empty());
        store.backup().unwrap();
        store.set_reference(1,None).unwrap();
        assert!(store.snapshot().unwrap().spaces[0].reference.is_none());
        let restored=Storage::open(store.restore().unwrap().into()).unwrap();
        assert_eq!(restored.snapshot().unwrap().spaces[0].reference,Some(3));
        restored.connection().unwrap().execute("DELETE FROM workspace WHERE id=1",[]).unwrap();
        assert_eq!(restored.snapshot().unwrap().assets.len(),1);
        assert_eq!(restored.connection().unwrap().query_row("SELECT count(*) FROM brief_reference",[],|r|r.get::<_,i64>(0)).unwrap(),0);
    }

    #[test]
    fn migrate_existing_frame_radius(){
        let mut db=Connection::open_in_memory().unwrap();
        migrate(&mut db).unwrap();
        db.execute_batch("ALTER TABLE group_frame DROP COLUMN radius;
            INSERT INTO group_frame VALUES(1,1,-1,12,24,300,200);
            INSERT INTO empty_group VALUES(1,1,'test');").unwrap();
        migrate(&mut db).unwrap();
        let before=read_layout(&db,Some(1)).unwrap();
        assert_eq!(before[0].frame,Some((-1,12.,24.,300.,200.,19)));
        let mut after=before.clone();
        after[0].frame.as_mut().unwrap().5=0;
        apply_layout(&mut db,1,&before,&after).unwrap();
        assert_eq!(read_layout(&db,Some(1)).unwrap(),after);
    }

    #[test]
    fn empty_frame_lifecycle(){
        let base=PathBuf::from("target").join(format!("frames-{}",SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        let store=Storage::open(base.join("workspace")).unwrap();
        let mut db=store.connection().unwrap();
        let empty=BoardItem{board:1,asset:0,x:0.,y:0.,width:0.,body:None,cluster:1,label:"Макеты".into(),style:0,frame:Some((0x9966ff,-90.,-60.,490.,310.,32))};
        let second=BoardItem{cluster:2,label:"Вторая".into(),..empty.clone()};
        let two=vec![empty.clone(),second.clone()];
        apply_layout(&mut db,1,&[],&two).unwrap();
        assert_eq!(store.snapshot().unwrap().empty_groups,two);
        let note=BoardItem{asset:-1,width:100.,body:Some("Текст".into()),..empty.clone()};
        let filled=vec![note,second];
        apply_layout(&mut db,1,&two,&filled).unwrap();
        assert_eq!(read_layout(&db,Some(1)).unwrap(),filled);
        apply_layout(&mut db,1,&filled,&two).unwrap();
        store.backup().unwrap();
        apply_layout(&mut db,1,&two,&[]).unwrap();
        assert!(read_layout(&db,None).unwrap().is_empty());
        let restored=Storage::open(store.restore().unwrap().into()).unwrap();
        assert_eq!(restored.snapshot().unwrap().empty_groups,two);
    }

    #[test]
    fn layout_restore_and_conflict() {
        let base=PathBuf::from("target").join(format!("layout-{}",SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        let store=Storage::open(base.join("workspace")).unwrap();
        let mut db=store.connection().unwrap();
        db.execute_batch("INSERT INTO asset(id,name,file) VALUES(3,'ref','3.png'); INSERT INTO workspace VALUES(2,'other','');").unwrap();
        fs::write(store.0.join("assets/3.png"),b"original").unwrap();
        let note=BoardItem{board:1,asset:-1,x:1.,y:-20.,width:100.,body:Some("Текст".into()),cluster:1,label:"Макеты".into(),style:19,frame:Some((0x9966ff,-90.,-60.,490.,310.,32))};
        let image=BoardItem{asset:3,body:None,style:0,..note.clone()};
        let rows=vec![note.clone(),image.clone()];
        apply_layout(&mut db,1,&[],&rows).unwrap();
        assert!(apply_layout(&mut db,1,&[],&[]).is_err());
        let mut invalid=rows.clone();
        invalid[0].x=500.;
        invalid[1].board=2;
        assert!(apply_layout(&mut db,1,&rows,&invalid).is_err());
        assert_eq!(read_layout(&db,Some(1)).unwrap(),rows);
        store.backup().unwrap();
        apply_layout(&mut db,1,&rows,&[]).unwrap();
        assert!(read_layout(&db,Some(1)).unwrap().is_empty());
        assert_eq!(store.snapshot().unwrap().assets.len(),1);
        let restored=Storage::open(store.restore().unwrap().into()).unwrap();
        let snap=restored.snapshot().unwrap();
        assert_eq!(snap.notes,vec![note]);
        assert_eq!(snap.placements,vec![image]);
        assert!(read_layout(&restored.connection().unwrap(),Some(2)).unwrap().is_empty());
    }

    #[test]
    fn dropped_images_are_atomic_and_preserve_originals(){
        let base=PathBuf::from("target").join(format!("drop-{}",SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        let store=Storage::open(base.join("workspace")).unwrap();
        let mut bytes=Vec::new();
        let mut encoder=png::Encoder::new(&mut bytes,4,2);
        encoder.set_color(png::ColorType::Rgb);
        encoder.write_header().unwrap().write_image_data(&[70;24]).unwrap();
        let name=Path::new("Север.png");
        let first=store.import_bytes(name,&bytes,Destination::Reference(1)).unwrap();
        assert!(store.import_bytes(name,b"invalid",Destination::Reference(1)).is_err());
        assert!(store.import_bytes(name,&bytes,Destination::Reference(999)).is_err());
        assert!(store.import_bytes(name,&bytes,Destination::Canvas{board:1,x:0.,center_y:0.,width:0.}).is_err());
        let snap=store.snapshot().unwrap();
        assert_eq!(snap.spaces[0].reference,Some(first));
        assert_eq!(snap.assets.len(),1);
        assert!(snap.placements.is_empty());
        let second=store.import_bytes(name,&bytes,Destination::Canvas{board:1,x:-100.,center_y:80.,width:200.}).unwrap();
        assert_eq!(store.original(second).unwrap(),bytes);
        let third=store.import_bytes(name,&bytes,Destination::Reference(1)).unwrap();
        let snap=store.snapshot().unwrap();
        assert_eq!(snap.assets.len(),3);
        assert_eq!(snap.assets[0].name,"Север");
        assert_eq!(snap.spaces[0].reference,Some(third));
        assert_eq!(snap.placements.len(),1);
        let p=&snap.placements[0];
        assert_eq!((p.asset,p.x,p.y,p.width),(second,-100.,30.,200.));
        let files=fs::read_dir(store.0.join("assets")).unwrap().collect::<Vec<_>>();
        assert_eq!(files.len(),3);
        for f in files {assert_eq!(fs::read(f.unwrap().path()).unwrap(),bytes);}
    }

    #[test]
    fn damaged_backup_is_not_published() {
        let base=PathBuf::from("target").join(format!("test-{}",SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        let store=Storage::open(base.join("workspace")).unwrap();
        let asset=store.0.join("assets/1.png");
        fs::write(&asset,b"original").unwrap();
        store.connection().unwrap().execute("INSERT INTO asset(id,name,file) VALUES(1,'sample','1.png')",[]).unwrap();
        let backup=PathBuf::from(store.backup().unwrap());
        fs::write(backup.join("assets/1.png"),b"damaged").unwrap();
        assert!(store.restore().unwrap_err().contains("суммы"));
        assert_eq!(fs::read(asset).unwrap(),b"original");
        assert!(!fs::read_dir(base).unwrap().flatten().any(|e|e.file_name().to_string_lossy().starts_with("restored-") && e.path().extension().is_none()));
    }
}
