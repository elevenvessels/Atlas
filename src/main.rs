#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod thumbnail;
mod archive;
use std::{fs, io::{Cursor, Read, Write}, path::{Path, PathBuf}, time::{SystemTime, UNIX_EPOCH}};
use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::Serialize;
use tauri::{Manager, State};
use tauri_plugin_dialog::DialogExt;

const MAX_FILE: u64 = 20 * 1024 * 1024;
type Result<T> = std::result::Result<T, String>;
fn err(e: impl std::fmt::Display) -> String { e.to_string() }
struct Storage(PathBuf);

#[derive(Clone, Copy)]
enum Destination {
    Library,
    Reference(i64),
    Canvas { board:i64, x:f64, center_y:f64, width:f64 },
}

#[derive(Serialize)]
struct Asset { id:i64, name:String, tags:String, description:String }
#[derive(Serialize,serde::Deserialize)]
struct Placement { board:i64, asset:i64, x:f64, y:f64, width:f64 }
#[derive(Serialize)]
struct Space { id:i64, title:String, brief:String, reference:Option<i64> }
#[derive(Serialize)]
struct Snapshot { empty_groups:Vec<BoardItem>, notes:Vec<BoardItem>, spaces:Vec<Space>, assets: Vec<Asset>, placements: Vec<BoardItem> }

// Positive keys are assets, negative keys are notes. Zero denotes an empty frame keyed by cluster.
#[derive(Serialize,serde::Deserialize,Debug,Clone,PartialEq)]
struct BoardItem {
    board:i64, asset:i64, x:f64, y:f64, width:f64, body:Option<String>, cluster:i64,
    #[serde(default)] label:String, #[serde(default)] style:i64,
    #[serde(default)] frame:Option<(i64,f64,f64,f64,f64,i64)>,
}

fn read_layout(db:&Connection, board:Option<i64>)->Result<Vec<BoardItem>> {
    let mut stmt=db.prepare("SELECT p.board,p.asset,p.x,p.y,p.width,p.body,coalesce(g.cluster,0),coalesce(s.label,''),coalesce(s.style,0),f.color,f.x,f.y,f.width,f.height,f.radius
        FROM (SELECT board,asset,x,y,width,NULL AS body FROM placement WHERE ?1 IS NULL OR board=?1
        UNION ALL SELECT board,id,x,y,width,body FROM board_note WHERE ?1 IS NULL OR board=?1) p
        LEFT JOIN board_group g ON g.board=p.board AND g.item=p.asset
        LEFT JOIN board_style s ON s.board=p.board AND s.item=p.asset
        LEFT JOIN group_frame f ON f.board=p.board AND f.cluster=g.cluster
        UNION ALL SELECT e.board,0,0.,0.,0.,NULL,e.cluster,e.label,0,f.color,f.x,f.y,f.width,f.height,f.radius
        FROM empty_group e JOIN group_frame f USING(board,cluster)
        WHERE ?1 IS NULL OR e.board=?1 ORDER BY 1,2,7").map_err(err)?;
    let rows=stmt.query_map([board],|r|Ok(BoardItem{board:r.get(0)?,asset:r.get(1)?,
        x:r.get(2)?,y:r.get(3)?,width:r.get(4)?,body:r.get(5)?,cluster:r.get(6)?,label:r.get(7)?,style:r.get(8)?,
        frame:match r.get::<_,Option<i64>>(9)? {
            Some(color)=>Some((color,r.get(10)?,r.get(11)?,r.get(12)?,r.get(13)?,r.get(14)?)),
            None=>None,
        }})).map_err(err)?;
    rows.collect::<std::result::Result<_,_>>().map_err(err)
}

fn apply_layout(db:&mut Connection,board:i64,before:&[BoardItem],after:&[BoardItem])->Result<()> {
    let tx=db.transaction_with_behavior(TransactionBehavior::Immediate).map_err(err)?;
    let current=read_layout(&tx,Some(board))?;
    let close=|a:f64,b:f64|(a-b).abs()<=1e-12*a.abs().max(1.);
    if current.len()!=before.len() || !current.iter().zip(before).all(|(a,b)|
        a.board==b.board && a.asset==b.asset && a.cluster==b.cluster && a.body==b.body && a.style==b.style && a.label==b.label &&
        (match (a.frame,b.frame) {
            (Some((c,x,y,w,h,a)),Some((d,u,v,r,s,b)))=>a==b&&c==d&&close(x,u)&&close(y,v)&&close(w,r)&&close(h,s),
            (None,None)=>true,_=>false,
        }) && close(a.x,b.x)&&close(a.y,b.y)&&close(a.width,b.width)) {
        return Err("Доска изменилась. Откройте её заново.".into());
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
            || (p.asset<0)!=p.body.is_some() || p.label.chars().count()>80 || !(0..=127).contains(&p.style)
            || (p.cluster==0&&!p.label.is_empty()) || (p.asset>0&&p.style!=0)
            || p.body.as_ref().is_some_and(|s|s.trim().is_empty()||s.chars().count()>2000) {
            return Err("Недопустимый размер или положение.".into());
        }
        let old=current.binary_search_by_key(&p.asset,|v|v.asset).ok().map(|i|&current[i]);
        if old==Some(p){continue;}
        if let Some(text)=&p.body {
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
        let sql=if p.asset<0 {"DELETE FROM board_note WHERE board=?1 AND id=?2"}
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
    tx.commit().map_err(err)
}

#[tauri::command]
fn save_layout(store:State<'_,Storage>,board:i64,before:Vec<BoardItem>,after:Vec<BoardItem>)->Result<()> {
    apply_layout(&mut store.connection()?,board,&before,&after)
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
        let mut w=c.prepare("SELECT w.id,w.title,w.brief,r.asset FROM workspace w LEFT JOIN brief_reference r ON r.board=w.id ORDER BY w.id").map_err(err)?;
        let spaces=w.query_map([],|r|Ok(Space{id:r.get(0)?,title:r.get(1)?,brief:r.get(2)?,reference:r.get(3)?})).map_err(err)?
            .collect::<std::result::Result<_,_>>().map_err(err)?;
        let mut a = c.prepare("SELECT id,name,tags,description FROM asset ORDER BY id").map_err(err)?;
        let assets = a.query_map([], |r| Ok(Asset{id:r.get(0)?, name:r.get(1)?,tags:r.get(2)?,description:r.get(3)?})).map_err(err)?
            .collect::<std::result::Result<_,_>>().map_err(err)?;
        let (empty_groups,items):(Vec<_>,Vec<_>)=read_layout(&c,None)?.into_iter().partition(|p|p.asset==0);
        let (notes,placements)=items.into_iter().partition(|p|p.asset<0);
        Ok(Snapshot{spaces,assets,placements,notes,empty_groups})
    }

    fn import(&self, source: &Path) -> Result<()> {
        let input = fs::File::open(source).map_err(err)?;
        if !input.metadata().map_err(err)?.is_file() { return Err("Выбери обычный файл.".into()); }
        let mut bytes = Vec::new();
        input.take(MAX_FILE + 1).read_to_end(&mut bytes).map_err(err)?;
        self.import_bytes(source,&bytes,Destination::Library).map(|_|())
    }

    fn import_bytes(&self,source:&Path,bytes:&[u8],destination:Destination)->Result<i64> {
        if bytes.len() as u64 > MAX_FILE { return Err("Файл не больше 20 МБ.".into()); }
        let (ext,thumb)=thumbnail::generate(bytes)?;
        let name: String = source.file_stem().and_then(|v|v.to_str()).unwrap_or("Изображение").chars().take(100).collect();
        let token = SystemTime::now().duration_since(UNIX_EPOCH).map_err(err)?.as_nanos();
        let file_name = format!("{}-{token}.{ext}", std::process::id());
        let target = self.0.join("assets").join(&file_name);
        let stage = target.with_extension("partial");
        let mut f = fs::OpenOptions::new().create_new(true).write(true).open(&stage).map_err(err)?;
        let written = f.write_all(bytes).and_then(|_|f.sync_all()); drop(f);
        if let Err(e) = written { let _ = fs::remove_file(stage); return Err(err(e)); }
        let result = (|| {
            let mut c = self.connection()?;
            let tx = c.transaction_with_behavior(TransactionBehavior::Immediate).map_err(err)?;
            tx.execute("INSERT INTO asset(name,file) VALUES(?1,?2)", params![name,file_name]).map_err(err)?;

            let id=tx.last_insert_rowid();
            match destination {
                Destination::Library=>{},
                Destination::Reference(board)=>{
                    tx.execute("INSERT INTO brief_reference(board,asset) VALUES(?1,?2)
                        ON CONFLICT(board) DO UPDATE SET asset=excluded.asset",params![board,id]).map_err(err)?;
                }
                Destination::Canvas{board,x,center_y,width}=>{
                    let reader=png::Decoder::new(Cursor::new(&thumb)).read_info().map_err(err)?;
                    let (w,h)=reader.info().size();
                    let y=center_y-width*h as f64/(2.0*w as f64);
                    if !x.is_finite() || !y.is_finite() || !(32.0..=8192.0).contains(&width) {
                        return Err("Недопустимый размер или положение.".into());
                    }
                    tx.execute("INSERT INTO placement(board,asset,x,y,width) VALUES(?1,?2,?3,?4,?5)",
                        params![board,id,x,y,width]).map_err(err)?;
                }
            }
            if target.exists() { return Err("Конфликт имён временного файла.".into()); }
            fs::rename(&stage, &target).map_err(err)?;
            // Publish the file before committing its reference. On interrupted commits,
            // a stray managed file is preferable to a broken database reference.
            tx.commit().map_err(err)?;
            thumbnail::cache(&self.0,&file_name,&thumb);
            Ok(id)
        })();
        if result.is_err(){ let _ = fs::remove_file(stage); }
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
fn snapshot(store: State<'_, Storage>) -> Result<Snapshot> { store.snapshot() }

#[derive(Serialize)]
struct Batch { added:usize, errors:Vec<String> }

// Only accept bytes the user dropped. The supplied name is never opened as a path.
#[tauri::command]
async fn import_drop(app:tauri::AppHandle,request:tauri::ipc::Request<'_>)->Result<i64>{
    let tauri::ipc::InvokeBody::Raw(data)=request.body() else {return Err("Invalid drop".into())};
    if data.len() as u64>MAX_FILE {return Err("Файл не больше 20 МБ.".into());}
    let header=|key:&str|request.headers().get(key).and_then(|v|v.to_str().ok()).ok_or_else(||String::from("Invalid drop"));
    let name=String::from_utf8(STANDARD.decode(header("x-name")?).map_err(err)?).map_err(err)?;
    let board=header("x-board")?.parse::<i64>().map_err(err)?;
    let dest=match header("x-target")? {
        "library"=>Destination::Library,
        "reference"=>Destination::Reference(board),
        "canvas"=>Destination::Canvas{board,x:header("x-left")?.parse().map_err(err)?,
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
        let mut batch=Batch{added:0,errors:Vec::new()};
        for file in files {
            match file.into_path() {
                Ok(path)=>match store.import(&path) {
                    Ok(())=>batch.added+=1,
                    Err(e)=>batch.errors.push(format!("{} — {e}",path.file_name().unwrap_or_default().to_string_lossy()))
                },
                Err(e)=>batch.errors.push(err(e))
            }
        }
        Ok(Some(batch))
    }).await.map_err(err)?
}

#[tauri::command]
async fn original(app:tauri::AppHandle,id:i64)->Result<tauri::ipc::Response>{
    let bytes=tauri::async_runtime::spawn_blocking(move ||app.state::<Storage>().original(id)).await.map_err(err)??;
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
fn delete_space(store:State<'_,Storage>, board:i64, title:String, brief:String, assets:Vec<i64>)->Result<()> {
    let mut db=store.connection()?;
    let tx=db.transaction_with_behavior(TransactionBehavior::Immediate).map_err(err)?;
    let matches=tx.prepare("SELECT 1 FROM workspace WHERE id=?1 AND title=?2 AND brief=?3")
        .map_err(err)?.exists(params![board,title,brief]).map_err(err)?;
    let mut stmt=tx.prepare("SELECT asset FROM placement WHERE board=?1 ORDER BY asset").map_err(err)?;
    let current=stmt.query_map([board],|row|row.get::<_,i64>(0)).map_err(err)?
        .collect::<std::result::Result<Vec<_>,_>>().map_err(err)?;
    drop(stmt);
    if !matches || current!=assets {
        return Err("Пространство изменилось. Откройте карту заново.".into());
    }
    tx.execute("DELETE FROM placement WHERE board=?1",[board]).map_err(err)?;
    tx.execute("DELETE FROM workspace WHERE id=?1",[board]).map_err(err)?;
    tx.commit().map_err(err)
}

#[tauri::command]
fn create_space(store:State<'_,Storage>, title:String)->Result<i64> {
    if title.trim().is_empty(){return Err("Укажи название пространства.".into());}
    let db=store.connection()?;
    db.execute("INSERT INTO workspace(title,brief) VALUES(?1,'')",[title.trim()]).map_err(err)?;
    Ok(db.last_insert_rowid())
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
fn save_workspace(store:State<'_,Storage>, board:i64, title:String, brief:String)->Result<()> {
    if title.trim().is_empty() {return Err("Укажи название пространства.".into());}
    let n=store.connection()?.execute("UPDATE workspace SET title=?1,brief=?2 WHERE id=?3",params![title,brief,board]).map_err(err)?;
    if n!=1 {return Err("Пространство не найдено.".into());}
    Ok(())
}

fn main() {
    tauri::Builder::default()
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
            app.manage(Storage::open(root).map_err(std::io::Error::other)?);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![archive::archive,set_reference,save_workspace,snapshot,import_images,import_drop,original,preview,edit,save_layout,place,place_group,detach_group,detach,create_space,delete_space])
        .run(tauri::generate_context!())
        .expect("Atlas Local could not start");
}
