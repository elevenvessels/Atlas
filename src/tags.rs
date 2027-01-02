use super::*;
use std::collections::BTreeSet;

// Asset metadata is global. Check ownership in the same transaction as the edits.
pub fn change(db:&mut Connection, board:i64, ids:Vec<i64>, tag:&str, remove:bool)
    ->Result<Vec<(i64,String)>> {
    let tag=tag.trim();
    if tag.is_empty() || tag.contains(',') || tag.chars().any(char::is_control) {
        return Err("Введите один тег без запятых.".into());
    }
    let key=tag.to_lowercase();
    let tx=db.transaction_with_behavior(TransactionBehavior::Immediate).map_err(err)?;
    let mut changed=Vec::new();
    {
        let mut read=tx.prepare("SELECT id,tags FROM asset WHERE id IN (
            SELECT asset FROM (
                SELECT asset,board FROM placement UNION ALL
                SELECT source,board FROM board_copy UNION ALL
                SELECT asset,board FROM brief_reference
            ) GROUP BY asset HAVING min(board)=?1 AND max(board)=?1
        )").map_err(err)?;
        let mut write=tx.prepare("UPDATE asset SET tags=?1 WHERE id=?2").map_err(err)?;
        let mut pending:BTreeSet<_>=ids.into_iter().collect();
        let rows=read.query_map([board],|r|Ok((r.get::<_,i64>(0)?,r.get::<_,String>(1)?))).map_err(err)?;
        for row in rows {
            let (id,old)=row.map_err(err)?;
            if !pending.remove(&id) {continue;}
            let mut parts:Vec<_>=old.split(',').map(str::trim).filter(|s|!s.is_empty()).collect();
            if remove {
                let n=parts.len();
                parts.retain(|s|s.to_lowercase()!=key);
                if n==parts.len(){continue;}
            } else {
                if parts.iter().any(|s|s.to_lowercase()==key){continue;}
                parts.push(tag);
            }
            let next=parts.join(", ");
            if next.encode_utf16().count()>500 && !remove {
                return Err("Слишком длинные теги или описание.".into());
            }
            write.execute(params![next,id]).map_err(err)?;
            changed.push((id,next));
        }
        if !pending.is_empty(){return Err("Связи изменились. Откройте доску заново.".into());}
    }
    tx.commit().map_err(err)?;
    Ok(changed)
}
