'use strict';
const englishText={
 'Поиск по всему Atlas':'Search Atlas','Поиск по всему Atlas · Ctrl+K':'Search Atlas · Ctrl+K',
 'Пространства, брифы, заметки и теги':'Spaces, briefs, notes and tags','Введите запрос':'Type to search',
 'Теги':'Tags','Нет совпадений':'No results','Показать ещё':'Show more',
 'GitHub не ответил за 10 секунд. Повторите попытку.':'GitHub did not respond within 10 seconds. Try again.',
 'Нет подключения к сети.':'You are offline.',
 'Не удалось прочитать версии GitHub.':'Could not read GitHub release versions.',
 'Экспорт пространства':'Export space',
 'PNG и PDF · Вся доска без сетки и элементов управления':'PNG and PDF · Entire board without grid or controls',
 'Бриф и мудборд · Интерактивный просмотр':'Brief and moodboard · Interactive presentation',
 'Один файл до 64 МБ · Статичные изображения до 4096 пикселей по стороне':'One file up to 64 MiB · Still images up to 4096 px per side',
 'Масштаб уменьшен. Максимум 8192 пикселя по стороне и 16 777 216 пикселей всего.':'Scaled down to fit 8,192 pixels per side and 16,777,216 pixels overall.',
 'Растр · 1 страница':'Raster · 1 page',
 'Резервная копия':'Backup','Выбрать предыдущую копию':'Select an earlier backup',
 'Atlas восстановит копию в отдельную папку. Текущие данные сохранятся.':'Atlas will restore to a separate folder. Your current files will stay in place.',
 'Проверяю файлы и восстанавливаю копию…':'Checking files and restoring the backup…',
 'Не удалось восстановить копию.':'Could not restore this backup.',
 'Повторить попытку':'Try again',
 'Экспорт':'Export','Экспорт доски':'Export board','Изображение':'Image','Одна страница':'One page',
 'Вся доска без сетки и элементов управления':'Entire board without grid or controls',
 'Автокопии':'Automatic backups','Выкл.':'Off','Каждый час':'Hourly','Раз в сутки':'Daily',
 'Пока Atlas открыт, сохраняются три последние версии на этом диске.':'While Atlas is open, keep the last three backups on this drive.',
 'Последняя автокопия · ':'Last automatic backup · ','Автокопия · ':'Automatic · ','Вручную · ':'Manual · ',
 'Создаю автокопию…':'Backing up…','Завершаю резервное копирование…':'Finishing backup…',
 'Не удалось создать автокопию.':'Automatic backup failed.','Проверьте оригиналы и свободное место.':'Check your originals and available disk space.',
 'Проверить обновления':'Check for updates','Релизы ↗':'Releases ↗','Проверяю GitHub…':'Checking GitHub…',
 'Доступна версия ':'Update available · ','Обновлений нет':'No updates available',
 'Не удалось проверить обновления. Попробуйте позже.':'Unable to check for updates. Try again later.',
 'Слишком много запросов. Попробуйте позже.':'Too many requests. Try again later.',
 'Сообщить об ошибке ↗':'Report a bug ↗','Предложить идею ↗':'Suggest a feature ↗',
 'Об Atlas':'About Atlas',
 'Оригиналы в библиотеке':'Library originals','Открыть папку данных':'Open data folder',
 'Уже в библиотеке: ':'Already in library: ','Недоступно файлов: ':'Unavailable files: ',
 'Добавьте первые изображения':'Add your first images',
 'Перетащите файл из проводника, вставьте через Ctrl + V или откройте библиотеку':'Drop a file, paste with Ctrl + V or open the library',
 'Импортировать':'Import images','Очистить поиск':'Clear search',
 'Видимость сетки':'Grid visibility','Изображений':'Images','Заметок':'Notes','Пустое пространство':'Empty space',
 'Горячие клавиши':'Keyboard shortcuts','Действия на доске':'Board actions','Переименовать':'Rename',
 'Дублировать':'Duplicate','Заблокировать':'Lock','Разблокировать':'Unlock','Выделение заблокировано':'Selection locked',
 'Приблизить выделение':'Zoom to selection','Без привязки':'Move without snapping','Выделить несколько':'Select multiple',
 'Перемещение по доске':'Pan canvas','Отменить действие':'Undo','Повторить действие':'Redo','Снять выделение':'Clear selection',
 'Открыть изображение':'Open image','Удалить с доски':'Remove from board','Удалить группу с содержимым':'Remove group and contents',
 'Сохранить бриф':'Save brief','Копия создана':'Copy created','Править заметку':'Edit note','Изменить группу':'Edit group',
 'Перетаскивание':'Drag','Клик':'Click','Удерживать пробел':'Hold Space',
 'Цветов':'Colors','Прозрачный пиксель':'Transparent pixel',
 'Палитра':'Palette','Высота':'Height','Привязать':'Link image','Отвязать':'Unlink',
 'Выберите изображение на доске':'Choose an image on the board',
 'Нет непрозрачных цветов':'No visible colors','Палитра добавлена':'Palette added',
 'Палитра без привязки':'Unlinked palette','Параметры палитры':'Palette settings',
 'Восстановленная папка не найдена':'Recovered folder not found','Некорректный эмодзи':'Invalid emoji',
 'Неизвестная база без версии.':'Unrecognized database without version information.',
 'Неизвестная версия данных':'Unsupported data version',
 'Отменить изменения заметки?':'Discard changes to this note?',
 'Отменить изменения группы?':'Discard changes to this group?',
 'Отменить изменения палитры?':'Discard changes to this palette?',
 'Отменить изменения?':'Discard changes?', 'Не сохранять':'Discard','Восстановить копию':'Restore backup',
 'Открыть копию?':'Open recovered workspace?', 'Открыть':'Open','Восстановить':'Restore','Нет резервных копий':'No backups available',
 'Черновик восстановлен':'Draft recovered','Не удалось записать черновик':'Could not save draft',
 'Закрыть с черновиком?':'Close with draft?', 'Закрыть без сохранения?':'Close without saving?', 'Закрыть Atlas':'Close Atlas',
 'Рука':'Hand','Рука · H или удерживайте пробел':'Hand · H or hold Space',
 'Скругление':'Corner radius',
 'Цвет группы':'Group color','По размеру содержимого':'Fit to contents','Цвет темы':'Theme color','Название и цвет группы':'Group name and color',
 'Группа':'Group','Название группы':'Group name','Цвет заливки':'Fill color','Рамка':'Border','Полужирный':'Bold',
 'Выравнивание текста':'Text alignment','Размер текста':'Text size','Растяните рамку на свободном месте или обведите элементы':'Draw a frame on empty space or drag around items','Удалить пустую группу':'Delete empty group',
 'Переименовать группу':'Rename group','Обведите хотя бы два элемента':'Select at least two items',
 'Добавить заметку':'Add note','Заметка':'Note','Текст заметки':'Note text','Удалить заметку':'Delete note',
 'Сгруппировать':'Group','Разгруппировать':'Ungroup','Действие отменено':'Undone','Действие повторено':'Redone',
 'Доска изменена':'Board updated','Доска изменилась. Откройте её заново.':'Board changed. Reopen it.',
 'Снято с доски. Материалы остались в библиотеке.':'Removed from this board. Assets are still in the library.',
 'Пипетка':'Eyedropper','Развернуть изображение':'Expand image','Выберите точку':'Pick a pixel','Загрузка…':'Loading…',
 'Скопировать цвет ':'Copy color ','Скопируйте HEX':'Copy HEX',
 'Просмотр изображения':'Image preview','Предыдущее изображение':'Previous image','Следующее изображение':'Next image',
 'Импорт изображений…':'Importing images…','Изображения добавлены в библиотеку.':'Images added to the library.',
 'Выбрать референс':'Choose reference','Убрать референс':'Remove reference','Закрыть библиотеку':'Close library',
 'В бриф':'Set as reference','Референс обновлён.':'Reference updated.','Перетащите изображение из библиотеки':'Drag an image from the library',
 'Перетащить на холст':'Drag onto canvas','На доске':'On board',
 'Действия с пространством':'Space actions','Удалить пространство':'Delete space','Удалить пространство?':'Delete space?',
 'Бриф и мудборд будут удалены. Материалы останутся в библиотеке и на других досках.':'The brief and moodboard will be deleted. Assets will stay in the library and on other boards.',
 'Удалить':'Delete','Пространство удалено.':'Space deleted.','Пространство изменилось. Откройте карту заново.':'Space changed. Reopen the map.',
 'Настройки':'Settings','Язык':'Language','Тёмные темы':'Dark themes','Светлые темы':'Light themes',
 'Янтарь':'Amber','Глубина':'Midnight','Рубин':'Blood red','Лён':'Linen','Туман':'Mist','Пудра':'Blush',
 'Atlas · Мудборд':'Atlas · Moodboard','Карта':'Map','Пространства':'Spaces','Пространство':'Space','Создать копию':'Back up','Восстановить в новую папку':'Restore to a new folder','Новое пространство':'New space','Название':'Name','Эмодзи':'Emoji','Отмена':'Cancel','Создать':'Create','Карта пространств':'Space map','Отдалить карту':'Zoom out','Приблизить карту':'Zoom in','Показать всё':'Fit all','Библиотека':'Library','Импорт…':'Import…','Название, тег или описание':'Name, tag or description','Поиск по библиотеке':'Search library','Ширина библиотеки':'Library width','Бриф':'Brief','Мудборд':'Moodboard','Отдалить':'Zoom out','Приблизить':'Zoom in','Краткий бриф':'Project brief','Задача, аудитория, настроение и ограничения…':'Goal, audience, mood and constraints…','Сохранить':'Save',
 'Shift + протяжка по фону — рамка · Shift + клик — изменить выбор · Esc снимает выделение':'Shift + drag background to select · Shift + click to toggle · Esc to deselect',
 'Материал':'Asset','Закрыть':'Close','Теги через запятую':'Tags separated by commas','Свет, обложка':'Lighting, cover','Описание':'Description','Сохранить для всех досок':'Save for all boards','Открываю локальное хранилище…':'Opening local storage…',
 'Не удалось показать файл: ':'Could not display file: ','На досках: ':'Boards: ','Пока без размещений':'Not on any boards','Изменения сохранены на всех досках.':'Changes saved on all boards.','Без тегов':'No tags','Найти на мудборде':'Locate on board','На мудборд':'Add to board','Найдено ':'Showing ',' из ':' of ','Нет совпадений. Измени запрос.':'No matches. Try another search.','Выбери одно или несколько изображений через «Импорт…».':'Select Import to add one or more images.','Импорт отменён.':'Import cancelled.','Добавлено: ':'Added: ',' Пропущено: ':' Skipped: ','Ошибка: ':'Error: ',
 'Есть несохранённые изменения':'Unsaved changes','Сохранено':'Saved','Бриф сохранён.':'Brief saved.','Восстановлено отдельно: ':'Restored separately: ','Копия сохранена: ':'Backup saved: ','Пространство · ':'Space · ','Править данные':'Edit details','Снять с доски':'Remove','Снято с доски. Материал остался в библиотеке.':'Removed from board. The asset is still in the library.','Изменить размер':'Resize','Перетащите изображение из библиотеки':'Add an image from the library on the left','Материал добавлен на мудборд.':'Asset added to the moodboard.','Положение и размер сохранены.':'Position and size saved.',
 'Эмодзи сохранён только до закрытия окна.':'Emoji saved for this session only.','Тяните карточки для расстановки · Фон перемещает карту · Колесо меняет масштаб':'Drag cards to arrange · Drag the background to pan · Scroll to zoom','Карточки пересекаются. Выберите свободное место.':'Cards overlap. Choose an empty spot.','Позиция сохранена только до закрытия окна.':'Position saved for this session only.','Ошибка открытия: ':'Could not open storage: ',
 'Укажи название пространства.':'Enter a space name.','Нет готовых резервных копий.':'No completed backups found.','Изображение не найдено.':'Image not found.','Размещение не найдено.':'Placement not found.','Пространство не найдено.':'Space not found.','Недопустимый размер или положение.':'Invalid size or position.','Выбери обычный файл.':'Choose a regular file.','Файл не больше 20 МБ.':'Maximum file size is 20 MB.','Файл слишком большой.':'File too large.','Неизвестный формат изображения.':'Unknown image format.','Поддерживаются PNG, JPEG и WebP.':'Supported formats: PNG, JPEG and WebP.','Слишком большие размеры изображения.':'Image dimensions are too large.','Слишком большие размеры PNG.':'PNG dimensions are too large.','Файл не является читаемым PNG.':'Cannot read this PNG.','PNG повреждён или слишком велик.':'PNG is damaged or too large.','Неизвестный путь изображения.':'Unknown image path.','Название должно содержать от 1 до 100 символов.':'Name must contain 1 to 100 characters.','Слишком длинные теги или описание.':'Tags or description too long.','Ошибка копирования файла.':'File copy failed.','Нарушена целостность базы или неизвестна версия.':'Database integrity check failed or version unknown.','Недопустимый путь оригинала.':'Invalid source path.','Недопустимый путь':'Invalid path','Контрольные суммы копии не совпадают.':'Backup checksums do not match.','Конфликт имён временного файла.':'Temporary file name conflict.'
};
const preferences=document.querySelector('#settings');
const root=document.documentElement;
const themes={amber:'Янтарь',blue:'Глубина',red:'Рубин',linen:'Лён',mist:'Туман',blush:'Пудра'};
function readPref(key){try{return localStorage.getItem('atlas.'+key);}catch{return null;}}
function writePref(key,value){try{localStorage.setItem('atlas.'+key,value);}catch{}}
function tr(text){
 if(root.lang!=='en')return text;
 if(/^Неизвестная версия данных [0-9]+$/.test(text))return text.replace('Неизвестная версия данных',englishText['Неизвестная версия данных']);
 return englishText[text]??text;
}
const bindings=[];
for(const el of document.querySelectorAll('body *,title,footer')){
 for(const node of el.childNodes){
  if(node.nodeType!==3||!Object.hasOwn(englishText,node.data))continue;
  const source=node.data;
  bindings.push(()=>node.data=tr(source));
 }
 for(const attr of ['title','placeholder','aria-label']){
  const source=el.getAttribute(attr);
  if(source)bindings.push(()=>el.setAttribute(attr,tr(source)));
 }
}
function language(value){
 root.lang=value==='en'?'en':'ru';
 document.querySelector('#language').value=root.lang;
 bindings.forEach(update=>update());
}
function theme(value){
 root.dataset.theme=Object.hasOwn(themes,value)?value:'amber';
 for(const item of preferences.querySelectorAll('[data-theme]'))
  item.setAttribute('aria-pressed',String(item.dataset.theme===root.dataset.theme));
}
let themeChange=null;
function chooseTheme(id,event){
 if(root.dataset.theme===id&&!themeChange)return;
 themeChange?.skipTransition();
 const apply=()=>{theme(id);writePref('theme',id);};
 if(!document.startViewTransition||matchMedia('(prefers-reduced-motion: reduce)').matches){
  apply();return;
 }
 const rect=event.currentTarget.getBoundingClientRect();
 const x=event.detail?event.clientX:rect.left+rect.width/2;
 const y=event.detail?event.clientY:rect.top+rect.height/2;
 const radius=Math.ceil(Math.hypot(Math.max(x,innerWidth-x),Math.max(y,innerHeight-y)))+2;
 root.style.setProperty('--reveal-at',x+'px '+y+'px');
 root.style.setProperty('--reveal-size',radius+'px');
 root.classList.add('theme-reveal');
 const effect=document.startViewTransition(apply);
 themeChange=effect;
 effect.finished.finally(()=>{
  if(themeChange!==effect)return;
  themeChange=null;
  root.classList.remove('theme-reveal');
 });
}
preferences.addEventListener('close',()=>themeChange?.skipTransition());
function labelAction(button,text){
 button.title=tr(text);
 button.setAttribute('aria-label',button.title);
}
for(const [id,name] of Object.entries(themes)){
 const item=document.createElement('button');
 item.dataset.theme=id;
 item.onclick=e=>chooseTheme(id,e);
 bindings.push(()=>item.textContent=tr(name));
 document.getElementById(['amber','blue','red'].includes(id)?'dark':'light').append(item);
}
language(readPref('language'));theme(readPref('theme'));
let storageInfo;
function renderStorage(){
 if(!storageInfo)return;
 const {bytes,version,missing}=storageInfo;
 const units=['B','KiB','MiB','GiB','TiB'];
 const i=Math.min(units.length-1,Math.floor(Math.log(Math.max(1,bytes))/Math.log(1024)));
 q('#atlasVersion').textContent='v'+version;
 q('#librarySize').textContent=new Intl.NumberFormat(root.lang,{maximumFractionDigits:1}).format(bytes/1024**i)+' '+units[i];
 q('#aboutStatus').textContent=missing?tr('Недоступно файлов: ')+missing:'';
}
document.querySelector('#settingsButton').onclick=async()=>{
 preferences.showModal();
 q('#atlasVersion').textContent=model.version?'v'+model.version:'';
 q('#aboutStatus').textContent='';q('#librarySize').textContent='…';
 try{storageInfo=await invoke('library_info');renderStorage();}
 catch(error){q('#aboutStatus').textContent=tr('Ошибка: ')+tr(String(error));}
};
for(const [id,page] of [['dataFolder',null],['githubLink','home'],['reportBug','bug'],['sendIdea','idea'],['releasesLink','releases']]){
 document.getElementById(id).onclick=()=>invoke(page?'open_repository':'open_data',{page}).catch(error=>q('#aboutStatus').textContent=tr('Ошибка: ')+tr(String(error)));
}
document.querySelector('#dismiss').onclick=()=>preferences.close();
document.querySelector('#language').onchange=e=>{
 language(e.target.value);writePref('language',root.lang);renderStorage();
 const add=q('.node.add');
 if(add){add.title=tr('Новое пространство');add.querySelector('span').textContent=add.title;}
 if(document.body.classList.contains('home'))show(spaceMap.hint());
 else{
  updateLibrary();
  for(const [selector,text] of [['.caption [data-icon=edit]','Править данные'],['.caption .remove','Снять с доски'],['#canvas .empty','Перетащите файл из проводника, вставьте через Ctrl + V или откройте библиотеку']])
   document.querySelectorAll(selector).forEach(el=>{if(el.matches('button'))labelAction(el,text);else el.textContent=tr(text);});
  document.querySelectorAll('.handle').forEach(el=>el.title=tr('Изменить размер'));
  refreshPaletteLabels();
  q('#dirty').textContent=dirty?tr('Есть несохранённые изменения'):'';
  show(tr('Пространство · ')+boardName(board));
 }
};

const gridOpacity=document.querySelector('#gridOpacity');
function gridValueFor(value){
 const n=Number(value);
 return value==null||value===''||!Number.isFinite(n)?12:Math.max(0,Math.min(100,Math.round(n)));
}
function paintGrid(value){
 const n=gridValueFor(value);
 gridOpacity.value=n;
 document.querySelector('#gridValue').textContent=n+'%';
 root.style.setProperty('--grid-opacity',n+'%');
}
paintGrid(readPref('gridOpacity'));
gridOpacity.oninput=()=>paintGrid(gridOpacity.value);
gridOpacity.onchange=()=>writePref('gridOpacity',gridOpacity.value);
