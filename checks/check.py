import ctypes as win, os, subprocess as sp, sqlite3, time, tempfile, pathlib, zlib, struct
P=pathlib.Path
u=win.windll.user32
base=P(__file__).resolve().parents[1]
exe=base/'target'/'x86_64-pc-windows-msvc'/'release'/'atlas-local.exe'
if not exe.is_file():
 raise SystemExit('Build Atlas first using the release command in README.md')
token=str(time.time_ns())
root=P(os.environ['LOCALAPPDATA'])/'local.afterlife.atlas.stage05'/('test-'+token)
db=root/'workspace'
P('target').mkdir(exist_ok=True)
run=P(tempfile.mkdtemp(dir='target')).resolve()
print(run)

def chunk(t,b):
 return struct.pack('>I',len(b))+t+b+struct.pack('>I',zlib.crc32(t+b))
def png(i):
 return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',128,96,8,2,0,0,0))+chunk(b'IDAT',zlib.compress((b'\0'+bytes([i%256,i//4,180])*128)*96))+chunk(b'IEND',b'')
src=run/'sample.png'
src.write_bytes(png(55))
files=[src]
def find(pid,cls):
 hits=[]
 @win.WINFUNCTYPE(win.c_int,win.c_void_p,win.c_void_p)
 def cb(h,_):
  p=win.c_ulong()
  u.GetWindowThreadProcessId(h,win.byref(p))
  s=win.create_unicode_buffer(256)
  u.GetClassNameW(h,s,256)
  if p.value==pid and u.IsWindowVisible(h) and (s.value==cls if cls else u.GetWindowTextLengthW(h)>0):hits.append(h)
  return 1
 for _ in range(1500):
  u.EnumWindows(cb,0)
  if hits:return hits[0]
  time.sleep(.01)
 raise Exception('window')
def test(mode):
 profile="map" if mode=="mapAgain" else mode
 env=dict(os.environ,WEBVIEW2_USER_DATA_FOLDER=str(run/profile),WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=0')
 t=time.perf_counter()
 p=sp.Popen([str(exe),'--test='+token,*args],env=env)
 h=find(p.pid,None)
 print(mode,'visible ms',round((time.perf_counter()-t)*1000),'dpi',u.GetDpiForWindow(h))
 try:
  js=sp.Popen(['node','checks/check.mjs',mode,str(run),profile],stdout=sp.PIPE,text=True)
  for line in js.stdout:
   print(round((time.perf_counter()-t)*1000),line.strip())
   if 'COMPACT' in line: assert u.SetWindowPos(h,0,0,0,640,505,6)
   if 'PICK' in line:
    dlg=find(p.pid,'#32770')
    time.sleep(.4)
    edit=u.GetDlgItem(dlg,1148)
    print('dialog',dlg,edit)
    assert edit
    global originals
    originals=[f.read_bytes() for f in files]
    u.SendMessageW(edit,12,0,str(src))
    u.PostMessageW(dlg,273,1,0)
  assert js.wait()==0
 finally:
  u.PostMessageW(h,16,0,0)
  p.wait(timeout=10)
  time.sleep(1)


def verify(folder):
 con=sqlite3.connect((folder/'atlas.sqlite3').as_uri()+'?mode=ro',uri=True)
 assert con.execute('pragma user_version').fetchone()==(4,)
 assert con.execute('pragma integrity_check').fetchone()==('ok',)
 assert not con.execute('pragma foreign_key_check').fetchall()
 assert con.execute('select title,brief from workspace order by id').fetchall()==[('Север','Бриф A'),('Юг','Бриф B')]
 [(id,name,file)]=con.execute('select id,name,file from asset').fetchall()
 assert name=='Один оригинал'
 assert (folder/'assets'/file).read_bytes()==src.read_bytes()==png(55)
 assert len(list((folder/'assets').iterdir()))==1
 rows=con.execute('select board,asset,x,y,width from placement order by board').fetchall()
 print(rows)
 assert len(rows)==2 and all(r[1]==id for r in rows)
 assert rows[0][4]>rows[1][4] and rows[0][2:4]!=rows[1][2:4]
 con.close()
 return rows
args=[]
test('base')
before=verify(db)
test('again')
assert verify(db)==before
[backup]=root.glob('backup-*')
[restored]=root.glob('restored-*')
assert verify(backup)==verify(restored)==before
test('detach')
with sqlite3.connect((db/'atlas.sqlite3').as_uri()+'?mode=ro',uri=True) as c:
 assert c.execute('select * from placement').fetchall()==before[1:]
 assert c.execute('select count(*) from asset').fetchone()==(1,)
 assert len(list((db/'assets').iterdir()))==1
test('delete')
with sqlite3.connect((db/'atlas.sqlite3').as_uri()+'?mode=ro',uri=True) as c:
 assert not c.execute('select * from workspace').fetchall()
 assert not c.execute('select * from placement').fetchall()
 assert not c.execute('pragma foreign_key_check').fetchall()
 assert [f.read_bytes() for f in (db/'assets').iterdir()]==originals
test('empty')
# Migrate a copy of a synthetic v3 profile, never a user's database.
import shutil
source=run/'v3'
(source/'assets').mkdir(parents=True)
(source/'assets/42.png').write_bytes(png(55))
with sqlite3.connect(source/'atlas.sqlite3') as c:
 c.executescript("""
 CREATE TABLE workspace(id INTEGER PRIMARY KEY CHECK(id=1), title TEXT NOT NULL, brief TEXT NOT NULL);
 INSERT INTO workspace VALUES(1,'Старая доска','Бриф v3');
 CREATE TABLE asset(id INTEGER PRIMARY KEY, name TEXT NOT NULL, file TEXT NOT NULL UNIQUE,tags TEXT NOT NULL DEFAULT '',description TEXT NOT NULL DEFAULT '');
 INSERT INTO asset VALUES(42,'Общий','42.png','тег','описание');
 CREATE TABLE placement(board TEXT NOT NULL CHECK(board IN ('one','two')),asset INTEGER NOT NULL REFERENCES asset(id), x INTEGER NOT NULL,y INTEGER NOT NULL,PRIMARY KEY(board,asset));
 INSERT INTO placement VALUES('one',42,17,28),('two',42,31,45);
 PRAGMA user_version=3;
 """)
c.close()
original=(source/'atlas.sqlite3').read_bytes()
token=str(time.time_ns())
db=root.parent/('test-'+token)/'workspace'
shutil.copytree(source,db)
test('migration')
assert original==(source/'atlas.sqlite3').read_bytes()
with sqlite3.connect((db/'atlas.sqlite3').as_uri()+'?mode=ro',uri=True) as c:
 assert c.execute('pragma user_version').fetchone()==(4,)
 assert c.execute('select * from placement order by board').fetchall()==[(1,42,17,28,146),(2,42,31,45,146)]
 assert c.execute('select * from workspace order by id').fetchall()==[(1,'Старая доска','Бриф v3'),(2,'Доска B','')]
 assert c.execute('select * from asset').fetchone()==(42,'Общий','42.png','тег','описание')
 assert not c.execute('pragma foreign_key_check').fetchall()
token=str(time.time_ns())
test('map')
test('mapAgain')
token=str(time.time_ns())
test('paste')
print('PASS')
