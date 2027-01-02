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
    tx.execute_batch("CREATE TABLE IF NOT EXISTS archived_space(
        board INTEGER PRIMARY KEY REFERENCES workspace(id) ON DELETE CASCADE);
        CREATE TABLE IF NOT EXISTS brief_history(
        id INTEGER PRIMARY KEY AUTOINCREMENT, board INTEGER NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
        saved INTEGER NOT NULL, body TEXT NOT NULL, rolling INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS brief_by_board ON brief_history(board,id);
        CREATE TABLE IF NOT EXISTS asset_fingerprint(
        asset INTEGER PRIMARY KEY REFERENCES asset(id) ON DELETE CASCADE,
        digest BLOB NOT NULL);
        CREATE INDEX IF NOT EXISTS by_digest ON asset_fingerprint(digest);
        CREATE TABLE IF NOT EXISTS board_copy(
        board INTEGER NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
        item INTEGER NOT NULL, source INTEGER NOT NULL REFERENCES asset(id),
        x REAL NOT NULL, y REAL NOT NULL, width REAL NOT NULL, PRIMARY KEY(board,item));
        CREATE TABLE IF NOT EXISTS board_lock(
        board INTEGER NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
        item INTEGER NOT NULL, frame_id INTEGER NOT NULL, PRIMARY KEY(board,item,frame_id));
        CREATE TABLE IF NOT EXISTS space_sequence(last_id INTEGER NOT NULL);
        INSERT INTO space_sequence SELECT coalesce((SELECT max(id) FROM workspace),0) WHERE NOT EXISTS(SELECT 1 FROM space_sequence);
        UPDATE space_sequence SET last_id=(SELECT max(id) FROM workspace) WHERE last_id<(SELECT max(id) FROM workspace);
        CREATE TABLE IF NOT EXISTS map_state(
        board INTEGER PRIMARY KEY REFERENCES workspace(id) ON DELETE CASCADE,
        emoji TEXT NOT NULL, x REAL, y REAL);
        CREATE TABLE IF NOT EXISTS group_frame(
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

// Only remove the unique staging directory created by this operation.
struct Staging(PathBuf);
impl Drop for Staging {
    fn drop(&mut self){
        if self.0.extension().is_some_and(|ext|ext=="partial") {let _=fs::remove_dir_all(&self.0);}
    }
}
impl std::ops::Deref for Staging {
    type Target=PathBuf;
    fn deref(&self)->&PathBuf {&self.0}
}

fn folder(base:&Path, prefix:&str) -> Result<(Staging,PathBuf)> {
    let stamp=SystemTime::now().duration_since(UNIX_EPOCH).map_err(err)?.as_nanos();
    let dest=base.join(format!("{prefix}-{stamp}"));
    let stage=dest.with_extension("partial");
    fs::create_dir(&stage).map_err(err)?;
    let stage=Staging(stage);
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

fn copy_checked(src:&Path, dst:&Path) -> Result<String> {
    let mut input=fs::File::open(src).map_err(err)?;
    let mut output=fs::File::create_new(dst).map_err(err)?;
    let mut hash=Sha256::new();
    let mut buf=[0;65536];
    loop {
        let n=input.read(&mut buf).map_err(err)?;
        if n==0 {break;}
        output.write_all(&buf[..n]).map_err(err)?;
        hash.update(&buf[..n]);
    }
    output.sync_all().map_err(err)?;
    let checked=digest(dst)?;
    if hash.finalize().iter().map(|b|format!("{b:02x}")).collect::<String>()!=checked {return Err("Ошибка копирования файла.".into());}
    Ok(checked)
}

// The snapshot selects immutable asset names, even if a later import commits during copying.
fn collect(src:Option<&Path>, stage:&Path, verify_originals:bool) -> Result<String> {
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
    // Never let a damaged indexed original rotate a known-good automatic copy out.
    // Older databases and manual recovery remain compatible without fingerprints.
    let sql=if verify_originals {
        "SELECT a.file,lower(hex(f.digest)) FROM asset a LEFT JOIN asset_fingerprint f ON a.id=f.asset ORDER BY a.id"
    }else{"SELECT file,'' FROM asset ORDER BY id"};
    let mut stmt=c.prepare(sql).map_err(err)?;
    for item in stmt.query_map([],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?))).map_err(err)? {
        let (file,expected)=item.map_err(err)?;
        if !valid_file(&file) {return Err("Недопустимый путь оригинала.".into());}
        let target=stage.join("assets").join(&file);
        let checked=match src {
            Some(source)=>copy_checked(&source.join("assets").join(&file),&target)?,
            None=>digest(&target)?,
        };
        if !expected.is_empty() && checked!=expected {
            return Err("Контрольная сумма оригинала изменилась.".into());
        }
        manifest.push_str(&format!("{}  assets/{file}\n",checked));
    }
    Ok(manifest)
}

fn backup_ids(base:&Path)->Result<Vec<u128>> {
    let dir=match fs::read_dir(base){
        Ok(d)=>d,
        Err(e) if e.kind()==std::io::ErrorKind::NotFound=>return Ok(vec![]),
        Err(e)=>return Err(err(e)),
    };
    let mut ids:Vec<u128>=dir.flatten()
        .filter(|e|e.file_type().is_ok_and(|t|t.is_dir()))
        .filter_map(|e|e.file_name().to_str()?.strip_prefix("backup-")?.parse().ok()).collect();
    ids.sort_unstable_by(|a,b|b.cmp(a));
    Ok(ids)
}

// Keep unrelated files or manually copied backups even inside the automatic directory.
fn retire_auto(path:&Path)->Result<()> {
    if fs::read(path.join(".atlas-auto")).as_deref().ok()!=Some(b"1"){return Ok(());}
    let manifest=fs::read_to_string(path.join("SHA256.txt")).map_err(err)?;
    let names:std::collections::HashSet<_>=manifest.lines()
        .filter_map(|line|line.split_once("  assets/").map(|(_,name)|name))
        .filter(|name|valid_file(name)).collect();
    for entry in fs::read_dir(path).map_err(err)? {
        let entry=entry.map_err(err)?;
        let kind=entry.file_type().map_err(err)?;
        match entry.file_name().to_str(){
            Some("assets") if kind.is_dir()=>{},
            Some(DB|"SHA256.txt"|".atlas-auto") if kind.is_file()=>{},
            _=>return Ok(()),
        }
    }
    for entry in fs::read_dir(path.join("assets")).map_err(err)? {
        let entry=entry.map_err(err)?;
        if !entry.file_type().map_err(err)?.is_file() ||
            !entry.file_name().to_str().is_some_and(|n|names.contains(n)){return Ok(());}
    }
    fs::remove_dir_all(path).map_err(err)
}

impl Storage {
    fn base(&self)->&Path {self.0.parent().unwrap()}
    fn automatic_dir(&self)->PathBuf {
        self.base().join("automatic").join(self.0.file_name().unwrap())
    }

    fn backup(&self)->Result<String>{
        let (stage,dest)=self.stage_snapshot(self.base())?;
        self.complete_snapshot(stage,&dest,false)?;
        Ok(dest.display().to_string())
    }

    fn stage_snapshot(&self,base:&Path)->Result<(Staging,PathBuf)>{
        let (stage,dest)=folder(base,"backup")?;
        let path=stage.join(DB);
        self.connection()?.execute("VACUUM INTO ?1",[path.to_str().ok_or("Недопустимый путь")?]).map_err(err)?;
        Ok((stage,dest))
    }

    fn complete_snapshot(&self,stage:Staging,dest:&Path,automatic:bool)->Result<()> {
        let manifest=collect(Some(&self.0),&stage,automatic)?;
        let mut f=fs::File::create_new(stage.join("SHA256.txt")).map_err(err)?;
        f.write_all(manifest.as_bytes()).map_err(err)?;
        f.sync_all().map_err(err)?;
        drop(f);
        if automatic { fs::write(stage.join(".atlas-auto"),b"1").map_err(err)?; }
        fs::rename(&stage.0,dest).map_err(err)
    }

    fn auto_snapshot(&self,hours:u32)->Result<String>{
        if !matches!(hours,1|24){return Err("Invalid backup interval".into());}
        let base=self.automatic_dir();
        fs::create_dir_all(&base).map_err(err)?;
        let previous:Vec<_>=backup_ids(&base)?.into_iter().filter(|n|
            base.join(format!("backup-{n}/.atlas-auto")).is_file()).collect();
        let now=SystemTime::now().duration_since(UNIX_EPOCH).map_err(err)?.as_nanos();
        if let Some(&last)=previous.first(){
            if last<=now && now-last < u128::from(hours)*3_600_000_000_000 {
                return Ok(last.to_string());
            }
        }
        let (stage,dest)=self.stage_snapshot(&base)?;
        // Asset files are immutable. Avoid copying the library when the database is unchanged.
        if let Some(last)=previous.first(){
            let old=base.join(format!("backup-{last}"));
            let fingerprint=digest(&stage.join(DB))?;
            if let Ok(manifest)=fs::read_to_string(old.join("SHA256.txt")){
                if manifest.starts_with(&format!("{fingerprint}  {DB}\n"))
                    && old.join("assets").is_dir()
                    && collect(None,&old,false).is_ok_and(|actual|actual==manifest) {
                    return Ok(last.to_string());
                }
            }
        }
        self.complete_snapshot(stage,&dest,true)?;
        // Only rotate completed Atlas snapshots, and only after the new copy is durable.
        for id in previous.iter().skip(2) {
            retire_auto(&base.join(format!("backup-{id}")))?;
        }
        Ok(dest.file_name().unwrap().to_string_lossy()["backup-".len()..].to_string())
    }

    fn list_backups(&self)->Result<Vec<String>> {
        let mut ids:Vec<_>=backup_ids(self.base())?.into_iter().map(|n|(n,n.to_string())).collect();
        ids.extend(backup_ids(&self.automatic_dir())?.into_iter().map(|n|(n,format!("auto-{n}"))));
        ids.sort_unstable_by_key(|v|std::cmp::Reverse(v.0));
        Ok(ids.into_iter().map(|(_,id)|id).collect())
    }
    #[cfg(test)]
    fn restore(&self)->Result<String>{self.restore_from(None)}
    fn restore_from(&self,choice:Option<String>)->Result<String>{
        let available=self.list_backups()?;
        let id=choice.or_else(||available.first().cloned()).filter(|v|available.contains(v))
            .ok_or("Нет готовых резервных копий.")?;
        let src=match id.strip_prefix("auto-") {
            Some(n)=>self.automatic_dir().join(format!("backup-{n}")),
            None=>self.base().join(format!("backup-{id}")),
        };
        let (stage,dest)=folder(self.base(),"restored")?;
        copy_checked(&src.join(DB),&stage.join(DB))?;
        let expected=fs::read_to_string(src.join("SHA256.txt")).map_err(err)?;
        if collect(Some(&src),&stage,false)?!=expected {return Err("Контрольные суммы копии не совпадают.".into());}
        let workspace=Storage::open(stage.clone())?;
        workspace.snapshot()?;
        fs::rename(&stage.0,&dest).map_err(err)?;
        Ok(dest.display().to_string())
    }
}

#[tauri::command]
pub async fn auto_backup(app:tauri::AppHandle,hours:u32)->Result<String>{
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<Storage>().auto_snapshot(hours)
    }).await.map_err(err)?
}

#[tauri::command]
pub fn backups(store:tauri::State<'_,Storage>)->Result<Vec<String>>{store.list_backups()}

#[tauri::command]
pub fn open_recovered(store:tauri::State<'_,Storage>,name:String)->Result<()> {
    if !name.strip_prefix("restored-").is_some_and(numeric)||!store.base().join(&name).join(DB).is_file(){
        return Err("Восстановленная папка не найдена".into());
    }
    let mut cmd=std::process::Command::new(std::env::current_exe().map_err(err)?);
    for arg in std::env::args().skip(1).filter(|a|a.starts_with("--test=")){cmd.arg(arg);}
    cmd.arg(format!("--open={name}")).spawn().map_err(err)?;
    Ok(())
}

#[tauri::command]
pub async fn archive(app:tauri::AppHandle, restore:bool,choice:Option<String>)->Result<String>{
    tauri::async_runtime::spawn_blocking(move || {
        let store=app.state::<Storage>();
        if restore {store.restore_from(choice)} else {store.backup()}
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
        let empty=BoardItem{locked:false,board:1,asset:0,x:0.,y:0.,width:0.,body:None,cluster:1,label:"Макеты".into(),style:0,frame:Some((0x9966ff,-90.,-60.,490.,310.,32))};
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
        let note=BoardItem{locked:false,board:1,asset:-1,x:1.,y:-20.,width:100.,body:Some("Текст".into()),cluster:1,label:"Макеты".into(),style:19,frame:Some((0x9966ff,-90.,-60.,490.,310.,32))};
        let image=BoardItem{asset:3,body:None,style:0,..note.clone()};
        let copy=BoardItem{asset:COPY_BASE,body:Some("3".into()),locked:true,..image.clone()};
        let rows=vec![note.clone(),image.clone(),copy.clone()];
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
        assert_eq!(snap.placements,vec![image,copy]);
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
        let first=store.import_bytes(name,&bytes,Destination::Reference(1)).unwrap().id;
        assert!(store.import_bytes(name,b"invalid",Destination::Reference(1)).is_err());
        assert!(store.import_bytes(name,&bytes,Destination::Reference(999)).is_err());
        assert!(store.import_bytes(name,&bytes,Destination::Canvas{board:1,cluster:0,x:0.,center_y:0.,width:0.}).is_err());
        let snap=store.snapshot().unwrap();
        assert_eq!(snap.spaces[0].reference,Some(first));
        assert_eq!(snap.assets.len(),1);
        assert!(snap.placements.is_empty());
        let empty=BoardItem{locked:false,board:1,asset:0,x:0.,y:0.,width:0.,body:None,cluster:7,label:"Group".into(),style:0,frame:Some((-1,-100.,0.,400.,210.,12))};
        apply_layout(&mut store.connection().unwrap(),1,&[],&[empty.clone()]).unwrap();
        let second=store.import_bytes(name,&bytes,Destination::Canvas{board:1,cluster:7,x:-100.,center_y:80.,width:200.}).unwrap().id;
        assert_eq!(store.original(second).unwrap(),bytes);
        let third=store.import_bytes(name,&bytes,Destination::Reference(1)).unwrap().id;
        let snap=store.snapshot().unwrap();
        assert_eq!(first,second);
        assert_eq!(second,third);
        assert_eq!(snap.assets.len(),1);
        assert_eq!(snap.assets[0].name,"Север");
        assert_eq!(snap.spaces[0].reference,Some(third));
        assert_eq!(snap.placements.len(),1);
        let p=&snap.placements[0];
        assert_eq!((p.asset,p.x,p.y,p.width),(second,-100.,30.,200.));
        assert_eq!(p.label,"Group");
        assert_eq!(p.frame,empty.frame);
        assert!(snap.empty_groups.is_empty());
        assert_eq!(store.library_info().unwrap().bytes,bytes.len() as u64);
        store.connection().unwrap().execute("DELETE FROM asset_fingerprint",[]).unwrap();
        let dup=store.import_bytes(Path::new("renamed.png"),&bytes,Destination::Library).unwrap();
        assert!(dup.reused&&dup.id==first);
        let copy=store.import_bytes(name,&bytes,Destination::Canvas{board:1,cluster:7,x:80.,center_y:80.,width:100.}).unwrap();
        assert!(copy.reused&&copy.id>=COPY_BASE);
        let snap=store.snapshot().unwrap();
        assert_eq!(snap.placements.len(),2);
        assert_eq!(snap.placements[1].body,Some(first.to_string()));
        assert_eq!(snap.placements[1].label,"Group");
        write_layout(&mut store.connection().unwrap(),1,&snap.placements[1..],&[],true).unwrap();
        let strip=BoardItem{locked:false,board:1,asset:-2,x:0.,y:100.,width:200.,cluster:0,label:String::new(),
            style:128,frame:None,body:Some(format!("{second}:15:14:#443322:#FCBA78"))};
        let mut db=store.connection().unwrap();
        write_layout(&mut db,1,&[],&[strip.clone()],true).unwrap();
        store.backup().unwrap();
        let recovered=Storage::open(store.restore().unwrap().into()).unwrap();
        assert_eq!(recovered.snapshot().unwrap().notes,vec![strip.clone()]);
        write_layout(&mut db,1,&[strip],&[],true).unwrap();
        assert!(valid_strip(&format!("2:10:14{}",":#123456".repeat(12))));
        assert!(!valid_strip(&format!("2:10:14{}",":#123456".repeat(13))));
        assert!(!valid_strip("2:0:0:#123456"));
        assert!(!valid_strip("2:10:14:#FFFFFF:bad"));
        let mut db=store.connection().unwrap();
        let moved=BoardItem{x:23.,..p.clone()};
        write_layout(&mut db,1,&[p.clone()],&[moved.clone()],true).unwrap();
        assert!(write_layout(&mut db,1,&[p.clone()],&[],true).is_err());
        write_layout(&mut db,1,&[moved],&[empty],true).unwrap();
        assert_eq!(store.snapshot().unwrap().assets.len(),1);
        let files=fs::read_dir(store.0.join("assets")).unwrap().collect::<Vec<_>>();
        assert_eq!(files.len(),1);
        for f in files {assert_eq!(fs::read(f.unwrap().path()).unwrap(),bytes);}
    }

    #[test]
    fn auto_backups_rotate_only_owned_copies_and_recover_separately() {
        let base=PathBuf::from("target").join(format!("auto-{}",SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        let store=Storage::open(base.join("workspace")).unwrap();
        let db=store.connection().unwrap();
        db.execute_batch("INSERT INTO asset(id,name,file) VALUES(1,'ref','1.png');").unwrap();
        fs::write(store.0.join("assets/1.png"),b"original").unwrap();
        db.execute("INSERT INTO asset_fingerprint VALUES(1,?1)",params![&Sha256::digest(b"original")[..]]).unwrap();
        let manual=store.backup().unwrap();
        let dir=store.automatic_dir();
        assert!(store.auto_snapshot(0).is_err());
        let first=store.auto_snapshot(1).unwrap();
        assert_eq!(store.auto_snapshot(24).unwrap(),first);
        fs::rename(dir.join(format!("backup-{first}")),dir.join("backup-1")).unwrap();
        assert_eq!(store.auto_snapshot(1).unwrap(),"1"); // unchanged database
        fs::write(dir.join("backup-1/assets/1.png"),b"tampered").unwrap();
        let replacement=store.auto_snapshot(1).unwrap();
        assert_ne!(replacement,"1");
        assert_eq!(fs::read(dir.join(format!("backup-{replacement}/assets/1.png"))).unwrap(),b"original");
        fs::rename(dir.join(format!("backup-{replacement}")),dir.join("backup-2")).unwrap();
        for n in 3..=4 {
            db.execute("UPDATE workspace SET brief=?1",[format!("v{n}")]).unwrap();
            let id=store.auto_snapshot(1).unwrap();
            fs::rename(dir.join(format!("backup-{id}")),dir.join(format!("backup-{n}"))).unwrap();
        }
        assert_eq!(backup_ids(&dir).unwrap(),[4,3,2]);
        assert!(Path::new(&manual).is_dir());
        assert!(store.restore_from(Some("auto-../".into())).is_err());
        let recovered=Storage::open(store.restore_from(Some("auto-3".into())).unwrap().into()).unwrap();
        assert_eq!(recovered.snapshot().unwrap().spaces[0].brief,"v3");
        assert_eq!(recovered.original(1).unwrap(),b"original");
        assert_eq!(recovered.list_backups().unwrap().len(),1);
        assert_eq!(store.snapshot().unwrap().spaces[0].brief,"v4");
        db.execute("UPDATE workspace SET brief='more'",[]).unwrap();
        fs::write(store.0.join("assets/1.png"),b"damaged").unwrap();
        assert!(store.auto_snapshot(1).is_err());
        assert_eq!(backup_ids(&dir).unwrap(),[4,3,2]);
        fs::rename(store.0.join("assets/1.png"),base.join("held.png")).unwrap();
        assert!(store.auto_snapshot(1).is_err());
        assert_eq!(backup_ids(&dir).unwrap(),[4,3,2]);
        fs::write(dir.join("backup-2/keep.txt"),"unmanaged").unwrap();
        retire_auto(&dir.join("backup-2")).unwrap();
        assert!(dir.join("backup-2/keep.txt").is_file());
    }

    #[test]
    fn damaged_backup_is_not_published() {
        let base=PathBuf::from("target").join(format!("test-{}",SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        let store=Storage::open(base.join("workspace")).unwrap();
        store_map(&mut store.connection().unwrap(),vec![MapState{board:1,emoji:"🌊".into(),x:Some(300.),y:Some(0.)}]).unwrap();
        let asset=store.0.join("assets/1.png");
        fs::write(&asset,b"original").unwrap();
        store.connection().unwrap().execute("INSERT INTO asset(id,name,file) VALUES(1,'sample','1.png')",[]).unwrap();
        store.backup().unwrap();
        let good=store.list_backups().unwrap().remove(0);
        let backup=PathBuf::from(store.backup().unwrap());
        fs::write(backup.join("assets/1.png"),b"damaged").unwrap();
        assert!(store.restore().unwrap_err().contains("суммы"));
        assert_eq!(fs::read(asset).unwrap(),b"original");
        assert!(!fs::read_dir(&base).unwrap().flatten().any(|e|e.file_name().to_string_lossy().starts_with("restored-")));
        let restored=Storage::open(store.restore_from(Some(good)).unwrap().into()).unwrap();
        let map=restored.snapshot().unwrap().map_state;
        assert_eq!(map[0].emoji,"🌊");
        assert_eq!(map[0].x,Some(300.));
    }

    #[test]
    fn full_database_rolls_back_board_change(){
        let mut db=Connection::open_in_memory().unwrap();
        migrate(&mut db).unwrap();
        let pages:i64=db.query_row("PRAGMA page_count",[],|r|r.get(0)).unwrap();
        db.pragma_update(None,"max_page_count",pages).unwrap();
        let rows:Vec<_>=(1..=64).map(|id|BoardItem{locked:false,board:1,asset:-id,x:0.,y:0.,width:100.,
            body:Some("x".repeat(2000)),cluster:0,label:String::new(),style:0,frame:None}).collect();
        let failure=write_layout(&mut db,1,&[],&rows,true).unwrap_err();
        assert!(failure.contains("full"),"{failure}");
        assert!(db.is_autocommit());
        assert!(read_layout(&db,Some(1)).unwrap().is_empty());
        db.pragma_update(None,"max_page_count",pages+100).unwrap();
        write_layout(&mut db,1,&[],&rows[..1],true).unwrap();
    }

    #[test]
    fn large_board_recovery_and_failed_backup_cleanup(){
        let base=PathBuf::from("target").join(format!("large-{}",SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        let store=Storage::open(base.join("workspace")).unwrap();
        let mut data=Vec::new();
        let mut encoder=png::Encoder::new(&mut data,4200,4000);
        encoder.set_color(png::ColorType::Grayscale);
        encoder.write_header().unwrap().write_image_data(&vec![128;4200*4000]).unwrap();
        let detail=thumbnail::board_detail(data.clone()).unwrap();
        let (w,h)=png::Decoder::new(Cursor::new(detail)).read_info().unwrap().info().size();
        assert!(w*h<=4096*4096);
        assert!(store.import_bytes(Path::new("broken.png"),&data[..50],Destination::Library).is_err());
        let mut db=store.connection().unwrap();
        let tx=db.transaction().unwrap();
        for id in 1..=200 {
            let file=format!("{id}.png");
            fs::write(store.0.join("assets").join(&file),&data).unwrap();
            tx.execute("INSERT INTO asset(id,name,file) VALUES(?1,'test',?2)",params![id,file]).unwrap();
            tx.execute("INSERT INTO placement VALUES(1,?1,?2,0,200)",params![id,id*210]).unwrap();
        }
        tx.commit().unwrap();
        let start=std::time::Instant::now();
        let snapshot=store.snapshot().unwrap();
        eprintln!("200-item SQLite snapshot {:?}",start.elapsed());
        assert_eq!(snapshot.placements.len(),200);
        let backup=store.backup().unwrap();
        let missing=store.0.join("assets/200.png");
        fs::rename(&missing,base.join("held.png")).unwrap();
        assert!(store.backup().is_err());
        assert!(Path::new(&backup).is_dir());
        assert!(!fs::read_dir(&base).unwrap().flatten().any(|e|e.path().extension().is_some_and(|x|x=="partial")));
        fs::rename(base.join("held.png"),missing).unwrap();
        let recovered=Storage::open(store.restore().unwrap().into()).unwrap();
        assert_eq!(recovered.snapshot().unwrap().placements,snapshot.placements);
        for id in 1..=200 {
            assert_eq!(store.original(id).unwrap(),data);
            assert_eq!(recovered.original(id).unwrap(),data);
        }
    }
}
