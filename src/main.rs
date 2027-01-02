#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod tags;
mod thumbnail;
mod archive;
mod export;
mod portable;
mod brief_history;
use std::{fs, io::{Cursor, Read, Write}, path::{Path, PathBuf}, time::{SystemTime, UNIX_EPOCH}};
use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::Serialize;
use sha2::{Digest,Sha256};
use tauri::{Manager, State};
use tauri_plugin_dialog::DialogExt;

const MAX_FILE: u64 = 20 * 1024 * 1024;
type Result<T> = std::result::Result<T, String>;
fn err(e: impl std::fmt::Display) -> String { e.to_string() }
struct Storage(PathBuf);

#[derive(Serialize)]
struct Imported { id:i64, reused:bool }
#[derive(Serialize)]
struct LibraryInfo { bytes:u64, missing:usize, version:&'static str }

#[tauri::command]
async fn library_info(app:tauri::AppHandle)->Result<LibraryInfo>{
    tauri::async_runtime::spawn_blocking(move ||app.state::<Storage>().library_info()).await.map_err(err)?
}
#[tauri::command]
fn open_data(store:State<'_,Storage>)->Result<()> {
    std::process::Command::new("explorer.exe").arg(&store.0).spawn().map_err(err)?;
    Ok(())
}
#[tauri::command]
fn open_repository(page:Option<String>)->Result<()> {
    // Only open known Atlas pages. Never pass URLs from a release or the webview to the shell.
    let route=match page.as_deref() {
        None | Some("home") => "",
        Some("bug") => "/issues/new?template=bug_report.md",
        Some("idea") => "/issues/new?template=feature_request.md",
        Some("releases") => "/releases",
        _ => return Err("Unknown Atlas page".into()),
    };
    let url=format!("https://github.com/elevenvessels/Atlas{route}");
    std::process::Command::new("explorer.exe").arg(url).spawn().map_err(err)?;
    Ok(())
}

#[cfg(windows)]
fn workspace_lock(root:&Path)->Result<fs::File>{
    use std::os::windows::fs::OpenOptionsExt;
    fs::create_dir_all(root).map_err(err)?;
    fs::OpenOptions::new().create(true).read(true).write(true).share_mode(0)
        .open(root.join(".atlas.lock")).map_err(|e|if e.raw_os_error()==Some(32){
            "Atlas is already using this workspace. / Рабочая папка уже открыта в Atlas.".into()
        }else{err(e)})
}

#[cfg(windows)]
#[test]
fn one_writer_per_workspace(){
    let root=PathBuf::from("target").join(format!("lock-{}",std::process::id()));
    let first=workspace_lock(&root).unwrap();
    assert!(workspace_lock(&root).is_err());
    drop(first);
    assert!(workspace_lock(&root).is_ok());
}

#[derive(Serialize,serde::Deserialize)]
struct MapState {board:i64, emoji:String, x:Option<f64>, y:Option<f64>}

fn store_map(db:&mut Connection,items:Vec<MapState>)->Result<()> {
    let tx=db.transaction().map_err(err)?;
    for item in items {
        if item.emoji.chars().count()>32 || item.x.is_some()!=item.y.is_some() ||
           item.x.into_iter().chain(item.y).any(|n|!n.is_finite()){return Err("Недопустимый размер или положение.".into());}
        tx.execute("INSERT INTO map_state(board,emoji,x,y) VALUES(?1,?2,?3,?4)
            ON CONFLICT(board) DO UPDATE SET emoji=excluded.emoji,x=excluded.x,y=excluded.y",
            params![item.board,item.emoji,item.x,item.y]).map_err(err)?;
    }
    tx.commit().map_err(err)
}

#[tauri::command]
fn save_map(store:State<'_,Storage>,items:Vec<MapState>)->Result<()>{
    store_map(&mut store.connection()?,items)
}


#[derive(Clone, Copy)]
enum Destination {
    Library,
    Reference(i64),
    Canvas { board:i64, cluster:i64, x:f64, center_y:f64, width:f64 },
}

#[derive(Serialize)]
struct Asset { id:i64, name:String, tags:String, description:String }
#[derive(Serialize,serde::Deserialize)]
struct Placement { board:i64, asset:i64, x:f64, y:f64, width:f64 }
#[derive(Serialize)]
struct Space { id:i64, title:String, brief:String, reference:Option<i64>, archived:bool }
#[derive(Serialize)]
struct Snapshot { version: &'static str, profile:String, map_state:Vec<MapState>, empty_groups:Vec<BoardItem>, notes:Vec<BoardItem>, spaces:Vec<Space>, assets: Vec<Asset>, placements: Vec<BoardItem> }

// Positive keys are assets, negative keys are notes. Zero denotes an empty frame keyed by cluster.
#[derive(Serialize,serde::Deserialize,Debug,Clone,PartialEq)]
struct BoardItem {
    #[serde(default)] locked:bool,
    board:i64, asset:i64, x:f64, y:f64, width:f64, body:Option<String>, cluster:i64,
    #[serde(default)] label:String, #[serde(default)] style:i64,
    #[serde(default)] frame:Option<(i64,f64,f64,f64,f64,i64)>,
}

// Copies have their own positive canvas keys. Their body stores the shared library ID.
const COPY_BASE:i64=1<<40;
fn read_layout(db:&Connection, board:Option<i64>)->Result<Vec<BoardItem>> {
    let sql="SELECT p.board,p.asset,p.x,p.y,p.width,p.body,coalesce(g.cluster,0),coalesce(s.label,''),coalesce(s.style,0),f.color,f.x,f.y,f.width,f.height,f.radius,l.item IS NOT NULL
        FROM (SELECT board,asset,x,y,width,NULL AS body FROM placement WHERE ?1 IS NULL OR board=?1
        UNION ALL SELECT board,item,x,y,width,cast(source as text) FROM board_copy WHERE ?1 IS NULL OR board=?1
        UNION ALL SELECT board,id,x,y,width,body FROM board_note WHERE ?1 IS NULL OR board=?1) p
        LEFT JOIN board_lock l ON l.board=p.board AND l.item=p.asset AND l.frame_id=0
        LEFT JOIN board_group g ON g.board=p.board AND g.item=p.asset
        LEFT JOIN board_style s ON s.board=p.board AND s.item=p.asset
        LEFT JOIN group_frame f ON f.board=p.board AND f.cluster=g.cluster
        UNION ALL SELECT e.board,0,0.,0.,0.,NULL,e.cluster,e.label,0,f.color,f.x,f.y,f.width,f.height,f.radius,l.item IS NOT NULL
        FROM empty_group e JOIN group_frame f USING(board,cluster)
        LEFT JOIN board_lock l ON l.board=e.board AND l.item=0 AND l.frame_id=e.cluster
        WHERE ?1 IS NULL OR e.board=?1 ORDER BY 1,2,7";
    // A nullable OR predicate prevents indexed board lookups.
    let scoped;
    let query=if board.is_some(){scoped=sql.replace("?1 IS NULL OR ","");&scoped}else{sql};
    let mut stmt=db.prepare(query).map_err(err)?;
    let rows=stmt.query_map([board],|r|Ok(BoardItem{locked:r.get(15)?,board:r.get(0)?,asset:r.get(1)?,
        x:r.get(2)?,y:r.get(3)?,width:r.get(4)?,body:r.get(5)?,cluster:r.get(6)?,label:r.get(7)?,style:r.get(8)?,
        frame:match r.get::<_,Option<i64>>(9)? {
            Some(color)=>Some((color,r.get(10)?,r.get(11)?,r.get(12)?,r.get(13)?,r.get(14)?)),
            None=>None,
        }})).map_err(err)?;
    rows.collect::<std::result::Result<_,_>>().map_err(err)
}

#[cfg(test)]
fn apply_layout(db:&mut Connection,board:i64,before:&[BoardItem],after:&[BoardItem])->Result<()> {
    write_layout(db,board,before,after,false)
}
// Style 128 stores a board palette as source:rounding:height:#RRGGBB:...
fn valid_strip(body:&str)->bool {
    let mut fields=body.split(':');
    let mut number=||fields.next()?.parse::<u64>().ok();
    if number().is_none() || !matches!(number(),Some(0..=50)) || !matches!(number(),Some(6..=50)){return false;}
    let mut count=0;
    for color in fields{
        if color.len()!=7||!color.starts_with('#')||!color[1..].bytes().all(|b|b.is_ascii_hexdigit()){return false;}
        count+=1;
    }
    (1..=12).contains(&count)
}

fn layouts_match(current:&[BoardItem],before:&[BoardItem])->bool{
    let close=|a:f64,b:f64|(a-b).abs()<=1e-12*a.abs().max(1.);
    current.len()==before.len() && current.iter().zip(before).all(|(a,b)|
        a.locked==b.locked && a.board==b.board && a.asset==b.asset && a.cluster==b.cluster && a.body==b.body && a.style==b.style && a.label==b.label &&
        (match (a.frame,b.frame) {
            (Some((c,x,y,w,h,a)),Some((d,u,v,r,s,b)))=>a==b&&c==d&&close(x,u)&&close(y,v)&&close(w,r)&&close(h,s),
            (None,None)=>true,_=>false,
        }) && close(a.x,b.x)&&close(a.y,b.y)&&close(a.width,b.width))
}
fn write_layout(db:&mut Connection,board:i64,before:&[BoardItem],after:&[BoardItem],delta:bool)->Result<()> {
    let tx=db.transaction_with_behavior(TransactionBehavior::Immediate).map_err(err)?;
    write_layout_tx(&tx,board,before,after,delta)?;
    tx.commit().map_err(err)
}

fn write_layout_tx(tx:&Connection,board:i64,before:&[BoardItem],after:&[BoardItem],delta:bool)->Result<()> {
    let current=read_layout(tx,Some(board))?;
    let key=|p:&BoardItem|(p.asset,if p.asset==0{p.cluster}else{0});
    let affected:std::collections::HashSet<_>=before.iter().chain(after).map(key).collect();
    let mut expected=Vec::new();
    let mut target=Vec::new();
    let (before,after)=if delta {
        for p in current.iter().filter(|p|!affected.contains(&key(p))){
            expected.push(p.clone());target.push(p.clone());
        }
        expected.extend_from_slice(before);target.extend_from_slice(after);
        expected.sort_by_key(key);target.sort_by_key(key);
        (expected.as_slice(),target.as_slice())
    }else{(before,after)};
    if !layouts_match(&current,before){return Err("Доска изменилась. Откройте её заново.".into());}
    let previous:std::collections::HashSet<_>=current.iter().filter(|p|p.locked).map(key).collect();
    let next:std::collections::HashSet<_>=after.iter().filter(|p|p.locked).map(key).collect();
    for &(item,frame) in previous.difference(&next){
        tx.execute("DELETE FROM board_lock WHERE board=?1 AND item=?2 AND frame_id=?3",params![board,item,frame]).map_err(err)?;
    }
    for &(item,frame) in next.difference(&previous){
        tx.execute("INSERT INTO board_lock VALUES(?1,?2,?3)",params![board,item,frame]).map_err(err)?;
    }
    let mut seen=std::collections::HashSet::new();
    let mut frames=std::collections::HashMap::new();
    let mut empty=std::collections::HashMap::new();
    let occupied:std::collections::HashSet<_>=after.iter().filter(|p|p.asset!=0).map(|p|p.cluster).collect();
    for p in after {
        if p.cluster!=0 && frames.insert(p.cluster,p.frame).is_some_and(|old|old!=p.frame) {
            return Err("Недопустимый размер или положение.".into());
        }
        if let Some((color,x,y,w,h,radius))=p.frame {
            if p.cluster==0 || !(0..=48).contains(&radius) || !(-1..=0xffffff).contains(&color) || ![x,y,w,h].iter().all(|n|n.is_finite())
                || !((w==0. && h==0.) || (w>0. && h>0.)) {
                return Err("Недопустимый размер или положение.".into());
            }
        }
        if p.asset==0 {
            if p.board!=board || p.cluster<=0 || p.label.chars().count()>80 || p.body.is_some()
                || !p.frame.is_some_and(|f|f.3>0.) || occupied.contains(&p.cluster)
                || empty.insert(p.cluster,&p.label).is_some() {
                return Err("Недопустимый размер или положение.".into());
            }
            continue;
        }
        if p.board!=board || !seen.insert(p.asset) || !p.x.is_finite() || !p.y.is_finite()
            || !(32.0..=8192.0).contains(&p.width) || p.asset==0 || p.cluster<0
            || (p.asset<0||p.asset>=COPY_BASE)!=p.body.is_some() || p.label.chars().count()>80 || !(0..=128).contains(&p.style) || (p.style==128&&!valid_strip(p.body.as_deref().unwrap_or("")))
            || (p.cluster==0&&!p.label.is_empty()) || (p.asset>0&&p.style!=0)
            || p.body.as_ref().is_some_and(|s|s.trim().is_empty()||s.chars().count()>2000) {
            return Err("Недопустимый размер или положение.".into());
        }
        let old=current.binary_search_by_key(&p.asset,|v|v.asset).ok().map(|i|&current[i]);
        if old==Some(p){continue;}
        if p.asset>=COPY_BASE {
            let source=p.body.as_deref().unwrap_or("").parse::<i64>().map_err(err)?;
            if !(1..COPY_BASE).contains(&source)||p.asset>9007199254740991{return Err("Изображение не найдено.".into());}
            tx.execute("INSERT INTO board_copy VALUES(?1,?2,?3,?4,?5,?6)
                ON CONFLICT(board,item) DO UPDATE SET source=excluded.source,x=excluded.x,y=excluded.y,width=excluded.width",
                params![board,p.asset,source,p.x,p.y,p.width]).map_err(err)?;
        } else if let Some(text)=&p.body {
            tx.execute("INSERT INTO board_note(board,id,x,y,width,body) VALUES(?1,?2,?3,?4,?5,?6)
                ON CONFLICT(board,id) DO UPDATE SET x=excluded.x,y=excluded.y,width=excluded.width,body=excluded.body",
                params![board,p.asset,p.x,p.y,p.width,text]).map_err(err)?;
        } else {
            tx.execute("INSERT INTO placement(board,asset,x,y,width) VALUES(?1,?2,?3,?4,?5)
                ON CONFLICT(board,asset) DO UPDATE SET x=excluded.x,y=excluded.y,width=excluded.width",
                params![board,p.asset,p.x,p.y,p.width]).map_err(err)?;
        }
        if old.map_or("",|v|v.label.as_str())!=p.label || old.map_or(0,|v|v.style)!=p.style {
            tx.execute("DELETE FROM board_style WHERE board=?1 AND item=?2",params![board,p.asset]).map_err(err)?;
            if p.style!=0 || !p.label.is_empty() {
                tx.execute("INSERT INTO board_style(board,item,label,style) VALUES(?1,?2,?3,?4)",
                    params![board,p.asset,p.label,p.style]).map_err(err)?;
            }
        }
        if old.map_or(0,|v|v.cluster)!=p.cluster {
            tx.execute("DELETE FROM board_group WHERE board=?1 AND item=?2",params![board,p.asset]).map_err(err)?;
            if p.cluster!=0 {
                tx.execute("INSERT INTO board_group VALUES(?1,?2,?3)",params![board,p.asset,p.cluster]).map_err(err)?;
            }
        }
    }
    for p in current.iter().filter(|v|v.asset!=0&&!seen.contains(&v.asset)) {
        let sql=if p.asset>=COPY_BASE {"DELETE FROM board_copy WHERE board=?1 AND item=?2"}
            else if p.asset<0 {"DELETE FROM board_note WHERE board=?1 AND id=?2"}
            else {"DELETE FROM placement WHERE board=?1 AND asset=?2"};
        tx.execute(sql,params![board,p.asset]).map_err(err)?;
        tx.execute("DELETE FROM board_style WHERE board=?1 AND item=?2",params![board,p.asset]).map_err(err)?;
        tx.execute("DELETE FROM board_group WHERE board=?1 AND item=?2",params![board,p.asset]).map_err(err)?;
    }
    let old_frames:std::collections::HashMap<_,_>=current.iter().filter_map(|p|p.frame.map(|f|(p.cluster,f))).collect();
    for cluster in old_frames.keys() {
        if frames.get(cluster).copied().flatten().is_none() {
            tx.execute("DELETE FROM group_frame WHERE board=?1 AND cluster=?2",params![board,cluster]).map_err(err)?;
        }
    }
    for (cluster,frame) in frames {
        if let Some((color,x,y,w,h,radius))=frame {
            if old_frames.get(&cluster).copied()==frame {continue;}
            tx.execute("INSERT OR REPLACE INTO group_frame(board,cluster,color,x,y,width,height,radius)
                VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",params![board,cluster,color,x,y,w,h,radius]).map_err(err)?;
        }
    }
    for row in current.iter().filter(|p|p.asset==0&&!empty.contains_key(&p.cluster)) {
        tx.execute("DELETE FROM empty_group WHERE board=?1 AND cluster=?2",params![board,row.cluster]).map_err(err)?;
    }
    for (cluster,label) in empty {
        tx.execute("INSERT INTO empty_group(board,cluster,label) VALUES(?1,?2,?3)
            ON CONFLICT(board,cluster) DO UPDATE SET label=excluded.label WHERE label<>excluded.label",
            params![board,cluster,label]).map_err(err)?;
    }
    Ok(())
}

#[tauri::command]
async fn save_layout(app:tauri::AppHandle,board:i64,before:Vec<BoardItem>,after:Vec<BoardItem>,delta:Option<bool>)->Result<()> {
    tauri::async_runtime::spawn_blocking(move ||write_layout(&mut app.state::<Storage>().connection()?,board,&before,&after,delta.unwrap_or(false))).await.map_err(err)?
}

impl Storage {
    fn open(root: PathBuf) -> Result<Self> {
        fs::create_dir_all(root.join("assets")).map_err(err)?;
        let store = Self(root);
        let mut db=Connection::open(store.0.join("atlas.sqlite3")).map_err(err)?;
        db.busy_timeout(std::time::Duration::from_secs(3)).map_err(err)?;
        archive::migrate(&mut db)?;
        Ok(store)
    }

    fn connection(&self) -> Result<Connection> {
        let c = Connection::open_with_flags(self.0.join("atlas.sqlite3"),rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE).map_err(err)?;
        c.busy_timeout(std::time::Duration::from_secs(3)).map_err(err)?;
        c.pragma_update(None, "foreign_keys", "ON").map_err(err)?;
        Ok(c)
    }

    fn set_reference(&self,board:i64,asset:Option<i64>)->Result<()> {
        let db=self.connection()?;
        if let Some(id)=asset {
            db.execute("INSERT INTO brief_reference(board,asset) VALUES(?1,?2)
                ON CONFLICT(board) DO UPDATE SET asset=excluded.asset",params![board,id]).map_err(err)?;
        } else {
            db.execute("DELETE FROM brief_reference WHERE board=?1",[board]).map_err(err)?;
        }
        Ok(())
    }

    fn snapshot(&self) -> Result<Snapshot> {
        let db = self.connection()?;
        let c = db.unchecked_transaction().map_err(err)?;
        let mut w=c.prepare("SELECT w.id,w.title,w.brief,r.asset,EXISTS(SELECT 1 FROM archived_space a WHERE a.board=w.id) FROM workspace w LEFT JOIN brief_reference r ON r.board=w.id ORDER BY w.id").map_err(err)?;
        let spaces=w.query_map([],|r|Ok(Space{id:r.get(0)?,title:r.get(1)?,brief:r.get(2)?,reference:r.get(3)?,archived:r.get(4)?})).map_err(err)?
            .collect::<std::result::Result<_,_>>().map_err(err)?;
        let mut a = c.prepare("SELECT id,name,tags,description FROM asset ORDER BY id").map_err(err)?;
        let assets = a.query_map([], |r| Ok(Asset{id:r.get(0)?, name:r.get(1)?,tags:r.get(2)?,description:r.get(3)?})).map_err(err)?
            .collect::<std::result::Result<_,_>>().map_err(err)?;
        let (empty_groups,items):(Vec<_>,Vec<_>)=read_layout(&c,None)?.into_iter().partition(|p|p.asset==0);
        let (notes,placements)=items.into_iter().partition(|p|p.asset<0);
        let profile=self.0.to_string_lossy().to_string();
        let mut query=c.prepare("SELECT board,emoji,x,y FROM map_state").map_err(err)?;
        let map_state=query.query_map([],|r|Ok(MapState{board:r.get(0)?,emoji:r.get(1)?,x:r.get(2)?,y:r.get(3)?})).map_err(err)?
            .collect::<std::result::Result<_,_>>().map_err(err)?;
        Ok(Snapshot{version:env!("CARGO_PKG_VERSION"),profile,map_state,spaces,assets,placements,notes,empty_groups})
    }

    fn library_info(&self)->Result<LibraryInfo>{
        let db=self.connection()?;
        let mut query=db.prepare("SELECT file FROM asset").map_err(err)?;
        let mut info=LibraryInfo{bytes:0,missing:0,version:env!("CARGO_PKG_VERSION")};
        for row in query.query_map([],|r|r.get::<_,String>(0)).map_err(err)?{
            let file=row.map_err(err)?;
            if !valid_file(&file){return Err("Неизвестный путь изображения.".into());}
            match fs::metadata(self.0.join("assets").join(file)){
                Ok(m) if m.is_file()=>info.bytes+=m.len(),
                _=>info.missing+=1,
            }
        }
        Ok(info)
    }

    // Index legacy originals once. Never merge existing records or trust a stale digest alone.
    fn index_originals(&self,db:&mut Connection)->Result<()>{
        let mut query=db.prepare("SELECT id,file FROM asset LEFT JOIN asset_fingerprint ON asset.id=asset_fingerprint.asset WHERE digest IS NULL").map_err(err)?;
        let files=query.query_map([],|r|Ok((r.get::<_,i64>(0)?,r.get::<_,String>(1)?))).map_err(err)?
            .collect::<std::result::Result<Vec<_>,_>>().map_err(err)?;
        drop(query);
        for chunk in files.chunks(64){
            let mut hashes=Vec::new();
            for (id,file) in chunk{
                if !valid_file(file){continue;}
                let Ok(input)=fs::File::open(self.0.join("assets").join(file)) else{continue};
                let mut bytes=Vec::new();
                if input.take(MAX_FILE+1).read_to_end(&mut bytes).is_ok()&&bytes.len() as u64<=MAX_FILE{
                    hashes.push((*id,Sha256::digest(&bytes)));
                }
            }
            let tx=db.transaction().map_err(err)?;
            for (id,hash) in hashes{
                tx.execute("INSERT OR IGNORE INTO asset_fingerprint VALUES(?1,?2)",params![id,&hash[..]]).map_err(err)?;
            }
            tx.commit().map_err(err)?;
        }
        Ok(())
    }

    fn import(&self, source: &Path) -> Result<Imported> {
        let input = fs::File::open(source).map_err(err)?;
        if !input.metadata().map_err(err)?.is_file() { return Err("Выбери обычный файл.".into()); }
        let mut bytes = Vec::new();
        input.take(MAX_FILE + 1).read_to_end(&mut bytes).map_err(err)?;
        self.import_bytes(source,&bytes,Destination::Library)
    }

    fn import_bytes(&self,source:&Path,bytes:&[u8],destination:Destination)->Result<Imported> {
        if bytes.len() as u64 > MAX_FILE { return Err("Файл не больше 20 МБ.".into()); }
        static IMPORT:std::sync::Mutex<()>=std::sync::Mutex::new(());
        let _guard=IMPORT.lock().map_err(err)?;
        let mut c=self.connection()?;
        self.index_originals(&mut c)?;
        let hash=Sha256::digest(bytes);
        let mut query=c.prepare("SELECT asset FROM asset_fingerprint WHERE digest=?1 ORDER BY asset").map_err(err)?;
        let candidates=query.query_map([&hash[..]],|r|r.get::<_,i64>(0)).map_err(err)?
            .collect::<std::result::Result<Vec<_>,_>>().map_err(err)?;
        drop(query);
        let existing=candidates.into_iter().find(|&id|self.original(id).is_ok_and(|v|v==bytes));
        if let (Some(id),Destination::Library)=(existing,destination){return Ok(Imported{id,reused:true});}
        let (ext,thumb)=thumbnail::generate(bytes)?;
        let name: String = source.file_stem().and_then(|v|v.to_str()).unwrap_or("Изображение").chars().take(100).collect();
        let token = SystemTime::now().duration_since(UNIX_EPOCH).map_err(err)?.as_nanos();
        let file_name = format!("{}-{token}.{ext}", std::process::id());
        let target = self.0.join("assets").join(&file_name);
        let stage = target.with_extension("partial");
        if existing.is_none(){
            let mut f=fs::File::create_new(&stage).map_err(err)?;
            let written=f.write_all(bytes).and_then(|_|f.sync_all());drop(f);
            if let Err(e)=written{let _=fs::remove_file(stage);return Err(err(e));}
        }
        let result = (|| {
            let tx = c.transaction_with_behavior(TransactionBehavior::Immediate).map_err(err)?;
            let mut id=if let Some(id)=existing{id}else{
                tx.execute("INSERT INTO asset(name,file) VALUES(?1,?2)", params![name,file_name]).map_err(err)?;
                let id=tx.last_insert_rowid();
                tx.execute("INSERT INTO asset_fingerprint VALUES(?1,?2)",params![id,&hash[..]]).map_err(err)?;
                id
            };
            match destination {
                Destination::Library=>{},
                Destination::Reference(board)=>{
                    tx.execute("INSERT INTO brief_reference(board,asset) VALUES(?1,?2)
                        ON CONFLICT(board) DO UPDATE SET asset=excluded.asset",params![board,id]).map_err(err)?;
                }
                Destination::Canvas{board,cluster,x,center_y,width}=>{
                    let reader=png::Decoder::new(Cursor::new(&thumb)).read_info().map_err(err)?;
                    let (w,h)=reader.info().size();
                    let y=center_y-width*h as f64/(2.0*w as f64);
                    if !x.is_finite() || !y.is_finite() || !(32.0..=8192.0).contains(&width) {
                        return Err("Недопустимый размер или положение.".into());
                    }
                    let placed=tx.query_row("SELECT EXISTS(SELECT 1 FROM placement WHERE board=?1 AND asset=?2)",
                        params![board,id],|r|r.get::<_,bool>(0)).map_err(err)?;
                    if placed{
                        let key:i64=tx.query_row("SELECT coalesce(max(item)+1,?2) FROM board_copy WHERE board=?1",
                            params![board,COPY_BASE],|r|r.get(0)).map_err(err)?;
                        tx.execute("INSERT INTO board_copy VALUES(?1,?2,?3,?4,?5,?6)",
                            params![board,key,id,x,y,width]).map_err(err)?;
                        id=key;
                    }else{
                        tx.execute("INSERT INTO placement(board,asset,x,y,width) VALUES(?1,?2,?3,?4,?5)",
                            params![board,id,x,y,width]).map_err(err)?;
                    }
                    if cluster!=0 {
                        let label:String=tx.query_row("SELECT label FROM empty_group WHERE board=?1 AND cluster=?2
                            UNION ALL SELECT coalesce(s.label,'') FROM board_group g LEFT JOIN board_style s USING(board,item)
                            WHERE g.board=?1 AND g.cluster=?2 LIMIT 1",params![board,cluster],|r|r.get(0)).map_err(err)?;
                        tx.execute("DELETE FROM empty_group WHERE board=?1 AND cluster=?2",params![board,cluster]).map_err(err)?;
                        tx.execute("INSERT INTO board_group(board,item,cluster) VALUES(?1,?2,?3)",params![board,id,cluster]).map_err(err)?;
                        if !label.is_empty(){
                            tx.execute("INSERT INTO board_style(board,item,label,style) VALUES(?1,?2,?3,0)",params![board,id,label]).map_err(err)?;
                        }
                    }
                }
            }
            if existing.is_none(){
                if target.exists() { return Err("Конфликт имён временного файла.".into()); }
                fs::rename(&stage, &target).map_err(err)?;
            }
            // Publish the file before committing its reference. On interrupted commits,
            // a stray managed file is preferable to a broken database reference.
            tx.commit().map_err(err)?;
            if existing.is_none(){thumbnail::cache(&self.0,&file_name,&thumb);}
            Ok(Imported{id,reused:existing.is_some()})
        })();
        if result.is_err()&&existing.is_none(){ let _ = fs::remove_file(stage); }
        result
    }

    fn asset_file(&self,id:i64)->Result<String>{
        let file: String = self.connection()?.query_row("SELECT file FROM asset WHERE id=?1", [id], |r|r.get(0))
            .optional().map_err(err)?.ok_or("Изображение не найдено.")?;
        if !valid_file(&file) {
            return Err("Неизвестный путь изображения.".into());
        }
        Ok(file)
    }

    fn original(&self,id:i64)->Result<Vec<u8>> {
        let file=self.asset_file(id)?;
        let mut data=Vec::new();
        fs::File::open(self.0.join("assets").join(file)).map_err(err)?
            .take(MAX_FILE+1).read_to_end(&mut data).map_err(err)?;
        if data.len() as u64>MAX_FILE {return Err("Файл слишком большой.".into());}
        Ok(data)
    }

    fn preview(&self, id: i64, large:bool) -> Result<String> {
        let bytes = if large {
            thumbnail::scaled(&self.original(id)?,1024)?.1
        } else {thumbnail::load(&self.0,&self.asset_file(id)?)?};
        Ok(format!("data:image/png;base64,{}", STANDARD.encode(bytes)))
    }

    fn edit(&self, asset:i64, name:&str, tags:Option<&str>, description:&str) -> Result<()> {
        let name = name.trim();
        if name.is_empty() || name.chars().count()>100 { return Err("Название должно содержать от 1 до 100 символов.".into()); }
        if tags.is_some_and(|t|t.chars().count()>500) || description.chars().count()>5000 {return Err("Слишком длинные теги или описание.".into());}
        let n=self.connection()?.execute("UPDATE asset SET name=?1,tags=COALESCE(?2,tags),description=?3 WHERE id=?4",
            params![name,tags.map(str::trim),description,asset]).map_err(err)?;
        if n==0 { return Err("Изображение не найдено.".into()); }
        Ok(())
    }


}

fn validate_png(bytes: &[u8]) -> Result<()> {
    let decoder=png::Decoder::new_with_limits(Cursor::new(bytes),png::Limits {bytes:64*1024*1024});
    let mut reader=decoder.read_info().map_err(|_|"Файл не является читаемым PNG.".to_string())?;
    let size=reader.output_buffer_size().filter(|&n|n<=64*1024*1024)
        .ok_or("Слишком большие размеры PNG.")?;
    let mut output=vec![0;size];
    reader.next_frame(&mut output).map_err(|_|"PNG повреждён или слишком велик.".to_string())?;
    Ok(())
}

#[tauri::command]
async fn snapshot(app:tauri::AppHandle) -> Result<Snapshot> {
    tauri::async_runtime::spawn_blocking(move ||app.try_state::<Storage>().ok_or("Atlas is not ready")?.snapshot()).await.map_err(err)?
}

#[derive(Serialize)]
struct Batch { added:usize,reused:usize, errors:Vec<String> }

// Only accept bytes the user dropped. The supplied name is never opened as a path.
#[tauri::command]
async fn import_drop(app:tauri::AppHandle,request:tauri::ipc::Request<'_>)->Result<Imported>{
    let tauri::ipc::InvokeBody::Raw(data)=request.body() else {return Err("Invalid drop".into())};
    if data.len() as u64>MAX_FILE {return Err("Файл не больше 20 МБ.".into());}
    let header=|key:&str|request.headers().get(key).and_then(|v|v.to_str().ok()).ok_or_else(||String::from("Invalid drop"));
    let name=String::from_utf8(STANDARD.decode(header("x-name")?).map_err(err)?).map_err(err)?;
    let board=header("x-board")?.parse::<i64>().map_err(err)?;
    let dest=match header("x-target")? {
        "library"=>Destination::Library,
        "reference"=>Destination::Reference(board),
        "canvas"=>Destination::Canvas{board,cluster:header("x-cluster")?.parse().map_err(err)?,x:header("x-left")?.parse().map_err(err)?,
            center_y:header("x-center")?.parse().map_err(err)?,width:header("x-width")?.parse().map_err(err)?},
        _=>return Err("Invalid drop".into()),
    };
    let bytes=data.clone();
    tauri::async_runtime::spawn_blocking(move ||app.state::<Storage>().import_bytes(Path::new(&name),&bytes,dest))
        .await.map_err(err)?
}

#[tauri::command]
async fn import_images(app: tauri::AppHandle, english: bool) -> Result<Option<Batch>> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(files)=app.dialog().file().add_filter(if english {"Images"} else {"Изображения"}, &["png","jpg","jpeg","webp"])
            .blocking_pick_files() else { return Ok(None); };
        let store=app.state::<Storage>();
        let mut batch=Batch{added:0,reused:0,errors:Vec::new()};
        for file in files {
            match file.into_path() {
                Ok(path)=>match store.import(&path) {
                    Ok(item) if item.reused=>batch.reused+=1,
                    Ok(_)=>batch.added+=1,
                    Err(e)=>batch.errors.push(format!("{} — {e}",path.file_name().unwrap_or_default().to_string_lossy()))
                },
                Err(e)=>batch.errors.push(err(e))
            }
        }
        Ok(Some(batch))
    }).await.map_err(err)?
}

#[tauri::command]
async fn original(app:tauri::AppHandle,id:i64,board_detail:Option<bool>)->Result<tauri::ipc::Response>{
    let bytes=tauri::async_runtime::spawn_blocking(move ||{
        let data=app.state::<Storage>().original(id)?;
        if board_detail.unwrap_or(false){thumbnail::board_detail(data)}else{Ok(data)}
    }).await.map_err(err)??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
async fn preview(app: tauri::AppHandle, id: i64, large:Option<bool>) -> Result<String> {
    tauri::async_runtime::spawn_blocking(move ||app.state::<Storage>().preview(id,large.unwrap_or(false))).await.map_err(err)?
}

#[tauri::command]
fn edit(store: State<'_, Storage>,asset:i64,name:String,tags:Option<String>,description:String)->Result<()> {
    store.edit(asset,&name,tags.as_deref(),&description)
}

#[tauri::command]
fn change_tags(store:State<'_,Storage>,board:i64,ids:Vec<i64>,tag:String,remove:bool)->Result<Vec<(i64,String)>> {
    tags::change(&mut store.connection()?,board,ids,&tag,remove)
}

#[tauri::command]
fn set_space_archived(store:State<'_,Storage>,board:i64,archived:bool)->Result<()> {
    let db=store.connection()?;
    let sql=if archived {
        "INSERT OR IGNORE INTO archived_space(board) VALUES(?1)"
    } else {
        "DELETE FROM archived_space WHERE board=?1"
    };
    db.execute(sql,[board]).map_err(err)?;
    Ok(())
}

#[tauri::command]
fn delete_space(store:State<'_,Storage>,board:i64,title:String,brief:String,layout:Vec<BoardItem>,reference:Option<i64>)->Result<()> {
    delete_checked(&mut store.connection()?,board,&title,&brief,&layout,reference)
}

fn delete_checked(db:&mut Connection,board:i64,title:&str,brief:&str,layout:&[BoardItem],reference:Option<i64>)->Result<()> {
    let tx=db.transaction_with_behavior(TransactionBehavior::Immediate).map_err(err)?;
    let matches=tx.prepare("SELECT 1 FROM workspace WHERE id=?1 AND title=?2 AND brief=?3")
        .map_err(err)?.exists(params![board,title,brief]).map_err(err)?;
    let cover:Option<i64>=tx.query_row("SELECT (SELECT asset FROM brief_reference WHERE board=?1)",[board],|r|r.get(0)).map_err(err)?;
    if !matches || cover!=reference || !layouts_match(&read_layout(&tx,Some(board))?,layout) {
        return Err("Пространство изменилось. Откройте карту заново.".into());
    }
    tx.execute("DELETE FROM placement WHERE board=?1",[board]).map_err(err)?;
    tx.execute("DELETE FROM workspace WHERE id=?1",[board]).map_err(err)?;
    tx.commit().map_err(err)
}

#[tauri::command]
fn create_space(store:State<'_,Storage>, title:String,emoji:String,initial_brief:Option<String>)->Result<i64> {
    create_checked(&mut store.connection()?,&title,&emoji,initial_brief.as_deref().unwrap_or(""))
}

fn create_checked(db:&mut Connection,title:&str,emoji:&str,brief:&str)->Result<i64> {
    if emoji.chars().count()>32{return Err("Некорректный эмодзи".into());}
    if title.trim().is_empty(){return Err("Укажи название пространства.".into());}
    let tx=db.transaction_with_behavior(TransactionBehavior::Immediate).map_err(err)?;
    tx.execute("UPDATE space_sequence SET last_id=last_id+1",[]).map_err(err)?;
    tx.execute("INSERT INTO workspace(id,title,brief) SELECT last_id,?1,?2 FROM space_sequence",[title.trim(),brief]).map_err(err)?;
    let id=tx.last_insert_rowid();
    tx.execute("INSERT INTO map_state(board,emoji) VALUES(?1,?2)",params![id,emoji]).map_err(err)?;
    tx.commit().map_err(err)?;
    Ok(id)
}

#[tauri::command]
fn place_group(store:State<'_,Storage>,board:i64,items:Vec<Placement>)->Result<()> {
    update_group(&mut store.connection()?,board,&items)
}

fn update_group(c:&mut Connection,board:i64,items:&[Placement])->Result<()> {
    let tx=c.transaction_with_behavior(TransactionBehavior::Immediate).map_err(err)?;
    for p in items {
        if p.board!=board || !p.x.is_finite() || !p.y.is_finite() || !(32.0..=8192.0).contains(&p.width) {
            return Err("Недопустимый размер или положение.".into());
        }
        let n=tx.prepare_cached("UPDATE placement SET x=?3,y=?4,width=?5 WHERE board=?1 AND asset=?2").map_err(err)?
            .execute(params![board,p.asset,p.x,p.y,p.width]).map_err(err)?;
        if n!=1 {return Err("Размещение не найдено.".into());}
    }
    tx.commit().map_err(err)
}

#[test]
fn group_is_atomic_and_board_local(){
    let mut c=Connection::open_in_memory().unwrap();
    c.execute_batch("CREATE TABLE placement(board,asset,x,y,width); INSERT INTO placement VALUES(1,1,0,0,60),(1,2,0,0,60),(2,1,0,0,60)").unwrap();
    let at=|asset|Placement{board:1,asset,x:5.,y:8.,width:90.};
    let total=|db:&Connection|db.query_row("SELECT sum(width) FROM placement",[],|r|r.get::<_,f64>(0)).unwrap();
    assert!(update_group(&mut c,1,&[at(1),at(3)]).is_err());
    assert_eq!(total(&c),180.);
    update_group(&mut c,1,&[at(1),at(2)]).unwrap();
    assert_eq!(total(&c),240.);
}

#[tauri::command]
fn place(store:State<'_,Storage>,board:i64,asset:i64,x:f64,y:f64,width:f64,create:bool)->Result<()> {
    if !x.is_finite() || !y.is_finite() || !(32.0..=8192.0).contains(&width) {
        return Err("Недопустимый размер или положение.".into());
    }
    let sql=if create {
        "INSERT INTO placement(board,asset,x,y,width) VALUES(?1,?2,?3,?4,?5)"
    } else {
        "UPDATE placement SET x=?3,y=?4,width=?5 WHERE board=?1 AND asset=?2"
    };
    let n=store.connection()?.execute(sql,params![board,asset,x,y,width]).map_err(err)?;
    if n!=1 {return Err("Размещение не найдено.".into());}
    Ok(())
}

#[tauri::command]
fn detach_group(store:State<'_,Storage>,board:i64,assets:Vec<i64>)->Result<()> {
    remove_placements(&mut store.connection()?,board,&assets)
}

fn remove_placements(c:&mut Connection,board:i64,assets:&[i64])->Result<()> {
    let tx=c.transaction_with_behavior(TransactionBehavior::Immediate).map_err(err)?;
    for asset in assets {
        if tx.execute("DELETE FROM placement WHERE board=?1 AND asset=?2",params![board,asset]).map_err(err)?!=1 {
            return Err("Размещение не найдено.".into());
        }
    }
    tx.commit().map_err(err)
}

#[test]
fn remove_only_selected_placements(){
    let mut c=Connection::open_in_memory().unwrap();
    c.execute_batch("CREATE TABLE placement(board,asset); INSERT INTO placement VALUES(1,1),(1,2),(2,1)").unwrap();
    assert!(remove_placements(&mut c,1,&[1,3]).is_err());
    remove_placements(&mut c,1,&[1,2]).unwrap();
    assert_eq!(c.query_row("SELECT group_concat(board) FROM placement",[],|r|r.get::<_,String>(0)).unwrap(),"2");
}

#[tauri::command]
fn detach(store:State<'_,Storage>,board:i64,asset:i64)->Result<()> {
    store.connection()?.execute("DELETE FROM placement WHERE board=?1 AND asset=?2",params![board,asset]).map_err(err)?;
    Ok(())
}

fn valid_file(file:&str)->bool {
    file.rsplit_once('.').is_some_and(|(stem,ext)| matches!(ext,"png"|"jpg"|"webp") && !stem.is_empty() && stem.bytes().all(|b|b.is_ascii_digit()||b==b'-'))
}

#[tauri::command]
fn set_reference(store:State<'_,Storage>, board:i64, asset:Option<i64>)->Result<()> {
    store.set_reference(board,asset)
}

#[tauri::command]
fn save_workspace(store:State<'_,Storage>,board:i64,title:String,brief:String,automatic:Option<bool>)->Result<()> {
    brief_history::save(&mut store.connection()?,board,&title,&brief,automatic.unwrap_or(false))
}

use std::sync::atomic::{AtomicBool,Ordering};
#[tauri::command]
fn guard_close(ready:State<'_,AtomicBool>){ready.store(true,Ordering::Release);}
#[tauri::command]
fn finish_close(window:tauri::WebviewWindow)->Result<()>{window.destroy().map_err(err)}

fn main() {
    tauri::Builder::default()
        .manage(AtomicBool::new(false))
        .on_window_event(|window,event|{
            if let tauri::WindowEvent::CloseRequested{api,..}=event {
                if window.state::<AtomicBool>().load(Ordering::Acquire) {
                    if let Some(web)=window.get_webview_window("main"){
                        if web.eval("window.atlasClose?.()").is_ok(){api.prevent_close();}
                    }
                }
            }
        })
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let mut base=app.path().app_local_data_dir()?;
            let mut folder=String::from("workspace");
            for arg in std::env::args().skip(1) {
                if let Some(id)=arg.strip_prefix("--test=") {
                    if !archive::numeric(id) { return Err("Некорректный тестовый профиль".into()); }
                    base=base.join(format!("test-{id}"));
                }
                if let Some(id)=arg.strip_prefix("--open=restored-") {
                    if !archive::numeric(id) { return Err("Некорректное имя папки".into()); }
                    folder=format!("restored-{id}");
                }
            }
            let root=base.join(&folder);
            if folder!="workspace" && !root.join("atlas.sqlite3").is_file() {
                return Err("Восстановленная папка не найдена".into());
            }
            #[cfg(windows)]
            {
                let lock=match workspace_lock(&root){
                    Ok(lock)=>lock,
                    Err(message)=>{
                        if let Some(window)=app.get_webview_window("main"){let _=window.hide();}
                        app.dialog().message(message).title("Atlas").show(|_|std::process::exit(1));
                        return Ok(());
                    }
                };
                app.manage(lock);
            }
            if folder!="workspace" {
                if let Some(window)=app.get_webview_window("main"){let _=window.set_title(&format!("Atlas · {folder}"));}
            }
            app.manage(Storage::open(root).map_err(std::io::Error::other)?);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![brief_history::brief_versions,brief_history::restore_brief,portable::duplicate_space,portable::transfer_space,export::save_export,export::export_sizes,library_info,open_data,open_repository,guard_close,finish_close,archive::archive,archive::auto_backup,archive::backups,archive::open_recovered,save_map,set_reference,save_workspace,snapshot,import_images,import_drop,original,preview,edit,save_layout,place,place_group,detach_group,detach,create_space,change_tags,set_space_archived,delete_space])
        .run(tauri::generate_context!())
        .expect("Atlas Local could not start");
}


#[test]
fn stale_deletion_preserves_notes_and_ids_are_not_reused(){
    let root=PathBuf::from("target").join(format!("stale-{}",std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
    let store=Storage::open(root.clone()).unwrap();
    let mut first=store.connection().unwrap();
    let id=create_checked(&mut first,"Board","","").unwrap();
    let mut other=store.connection().unwrap();
    let note=BoardItem{locked:false,board:id,asset:-1,x:0.,y:0.,width:100.,body:Some("Keep".into()),cluster:0,label:String::new(),style:0,frame:None};
    write_layout(&mut other,id,&[],&[note.clone()],true).unwrap();
    assert!(delete_checked(&mut first,id,"Board","",&[],None).is_err());
    let saved=read_layout(&other,Some(id)).unwrap();
    assert_eq!(saved,vec![note]);
    delete_checked(&mut first,id,"Board","",&saved,None).unwrap();
    let reopened=Storage::open(root).unwrap();
    let next=create_checked(&mut reopened.connection().unwrap(),"Board","","").unwrap();
    assert!(next>id);
    assert!(delete_checked(&mut other,id,"Board","",&[],None).is_err());
    assert!(reopened.snapshot().unwrap().spaces.iter().any(|s|s.id==next));
}

#[test]
fn clean_template_space(){
    let mut db=Connection::open_in_memory().unwrap();
    archive::migrate(&mut db).unwrap();
    db.execute_batch("UPDATE workspace SET brief='Private';
        INSERT INTO asset(id,name,file) VALUES(1,'Photo','1.png');
        INSERT INTO brief_reference(board,asset) VALUES(1,1);
        INSERT INTO placement VALUES(1,1,30,45,200);").unwrap();
    let text="1. Событие?\n\n\n2. Когда?\n";
    let id=create_checked(&mut db,"Poster","🎨",text).unwrap();
    let brief=|id:i64|db.query_row("SELECT brief FROM workspace WHERE id=?1",[id],|r|r.get::<_,String>(0)).unwrap();
    assert_eq!(brief(1),"Private");
    assert_eq!(brief(id),text);
    assert_eq!(db.query_row("SELECT count(*) FROM brief_reference WHERE board=?1",[id],|r|r.get::<_,i64>(0)).unwrap(),0);
    assert!(read_layout(&db,Some(id)).unwrap().is_empty());
}
