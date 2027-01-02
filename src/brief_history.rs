use super::*;

#[derive(Serialize)]
pub struct Version {
    id: i64,
    saved: i64,
    text: String,
}

fn versions(db: &Connection, board: i64) -> Result<Vec<Version>> {
    let mut query = db
        .prepare("SELECT id,saved,body FROM brief_history WHERE board=?1 ORDER BY id DESC LIMIT 20")
        .map_err(err)?;
    let rows = query
        .query_map([board], |r| {
            Ok(Version {
                id: r.get(0)?,
                saved: r.get(1)?,
                text: r.get(2)?,
            })
        })
        .map_err(err)?;
    rows.collect::<std::result::Result<_, _>>().map_err(err)
}

// Keep the start of each editing interval and the immediately preceding text.
fn capture(db: &Connection, board: i64, body: &str, automatic: bool, now: i64) -> Result<()> {
    let anchor: Option<i64> = db
        .query_row(
            "SELECT saved FROM brief_history WHERE board=?1 AND rolling=0 ORDER BY id DESC LIMIT 1",
            [board],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?;
    let rolling = automatic && anchor.is_some_and(|last| (0..60).contains(&(now - last)));
    if rolling {
        db.execute("DELETE FROM brief_history WHERE board=?1 AND rolling=1 AND id=(SELECT max(id) FROM brief_history WHERE board=?1)",[board]).map_err(err)?;
    }
    db.execute(
        "INSERT INTO brief_history(board,saved,body,rolling) VALUES(?1,?2,?3,?4)",
        params![board, now, body, rolling],
    )
    .map_err(err)?;
    db.execute("DELETE FROM brief_history WHERE board=?1 AND id IN (SELECT id FROM brief_history WHERE board=?1 ORDER BY id DESC LIMIT -1 OFFSET 20)",[board]).map_err(err)?;
    Ok(())
}

fn timestamp() -> Result<i64> {
    Ok(SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(err)?
        .as_secs() as i64)
}

pub fn save(
    db: &mut Connection,
    board: i64,
    title: &str,
    brief: &str,
    automatic: bool,
) -> Result<()> {
    if title.trim().is_empty() {
        return Err("Укажи название пространства.".into());
    }
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(err)?;
    let old: String = tx
        .query_row("SELECT brief FROM workspace WHERE id=?1", [board], |r| {
            r.get(0)
        })
        .optional()
        .map_err(err)?
        .ok_or("Пространство не найдено.")?;
    if old != brief {
        capture(
            &tx,
            board,
            &old,
            automatic && !brief.trim().is_empty(),
            timestamp()?,
        )?;
    }
    tx.execute(
        "UPDATE workspace SET title=?1,brief=?2 WHERE id=?3",
        params![title, brief, board],
    )
    .map_err(err)?;
    tx.commit().map_err(err)
}

fn restore(db: &mut Connection, board: i64, version: i64, expected: &str) -> Result<String> {
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(err)?;
    let body: String = tx
        .query_row(
            "SELECT body FROM brief_history WHERE board=?1 AND id=?2",
            params![board, version],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?
        .ok_or("Версия недоступна. Откройте историю заново.")?;
    if tx
        .execute(
            "UPDATE workspace SET brief=?1 WHERE id=?2 AND brief=?3",
            params![body, board, expected],
        )
        .map_err(err)?
        != 1
    {
        return Err("Бриф изменился. Откройте пространство заново.".into());
    }
    if body != expected {
        capture(&tx, board, expected, false, timestamp()?)?;
    }
    tx.commit().map_err(err)?;
    Ok(body)
}

#[tauri::command]
pub fn brief_versions(store: State<'_, Storage>, board: i64) -> Result<Vec<Version>> {
    versions(&store.connection()?, board)
}

#[tauri::command]
pub fn restore_brief(
    store: State<'_, Storage>,
    board: i64,
    version: i64,
    expected: String,
) -> Result<String> {
    restore(&mut store.connection()?, board, version, &expected)
}

#[test]
fn recover_brief() {
    let mut db = Connection::open_in_memory().unwrap();
    archive::migrate(&mut db).unwrap();
    db.pragma_update(None, "foreign_keys", "ON").unwrap();
    db.execute_batch(
        "UPDATE workspace SET brief='Original';INSERT INTO workspace VALUES(2,'Other','Private');",
    )
    .unwrap();
    for i in 0..8 {
        save(&mut db, 1, "New", &format!("Draft {i}"), true).unwrap();
    }
    let list = versions(&db, 1).unwrap();
    assert_eq!(list.len(), 2);
    assert_eq!(list[0].text, "Draft 6");
    let id = list[1].id;
    assert!(restore(&mut db, 2, id, "Private").is_err());
    assert!(restore(&mut db, 1, id, "Stale").is_err());
    assert_eq!(restore(&mut db, 1, id, "Draft 7").unwrap(), "Original");
    let undo = versions(&db, 1).unwrap()[0].id;
    assert_eq!(restore(&mut db, 1, undo, "Original").unwrap(), "Draft 7");
    db.execute_batch("CREATE TRIGGER reject_history BEFORE INSERT ON brief_history BEGIN SELECT RAISE(ABORT,'test'); END;").unwrap();
    assert!(restore(&mut db, 1, id, "Draft 7").is_err());
    assert_eq!(
        db.query_row("SELECT brief FROM workspace WHERE id=1", [], |r| r
            .get::<_, String>(0))
            .unwrap(),
        "Draft 7"
    );
    db.execute_batch("DROP TRIGGER reject_history").unwrap();
    for i in 0..25 {
        save(&mut db, 1, "New", &i.to_string(), false).unwrap();
    }
    assert_eq!(
        db.query_row("SELECT count(*) FROM brief_history", [], |r| r
            .get::<_, i64>(0))
            .unwrap(),
        20
    );
    db.execute("DELETE FROM workspace WHERE id=1", []).unwrap();
    assert!(versions(&db, 1).unwrap().is_empty());
}
