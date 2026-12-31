(()=>{
'use strict';
const pathParts=()=>location.hash.slice(1).split('/');
const accountName=()=>{
 const [page,nick]=pathParts();
 return page==='player'&&/^[a-zA-Z0-9_]{2,24}$/.test(nick)?nick:['days','level'].includes(page)?'HoRySs':'';
};
const player=accountName(), owner=player.toLowerCase()==='horyss',prefix='#player/'+player;
const cloud=!owner||trackerConfig.cloudOwner;
async function rpc(method,args={}){
 if(!trackerConfig.api)throw Error('Общая база пока не подключена');
 const reads=method==='read'||method==='list';
 for(let attempt=0;;attempt++){
   let r;
   try{
     r=await fetch(trackerConfig.api+'/rest/v1/rpc/gd_'+method,{method:'POST',headers:{apikey:trackerConfig.publishable,'Content-Type':'application/json'},body:JSON.stringify(args),credentials:'omit',redirect:'error',signal:AbortSignal.timeout(12000)});
     if(r.ok)return await r.json();
   }catch(error){
     if(error instanceof SyntaxError)throw Error('Некорректный ответ сервера');
   }
   if(!reads||attempt>=2||!navigator.onLine||(r&&!r.ok&&![408,502,503,504].includes(r.status)))
     throw Error('Не удалось обновить данные. Проверьте подключение и нажмите ↻.');
   await new Promise(resolve=>setTimeout(resolve,attempt?3000:800));
 }
}
window.addEventListener('hashchange',()=>{if(player!==accountName())location.reload()});
const el=id=>document.getElementById(id);
el('author').hidden=false;
if(!player){
 el('welcome').hidden=false;el('refresh').hidden=true;
 if(trackerConfig.api&&trackerConfig.listPlayers){
   let busy=false;
   async function loadDirectory(){
     if(busy||document.hidden)return;
     busy=true;
     try{
       const names=await rpc('list');
       const links=el('playerLinks');
       const players=names.filter(name=>typeof name==='string'&&/^[a-zA-Z0-9_]{2,24}$/.test(name));
       if(links.dataset.names!==players.join(',')){
         links.replaceChildren(...players.map(name=>{
           const a=document.createElement('a');
           a.textContent=name;a.href='#player/'+name;return a;
         }));
         links.dataset.names=players.join(',');
       }
       el('directory').hidden=!players.length;
    }catch{/* Keep the last successfully loaded directory. */}
     finally{busy=false}
   }
   loadDirectory();
   document.addEventListener('visibilitychange',loadDirectory);
   window.addEventListener('online',loadDirectory);
   setInterval(loadDirectory,60000);
 }
 return;
}
function fitProfileIcon(img){
  // Measure the opaque artwork, leaving the full PNG intact for the glow.
  const w=img.naturalWidth,h=img.naturalHeight;
  if(!w||!h||w>256||h>256)return;
  const canvas=document.createElement('canvas');
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  ctx.drawImage(img,0,0);
  const rgba=ctx.getImageData(0,0,w,h).data;
  let left=w,right=-1,top=h,bottom=-1;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    if(rgba[(y*w+x)*4+3]<35)continue;
    left=Math.min(left,x);right=Math.max(right,x);
    top=Math.min(top,y);bottom=Math.max(bottom,y);
  }
  if(right<left)return;
  const factor=Math.min(2.4,.94*w/(right-left+1),1.16*w/(bottom-top+1));
  img.style.width=`calc(min(var(--size),57%,15vh) * ${factor})`;
}
function showIcons(kit){
  const root=el('floaters');
  let visible=false;
  for(const img of root.querySelectorAll('img')){
    const form=img.dataset.form;
    const png=kit?.[form];
    let src=owner?'icons/'+form+'.png':'';
    if(typeof png==='string'&&png.length<135000&&/^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(png)){
      const header=atob(png.slice(0,32));
      const size=new DataView(Uint8Array.from(header,c=>c.charCodeAt(0)).buffer);
      if(header.slice(12,16)==='IHDR'&&size.getUint32(16)<=256&&size.getUint32(20)<=256)
        src='data:image/png;base64,'+png;
    }
    img.hidden=!src;
    if(!src){img.removeAttribute('src');img.style.removeProperty('width');continue}
    visible=true;
    if(img.getAttribute('src')===src)continue;
    img.style.removeProperty('width');
    img.onload=src.startsWith('data:')?()=>fitProfileIcon(img):null;
    img.onerror=()=>{img.hidden=true};
    img.src=src;
  }
  root.hidden=!visible;
}
el('backHome').href=prefix;el('backHome').textContent='Профиль';
document.querySelector('.intro h1').textContent=player;
const UNITS=1e6,TOP_SUB_RUNS=5;
const LS={range:'dtws.dayRange.v1',sort:'dtws.sortBy.v1',auto:'dtws.autoRefresh.v1'};
let refreshing=false;
const state={analysis:new Map(),dayRange:'all',sortBy:'progress',autoRefresh:true};
  function readStorage(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw == null) return fallback;
      return JSON.parse(raw);
    } catch (_) {
      return fallback;
    }
  }

  function writeStorage(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {
      /* приватный режим или переполнение — не критично */
    }
  }

    const sort = String(readStorage(LS.sort, 'progress'));
    if (['progress', 'end', 'start'].includes(sort)) state.sortBy = sort;

  const nf = new Intl.NumberFormat('ru-RU');

  function toNum(v) {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  const MONTHS = [
    'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
  ];
  const MONTHS_SHORT = [
    'янв', 'фев', 'мар', 'апр', 'мая', 'июн',
    'июл', 'авг', 'сен', 'окт', 'ноя', 'дек',
  ];
  const WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
  const WEEKDAYS_SHORT = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

  function dayKeyOfDate(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function dayKeyOf(ts) {
    return dayKeyOfDate(new Date(ts * 1000));
  }

  function parseDayKey(key) {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function addDaysKey(key, delta) {
    const d = parseDayKey(key);
    d.setDate(d.getDate() + delta);
    return dayKeyOfDate(d);
  }

  function formatDayTitle(key) {
    const d = parseDayKey(key);
    return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  }

  function formatDayShort(key) {
    const d = parseDayKey(key);
    return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
  }

  function weekdayOf(key) {
    return WEEKDAYS[parseDayKey(key).getDay()];
  }

  function formatClock(ts) {
    const d = new Date(ts * 1000);
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  }

  function formatDateTime(ts) {
    if (!ts) return '—';
    const d = new Date(ts * 1000);
    return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}, ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function formatSpan(ns) {
    const total = Math.max(0, Math.round(toNum(ns) / 1e9));
    if (total === 0) return '0 с';
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return m > 0 ? `${h} ч ${m} мин` : `${h} ч`;
    if (m > 0) return `${m} мин ${s} с`;
    return `${s} с`;
  }

  function isBetterBest(candidate, current) {
    if (!candidate) return false;
    if (!current) return true;
    if (candidate.progressUnits !== current.progressUnits) {
      return candidate.progressUnits > current.progressUnits;
    }
    return candidate.endUnits > current.endUnits;
  }

  function bestFromRow(row) {
    return {
      startUnits: row.startUnits,
      endUnits: row.bestEnd,
      progressUnits: Math.max(0, row.bestEnd - row.startUnits),
    };
  }

  function finalizeBucket(bucket) {
    if (!bucket.rows) {
      bucket.rows = bucket.starts ? Array.from(bucket.starts.values()) : [];
    }
    bucket.starts = null;
    if (bucket.newBests) {
      bucket.newBestList = Array.from(bucket.newBests).sort((a, b) => b - a);
      bucket.newBests = null;
    }
    if (!bucket.newBestList) bucket.newBestList = [];
    bucket.fromZeroBestUnits = -1;
    bucket.bestRow = null;
    bucket.bestResult = null;
    for (const row of bucket.rows) {
      if (row.startUnits === 0 && row.bestEnd > bucket.fromZeroBestUnits) {
        bucket.fromZeroBestUnits = row.bestEnd;
      }
      const best = bestFromRow(row);
      if (isBetterBest(best, bucket.bestResult)) {
        bucket.bestResult = best;
        bucket.bestRow = row;
      }

      // Следующие лучшие раны с этой же стартовой позиции (без лучшего).
      const stats = Array.isArray(row.endStats) ? row.endStats : [];
      if (stats.length) {
        stats.sort((a, b) => b.endUnits - a.endUnits);
        if (!row.bestEndCount) row.bestEndCount = stats[0].endUnits === row.bestEnd ? stats[0].count : 1;
      }
      row.subRuns = stats
        .filter((s) => s.endUnits < row.bestEnd)
        .slice(0, TOP_SUB_RUNS);
    }
  }

  // Рекорд с 0% на каждый день: максимум из попыток с 0%, достигнутых в этот день
  // или раньше. Рекорды, поставленные позже, на более ранних днях не показываются.
  // Для старого формата Death Tracker (без временных меток попыток) единственный
  // источник — новые рекорды из сессий (newBests), они там являются именно рекордами.
  function computeRecordFromZero(days, isLegacy) {
    let running = -1;
    const keys = Array.from(days.keys()).sort();
    for (const dk of keys) {
      const b = days.get(dk);
      let dayBest = b.fromZeroBestUnits;
      if (isLegacy && b.newBestList && b.newBestList.length && b.newBestList[0] > dayBest) {
        dayBest = b.newBestList[0];
      }
      b.dayFromZeroUnits = dayBest;
      if (dayBest > running) running = dayBest;
      b.recordFromZeroUnits = running;
    }
  }


  // Death Tracker's official IDs are separate from online and editor IDs.
  const classicVideos=[null,'KwoveYM29vs','TBocac5yrv8','jKlSuCTxa3I','oTHl1gmtglc',
    '_TOcf7orAOk','nTlOljFl3Bw','-LDnnx9zT4k','AoLMZGV1SgM','WRd4-TWnEtk',
    'HrGBUnn9Y0g','cOU2MOXxPSE','_G7YMNJMkDM','SG5rNf1TUsA','VInQkeec188',
    'fGjDZgluC60','tfK_nYOB6D8','f6I4s9krGMc','4TkrQ5SCnvU','hD5xRG7FPog',
    'I3LFTGTIWoI','ttxZNV9pSzs','yznyQwCLnaM'];
  function officialVideo(key){
    const match=/^level:(\d+)-local$/.exec(key);
    return match?videoURL(classicVideos[Number(match[1])]):null;
  }
  function applySnapshot(data,status){
    const includeDeathTime=data.homeVideos?.$includeDeathTime===true;
    const map=new Map(data.levels.map(l=>[l.key,unpack(l,includeDeathTime)]));
    const videos=data.homeVideos;
    for(const level of map.values()){
      const byId='$video:'+(level.gdId??level.key.slice(6));
      const field=videoURL(videos?.[byId])?byId:level.gdId?norm(level.name):null;
      const id=field&&videos?.[field];
      if(videoURL(id)){
        level.showcase=videoURL(id);
        level.automatic=videos?.$autoVideos?.[field]===id;
      }else level.automatic=!!level.showcase&&videos?.$autoVideos?.[level.key]===level.showcase;
      if(!level.showcase&&videos?.$autoShowcases!==false){
        level.showcase=officialVideo(level.key);
        level.automatic=!!level.showcase;
      }
    }
    showIcons(data.homeVideos?.$icons);
    const theme=data.homeVideos?.$theme;
    for(const [key,property] of [['bg','--profile-bg'],['panel','--profile-panel'],['accent','--profile-accent']]){
      const color=theme?.[key];
      document.body.style.removeProperty(property);
      if(typeof color!=='string'||!/^#[0-9a-f]{6}$/i.test(color))continue;
      const rgb=color.slice(1).match(/../g).map(x=>parseInt(x,16));
      const brightness=.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
      const mix=key==='accent'?Math.max(0,(165-brightness)/(256-brightness)):Math.max(0,1-65/Math.max(1,brightness));
      document.body.style.setProperty(property,mix?`color-mix(in srgb,${color},${key==='accent'?'white':'black'} ${mix*100}%)`:color);
    }
    document.body.classList.toggle('customTheme',!!theme);
    state.analysis=map; state.snapshot=data; state.receivedAt=status.receivedAt;
  }
  const gamePercent=u=>Math.min(100,Math.floor(u/UNITS));
  // The mod grouped older runs by nearest percent. Reassign only counts
  // backed by exact endpoints, keeping the rest of each bucket intact.
  const storedPercent=u=>u>=100*UNITS?100:Math.min(99,Math.round(u/UNITS));
  function floorRunIndex(index,days){
    if(!index)return index;
    const counts=new Map(index.map(([a,b,n])=>[a*101+b,n]));
    const moved=new Map();
    for(const day of days)for(const [start,,ends] of day.rows){
      for(const [end,n] of ends){
        const a=storedPercent(start),b=storedPercent(end);
        const x=gamePercent(start),y=gamePercent(end);
        if(a===x&&b===y)continue;
        if(b>a){
          const key=a*101+b,remaining=counts.get(key)||0;
          if(remaining<n)continue;
          counts.set(key,remaining-n);
        }
        if(y>x)moved.set(x*101+y,(moved.get(x*101+y)||0)+n);
      }
    }
    for(const [key,n] of moved)counts.set(key,(counts.get(key)||0)+n);
    return [...counts].filter(([,n])=>n>0).map(([k,n])=>[Math.floor(k/101),k%101,n]);
  }
  function floorRecords(totals,days){
    const result=[];
    for(const entry of totals.records){
      const d=days.get(entry.day);
      const ends=d?.rows.find(r=>r.startUnits===0)?.endStats.map(e=>e.endUnits)||[];
      const matches=[...ends,...(d?.newBestList||[])].filter(u=>storedPercent(u)===entry.percent);
      const best=totals.bestFromZeroUnits;
      let percent=entry.percent;
      if(best>=0&&storedPercent(best)===percent)percent=gamePercent(best);
      else if(matches.length)percent=gamePercent(Math.max(...matches));
      if(!result.length||percent>result.at(-1).percent)result.push({...entry,percent});
    }
    return result;
  }
  function unpack(raw,includeDeathTime) {
    const {key,name}=raw;
    const playtime=entry=>(entry.playtimeNs||0)+(includeDeathTime?entry.deadNs||0:0);
    const totals={...raw.totals,includeDeathTime,playtimeNs:playtime(raw.totals)};
    totals.runIndex=floorRunIndex(totals.runIndex,raw.days);
    if(totals.versions)totals.versions=totals.versions.map(v=>({...v,playtimeNs:playtime(v)}));
    const days=new Map();
    const prior=new Map();
    for(const d of [...raw.days].sort((a,b)=>a.dayKey.localeCompare(b.dayKey))){
      const best=new Map();
      const runIndex=floorRunIndex(d.runIndex,[d]);
      for(const [a,b] of runIndex||[])best.set(a,Math.max(b,best.get(a)||0));
      const improved=new Map();
      for(const [a,b] of best){
        if(prior.has(a)&&b>prior.get(a))improved.set(a+'%:'+b+'%',prior.get(a));
        prior.set(a,Math.max(b,prior.get(a)||0));
      }
      const rows=d.rows.map(([startUnits,attempts,ends])=>{
        const endStats=ends.map(([endUnits,count])=>({endUnits,count,sourceKey:key,sourceName:name,ts:0,startedAt:null}));
        return {startUnits,attempts,endStats,bestEnd:endStats[0].endUnits,bestEndCount:endStats[0].count,
          sourceKey:key,sourceName:name,bestTs:0,bestStartedAt:null};
      });
      const day={...d,runIndex,improved,playtimeNs:playtime(d),rows,firstTs:0,lastTs:0};
      finalizeBucket(day);
      days.set(day.dayKey,day);
    }
    computeRecordFromZero(days,totals.legacy);
    if(totals.records)totals.records=floorRecords(totals,days);
    return {key,name,totals,days,favorite:raw.favorite===true,difficulty:classicDifficulty(key,raw.difficulty),gdId:raw.gdId,showcase:raw.showcase,bannerUrl:raw.bannerUrl};
  }
  async function refresh(force) {
    if (refreshing) return;
    refreshing = true;
    const wasLoaded = state.loadedOnce;
    const prevError = state.error;
    let changed = false;
    if (force) setBusy(true);
    try {
      let data;
      if(cloud){
        data=await rpc('read',{nick_input:player});
        if(!data)throw Error('Профиль не найден');
        if(JSON.stringify(data).includes('<')||JSON.stringify(data).includes(String.fromCharCode(92,34)))throw Error('Некорректный формат');
        if(!data.levels.every(l=>Array.isArray(l.days)&&l.days.every(d=>/^\d{4}-\d{2}-\d{2}$/.test(d.dayKey)&&Number.isSafeInteger(d.sessions))))throw Error('Некорректные дни');
      }else{
      const stamp=force?Date.now():Math.floor(Date.now()/60000);
      const url='https://raw.githubusercontent.com/HoRySs4254/gd-tracker/refs/heads/stats/public.json?v='+stamp;
      const response=await fetch(url,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(20000)});
      if(!response.ok)throw Error('GitHub '+response.status);
      data=await response.json();
      if(force||data.levels?.some(l=>!l.totals.runIndex)){
        try{
          const latest=await fetch('https://api.github.com/repos/HoRySs4254/gd-tracker/contents/public.json?ref=stats',{
            headers:{Accept:'application/vnd.github.raw+json'},credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(6000)
          });
          if(latest.ok){
            const newer=await latest.json();
            if(newer.format===2&&Array.isArray(newer.levels)&&newer.sentAt>=data.sentAt)data=newer;
          }
        }catch{/* The regular feed is still usable if GitHub API requests are limited. */}
      }
      }
      if(data.format!==2||!Array.isArray(data.levels))throw Error('Формат данных');
      if(!state.snapshot||data.sentAt>state.snapshot.sentAt||(force&&data.sentAt===state.snapshot.sentAt)){
        const content=({sentAt,...rest})=>JSON.stringify(rest);
        if(state.snapshot&&content(data)===content(state.snapshot)){
          state.snapshot=data;state.receivedAt=data.sentAt;
        }else{
          applySnapshot(data,{hasData:true,levels:data.levels.length,receivedAt:data.sentAt});
          changed=true;
        }
      }
      state.error=null;
    } catch (err) {
      state.error = err && err.message ? err.message : String(err);
    } finally {
      refreshing = false;
      state.loadedOnce = true;
      if (force) setBusy(false);
      // Полный рендер при первом запуске, новых данных или смене состояния ошибки;
      // иначе достаточно обновить строку статуса, чтобы не дёргать DOM каждые 10 секунд.
      if (changed || !wasLoaded || prevError !== state.error) render();
      else renderStatus();
    }
  }

  const $=id=>document.getElementById(id);
  const number=n=>nf.format(n);
  const plural=new Intl.PluralRules('ru');
  const attemptsLabel=n=>number(n)+' '+({one:'попытка',few:'попытки',many:'попыток'}[plural.select(n)]||'попыток');
  const pct=u=>u==null||u<0?'—':gamePercent(u)+'%';
  const copies=n=>n>1?' <em>×'+number(n)+'</em>':'';
  const run=(a,b,n)=>pct(a)+' – '+pct(b)+copies(n);
  let showShort=false;
  let current=readStorage('gd.level',null), limit=12, ascending=false, active;
  const opened=new Set();
  function setBusy(b){$('refresh').disabled=b}
  function renderStatus(){
    $('status').textContent=state.receivedAt?formatDateTime(state.receivedAt):'Нет данных';
    $('error').hidden=!state.error;
    $('error').textContent=cloud?state.error:'Не удалось обновить статистику. Попробуйте ещё раз.';
  }
  function rail(start,end,d,interval){
    const previous=d?.improved.get(pct(start)+':'+pct(end));
    const mark=previous==null?'':' improved" title="Рекорд с '+pct(start)+' · раньше '+previous+'%';
    const highlight=interval?'<span class="searched" style="left:'+interval[0]+'%;width:'+(interval[1]-interval[0])+'%"></span>':'';
    return '<span class="rail'+mark+'" aria-hidden="true"><i style="margin-left:'+start/UNITS+'%;width:'+Math.max(0,(end-start)/UNITS)+'%"></i>'+highlight+'</span>';
  }
  function runLines(rows,d){
    return rows.map(([a,b,n])=>'<span class="run"><span>'+run(a,b,n)+'</span>'+rail(a,b,d)+'</span>').join('');
  }
  const trophy='<svg class="cup" aria-hidden="true" viewBox="0 0 24 24"><path d="M6 4h12v5a6 6 0 0 1-12 0V4ZM6 6H2v1c0 3 2 5 5 5m11-6h4v1c0 3-2 5-5 5m-5 3v5m-5 0h10"/></svg>';
  function drawDay(d){
    const pb=active.totals.records?.at(-1);
    const marked=pb?.day===d.dayKey;
    const badge=marked?'<span class="pbTag">'+trophy+'Рекорд · '+Number(pb.percent)+'%</span>':'';
    const date=parseDayKey(d.dayKey),r=d.bestRow;
    const label=date.getDate()+' '+MONTHS_SHORT[date.getMonth()]+(date.getFullYear()===new Date().getFullYear()?'':" ’"+String(date.getFullYear()).slice(-2));
    const repeat=r?r.endStats.filter(e=>pct(e.endUnits)===pct(r.bestEnd)).reduce((n,e)=>n+e.count,0):0;
    const range=runLines(d.top??(r?[[r.startUnits,r.bestEnd,repeat]]:[]),d)||'—';
    return `<details class="${marked?'pbDay':''}" data-day="${d.dayKey}" ${opened.has(d.dayKey)?'open':''}>
      <summary class="row">
        <span class="date"><small>${WEEKDAYS_SHORT[date.getDay()]}</small>${label}${badge}</span>
        <span><small>Попытки</small>${number(d.attempts)}</span>
        <span><small>Плейтайм</small>${formatSpan(d.playtimeNs)}</span>
        <span class="zero"><small>С нуля</small>${pct(d.dayFromZeroUnits)}</span>
        <span class="topRuns" aria-label="Лучшие раны за день">${range}</span>
      </summary><div class="fold"><div class="detail"></div></div></details>`;
  }
  function details(el){
    const d=active.days.get(el.dataset.day);
    const box=el.querySelector('.detail');
    box.innerHTML='<p>С нуля '+pct(d.dayFromZeroUnits)+' · Рекорд к этому дню '+pct(d.recordFromZeroUnits)+' · Сессий '+d.sessions+' · Пауза '+formatSpan(d.pausedNs)+' · После смерти '+formatSpan(d.deadNs)+'</p>';
    const search=document.createElement('button');
    search.textContent='Поиск за день';
    search.className='daySearch';
    search.onclick=()=>openSearch(d.dayKey);
    if(!d.rows.length){box.append(search);return}
    box.innerHTML+='<div class="line"><b>Раны по позициям</b><div class="space"></div><select aria-label="Порядок ранов"><option value="progress">По прогрессу</option><option value="start">По старту</option><option value="end">По финишу</option></select></div><div class="items"></div>';
    box.querySelector('.line').prepend(search);
    const sel=box.querySelector('select');
    sel.value=state.sortBy;
    let all=false;
    function rows(){
      const gain=r=>r.bestEnd-r.startUnits;
      const list=d.rows.slice().sort((a,b)=>sel.value==='start'?a.startUnits-b.startUnits:sel.value==='end'?b.bestEnd-a.bestEnd:gain(b)-gain(a));
      const area=box.querySelector('.items');
      const shown=all?list:list.slice(0,6);
      area.innerHTML=shown.map((r,i)=>{
        const stats=[];
        for(const e of r.endStats){
          const end=pct(e.endUnits);
          const last=stats.at(-1);
          if(last && last.end===end)last.count+=e.count;
          else stats.push({end,count:e.count});
        }
        const best=stats.shift();
        const content='<b>'+pct(r.startUnits)+' – '+best.end+copies(best.count)+'</b>'+rail(r.startUnits,r.bestEnd,d);
        if(!stats.length)return '<div class="slot"><div class="result">'+content+'</div></div>';
        return '<div class="slot"><button type="button" class="result" aria-expanded="false">'+content+'</button><div class="runFold" inert><div><div class="ends"><span>Ещё с '+pct(r.startUnits)+'</span>'+stats.map(e=>'<span>'+e.end+copies(e.count)+'</span>').join('')+'</div></div></div></div>';
      }).join('');
      area.querySelectorAll('button.result').forEach(btn=>btn.onclick=()=>{
        const show=btn.getAttribute('aria-expanded')!=='true';
        btn.setAttribute('aria-expanded',String(show));
        btn.nextElementSibling.inert=!show;
      });
      if(list.length>6){
        const more=document.createElement('button');
        more.className='allRuns';
        more.textContent=all?'Свернуть':'Все позиции ('+list.length+')';
        more.onclick=()=>{all=!all;rows()};
        area.append(more);
      }
    }
    sel.onchange=()=>{state.sortBy=sel.value;writeStorage(LS.sort,sel.value);rows()};
    rows();
  }

  const minutes=()=>state.snapshot?.dayMinutes??30;
  const countsDay=d=>d.playtimeNs>minutes()*60e9;
  function streaks(days,today){
    const dates=days.filter(countsDay).map(d=>d.dayKey).sort();
    let last=null,length=0,best=0;
    for(const date of dates){
      length=last&&addDaysKey(last,1)===date?length+1:1;
      best=Math.max(best,length);
      last=date;
    }
    const current=(last===today||last===addDaysKey(today,-1))?length:0;
    return {days:dates.length,current,best};
  }
  function playerDate(){
    const parts=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
    const get=type=>parts.find(p=>p.type===type).value;
    return get('year')+'-'+get('month')+'-'+get('day');
  }
  const quantity=(n,one,few,many)=>number(n)+' '+({one,few,many}[plural.select(n)]||many);
  const dayCount=n=>quantity(n,'день','дня','дней');
  function duration(ns){
    const sec=Math.round(ns/1e9);
    return Math.floor(sec/3600)+':'+pad2(Math.floor(sec/60)%60)+':'+pad2(sec%60);
  }
  function timeBreakdown(level){
    const t=level.totals;
    const row=(name,time,dead,paused)=>'<tr><th scope="row">'+name+'</th><td>'+duration(time)+'</td><td>'+duration(dead)+'</td><td>'+duration(paused)+'</td></tr>';
    $('timeLevel').textContent=level.name;
    $('timeNote').textContent=t.includeDeathTime?'Время после смерти входит в плейтайм. Паузы считаются отдельно.':'Время после смерти и паузы не входят в плейтайм.';
    $('timeRows').innerHTML=t.versions.map(v=>row((v.original?'Оригинал':'StartPos')+'<small>'+esc(v.id)+'</small>',v.playtimeNs,v.deadNs,v.pausedNs)).join('');
    $('timeTotal').innerHTML=row('Всего',t.playtimeNs,t.deadNs,t.pausedNs);
    if(!$('timeDialog').open)$('timeDialog').showModal();
  }
  function recordHistory(level){
    const groups=new Map();
    for(const entry of level.totals.records){
      if(!groups.has(entry.day))groups.set(entry.day,[]);
      groups.get(entry.day).push(entry.percent);
    }
    $('recordLevel').textContent=level.name;
    $('recordRows').innerHTML=Array.from(groups).reverse().map(([day,values])=>
      '<div><small>'+(day?esc(formatDayShort(day)):'Без даты')+'</small><div>'+
      values.map(v=>'<span>'+Number(v)+'%</span>').join('<i aria-hidden="true">→</i>')+'</div></div>'
    ).join('')||'<small>Пока нет рекордов с нуля.</small>';
    if(!$('recordDialog').open)$('recordDialog').showModal();
  }
  function openSearch(key=''){
    $('searchLevel').textContent=active.name;
    const scope=$('scopeDay');
    scope.replaceChildren(new Option('Весь уровень',''),...[...active.days.keys()].sort().reverse().map(k=>new Option(formatDayTitle(k),k)));
    scope.value=key;
    $('fromPct').value='0';
    $('toPct').value='20';
    $('foundRuns').hidden=true;
    queryRuns();
    $('runSearch').showModal();
    $('fromPct').select();
  }
  function queryRuns(){
    const key=$('scopeDay').value, bucket=key?active.days.get(key):active.totals;
    const rows=bucket?.runIndex;
    const parse=id=>{
      const s=$(id).value.trim();
      return /^\d{1,3}\s*(?:%\+?|\+%?)?$/.test(s)?parseInt(s,10):NaN;
    };
    const a=parse('fromPct'),min=parse('toPct');
    const btn=$('matches'),list=$('foundRuns');
    const error=!rows?'Данные обновляются…':!(a>=0&&a<100&&min>=0&&min<=100)?'Введите проценты от 0 до 100':min<=a?'Финиш должен быть больше старта':'';
    const hits=error?[]:rows.filter(([x,b])=>x<=a&&b>=min).sort((x,y)=>x[0]-y[0]||y[1]-x[1]);
    const n=hits.reduce((s,r)=>s+r[2],0);
    btn.disabled=!n;
    btn.textContent=error||quantity(n,'ран','рана','ранов');
    btn.setAttribute('aria-expanded',String(!!n&&!list.hidden));
    list.innerHTML=hits.map(([start,b,count])=>{
      let missing=count;
      const dates=[];
      if(!key)for(const d of [...active.days.values()].reverse()){
        const num=d.runIndex?.find(([x,y])=>x===start&&y===b)?.[2];
        if(num){dates.push(formatDayShort(d.dayKey)+copies(num));missing-=num}
      }
      if(!key&&missing>0)dates.push('Без даты'+copies(missing));
      return '<div><div class="line">'+run(start*UNITS,b*UNITS,count)+rail(start*UNITS,b*UNITS,key?bucket:null,[a,min])+'</div><small>'+dates.join(' · ')+'</small></div>';
    }).join('');
  }
  $('findRuns').onclick=()=>openSearch();
  $('scopeDay').onchange=queryRuns;
  $('fromPct').oninput=$('toPct').oninput=queryRuns;
  $('matches').onclick=()=>{$('foundRuns').hidden=!$('foundRuns').hidden;queryRuns()};
  $('runSearch').onclick=$('recordDialog').onclick=$('timeDialog').onclick=e=>{
    if(e.target!==e.currentTarget)return;
    const b=e.currentTarget.getBoundingClientRect();
    if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)e.currentTarget.close();
  };
  window.addEventListener('hashchange',()=>{$('periodPicker')?.close();$('runSearch').close();$('timeDialog').close();$('recordDialog').close()});
  const heatSelection=new Map();
  function drawDeaths(level){
    const values=level.totals.deathMap;
    if(!Array.isArray(values)||values.length!==100)return;
    const total=values.reduce((sum,n)=>sum+n,0),peak=Math.max(...values);
    const section=document.createElement('section');
    section.className='heat';
    const deaths=n=>quantity(n,'смерть','смерти','смертей');
    section.innerHTML='<div class="heatHead"><h2>Смерти с нуля</h2><small>'+deaths(total)+'</small></div>';
    $('overall').append(section);
    if(!total){section.innerHTML+='<small>Пока нет смертей с нуля.</small>';return}
    const highest=values.indexOf(peak);
    const top=values.map((n,i)=>({n,i})).filter(x=>x.n).sort((a,b)=>b.n-a.n).slice(0,3);
    const points=top.map(({i,n})=>'<button data-p="'+i+'">'+i+'% <span>'+number(n)+'</span></button>').join('');
    section.innerHTML+='<div class="heatInfo"><div>Чаще всего '+points+'</div><output></output></div>'+
      '<div class="plot"><div class="ticks" aria-hidden="true"></div><div class="bars" role="slider" aria-label="Процент уровня" tabindex="0"></div><div class="axis" aria-hidden="true"></div></div>'+
      '<div class="heatFoot"><small>Проценты округлены · Без ранов со StartPos</small><select aria-label="Участок уровня"><option value="-1">Весь уровень</option>'+
      [0,20,40,60,80].map(i=>'<option value="'+i+'">'+i+'–'+(i+19)+'%</option>').join('')+'</select></div>';
    const grid=section.querySelector('.bars'),out=section.querySelector('output'),range=section.querySelector('select');
    const share=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1,style:'percent'});
    const describe=i=>i+'% · '+deaths(values[i])+' · '+(values[i]&&values[i]/total<.0005?'менее 0,1%':share.format(values[i]/total));
    const saved=heatSelection.get(level.key);
    range.value=String(saved?.range??-1);
    let first,last,selected;
    function show(i){
      if(i<first||i>last)return;
      grid.querySelector('.lit')?.classList.remove('lit');
      grid.children[i-first].classList.add('lit');
      out.textContent=describe(i);
      grid.setAttribute('aria-valuenow',i);
      grid.setAttribute('aria-valuetext',out.textContent);
    }
    function select(i){
      selected=i;
      heatSelection.set(level.key,{i,range:+range.value});
      show(i);
    }
    function plot(initial){
      first=Math.max(0,+range.value);
      last=+range.value<0?99:first+19;
      const data=values.slice(first,last+1);
      const max=Math.max(...data),magnitude=10**Math.floor(Math.log10(Math.max(1,max/4)));
      const step=([1,1.5,2,2.5,3,4,5,6,8,10].map(n=>n*magnitude).find(n=>Number.isInteger(n)&&n*4>=max)||1);
      const divisions=Math.max(1,Math.ceil(max/step)),ceiling=divisions*step;
      section.querySelector('.ticks').innerHTML=Array.from({length:divisions+1},(_,n)=>'<span style="bottom:'+n/divisions*100+'%"><i>'+number(step*n)+'</i></span>').join('');
      grid.setAttribute('aria-valuemin',first);grid.setAttribute('aria-valuemax',last);
      grid.innerHTML=data.map(n=>'<span><i style="height:'+(n*100/ceiling)+'%;min-height:'+(n?1:0)+'px"></i></span>').join('');
      section.querySelector('.axis').innerHTML=data.map((n,j)=>j%(data.length/10)===0||j===data.length-1?'<span style="left:'+((j+.5)*100/data.length)+'%">'+(j+first)+'%</span>':'').join('');
      select(initial??(first+data.indexOf(max)));
    }
    function point(e){
      const b=grid.getBoundingClientRect();
      return Math.min(last,Math.max(first,first+Math.floor((e.clientX-b.left)/b.width*(last-first+1))));
    }
    grid.onpointermove=e=>e.pointerType==='touch'?select(point(e)):show(point(e));
    grid.onpointerdown=e=>select(point(e));
    grid.onpointerleave=()=>show(selected);
    grid.onkeydown=e=>{
      const delta={ArrowRight:1,ArrowLeft:-1,ArrowDown:-1,ArrowUp:1,Home:first-selected,End:last-selected}[e.key];
      if(delta==null)return;
      e.preventDefault();select(Math.min(last,Math.max(first,selected+delta)));
    };
    range.onchange=()=>plot();
    section.querySelectorAll('[data-p]').forEach(b=>b.onclick=()=>{
      const i=+b.dataset.p;
      if(i<first||i>last){range.value='-1';plot(i)}else select(i);
    });
    plot(saved?.i??highest);
  }
  const revealed=new Set(),celebrated=new Set();
  const calm=matchMedia('(prefers-reduced-motion: reduce)');
  let revealObserver;
  function revealFacts(level,counted,streak){
    revealObserver?.disconnect();
    const facts=$('overall').querySelector('.facts');
    if(calm.matches||revealed.has(level.key)||!window.IntersectionObserver)return;
    facts.classList.add('awaitReveal');
    const nodes=facts.querySelectorAll('strong');
    const t=level.totals;
    const final=Array.from(nodes,n=>n.textContent);
    const writers=isComplete(level)?[
      k=>number(Math.round(counted*k)),
      k=>formatSpan(t.playtimeNs*k),
      null,
      k=>dayCount(Math.round(streak.days*k))
    ]:[
      k=>number(Math.round(counted*k)),
      k=>formatSpan(t.playtimeNs*k),
      null,
      t.bestFromZeroUnits>0?k=>pct(t.bestFromZeroUnits*k):null,
      k=>dayCount(Math.round(streak.days*k)),
      k=>dayCount(Math.round(streak.current*k))
    ];
    revealObserver=new IntersectionObserver(([entry],observer)=>{
      if(!entry.isIntersecting||!facts.isConnected||!full||active!==level)return;
      observer.disconnect();
      revealed.add(level.key);
      facts.classList.remove('awaitReveal');
      facts.classList.add('revealing');
      const now=performance.now();
      const frame=time=>{
        if(!facts.isConnected)return;
        const t=calm.matches?1:Math.min(1,Math.max(0,(time-now)/600));
        nodes.forEach((node,i)=>{
          if(writers[i])node.textContent=t===1?final[i]:writers[i](1-(1-t)**3);
        });
        if(t<1)requestAnimationFrame(frame);
      };
      frame(now);
    },{threshold:.12});
    revealObserver.observe(facts);
  }
  function showCompletion(level){
    const won=isComplete(level);
    const badge=$('victory');
    badge.hidden=!won;
    if(!won){badge.replaceChildren();return}
    if(badge.dataset.key===level.key&&badge.childElementCount)return;
    badge.dataset.key=level.key;
    badge.innerHTML=trophy+'Уровень пройден · 100%';
    if(calm.matches||celebrated.has(level.key))return;
    celebrated.add(level.key);
    badge.animate([{opacity:0,transform:'translateY(8px) scale(.96)'},{opacity:1,transform:'none'}],{duration:480,easing:'ease-out'});
    for(let i=0;i<22;i++){
      const dot=document.createElement('i');
      const angle=Math.PI*(i+1)/23;
      const x=Math.cos(angle)*(75+(i%5)*17),y=-Math.sin(angle)*(55+(i%4)*19);
      badge.append(dot);
      const animation=dot.animate([
        {transform:'translate(0,0)',opacity:0},
        {opacity:1,offset:.18},
        {transform:'translate('+x+'px,'+y+'px) rotate(200deg)',opacity:0}
      ],{duration:850+(i%5)*75,delay:150+(i%4)*55,easing:'ease-out'});
      animation.onfinish=()=>dot.remove();
    }
  }
  const MAX_COVER_RUNS=10;
  let adaptiveMode=readStorage('gd.adaptive',readStorage('gd.nerves',false))===true;
  const probabilityText=p=>p===0?'0%':p<1e-8?'&lt; 0,000001%':p===1?'100%':
    p>=.99995?'&gt; 99,99%':(100*p).toLocaleString('ru-RU',{maximumSignificantDigits:4})+'%';
  function forecastDetails(parts,model,keys){
    const pct=n=>n.toLocaleString('ru-RU',{maximumFractionDigits:6});
    const fraction=(s,n)=>n?number(s)+' / '+number(n):'—';
    const range=(i,j)=>pct(parts[i].start)+'–'+pct(parts[j].end)+'%';
    const table=(headers,rows)=>'<table><thead><tr>'+headers.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
    const section=(title,body)=>'<details class="forecast"><summary>'+title+'</summary>'+body+'</details>';
    const rows=model.observed;
    const comparison=table(['Парт','С нуля','С поправкой'],rows.map((r,i)=>[range(i,i),fraction(r.zeroPassed,r.zero),probabilityText(model.rates[i])]));
    const pairs=table(['Два парта','Подряд','Из заходов'],rows.slice(1).map((r,i)=>[
      range(i,i+1),probabilityText(r.through/rows[i].entries),fraction(r.through,rows[i].entries)
    ]));
    const stages=model.stages.some(s=>s.attempts)?table(['Время игры','С нуля','Прогноз'],model.stages.map((s,i)=>[
      ['До 5 мин','5–30 мин','От 30 мин'][i],number(s.attempts),s.probability==null?'—':probabilityText(s.probability)
    ]))+'<p>Перерыв больше 15 минут начинает новую сессию. Учитываем только раны с точным временем. Прочерк означает, что отдельный прогноз не прошёл проверку или данных мало.</p>':
      '<p>Нет попыток с точным временем. Оценить разогрев и усталость по суммам за сессию нельзя.</p>';
    const method={base:'Без дополнительной поправки',pairs:'Связки соседних партов',distance:'Дистанция от StartPos',record:'Парт с личным рекордом'}[model.method];
    const check=keys.length?'Проверено прошлых дней: '+model.testDays+'. Заходов на парт с прежним рекордом в этой проверке: '+number(model.recordSamples)+'.':'Для периода «За всё время» нет более ранних дней для проверки.';
    return section('Как изменился шанс по партам',comparison+'<p>«С нуля» — сколько раз ты прошёл парт из тех попыток с 0%, в которых дошёл до него. Если изменить вес тренировок вдвое в обе стороны, прогноз составит от '+probabilityText(model.low)+' до '+probabilityText(model.high)+'. Это чувствительность расчёта, а не доверительный интервал.</p>')+
      (parts.length>1?section('Связки из двух партов',pairs+'<p>Доля заходов на первый парт, в которых ты прошёл оба подряд. Старты со второго не считаются. Это реальные раны за выбранный период без весов.</p>'):'')+
      section('Проверка поправок и время игры','<b>'+method+'</b><p>'+check+' Сайт проверяет точную дистанцию, связки и прохождение парта с рекордом на начало дня. Поправка должна снижать ошибку на прошлых днях. По статистике нельзя доказать влияние нервов.</p>'+stages);
  }
  function chanceEstimate(parts,period,totals,keys,gaming){
    if(parts.at(-1)?.end!==100||parts.some((p,i)=>p.start!==(i?parts[i-1].end:0)))return null;
    const box=document.createElement('div');
    box.className='chance';
    const min=Math.min(...parts.map(p=>p.entered));
    const zero=parts.find(p=>!p.passed);
    box.innerHTML='<div><b>Шанс прохождения с нуля</b><strong></strong></div><div class="chanceModes" role="group" aria-label="Метод расчёта"><button>Теоретический</button><button>Адаптивный</button></div><div class="chanceDetail"></div>';
    const buttons=box.querySelectorAll('button'),detail=box.lastElementChild;
    function update(){
      buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(!!i===adaptiveMode)));
      let note='',info='',probability=null;
      if(!min)note='Нужен хотя бы один заход на каждый парт за выбранный период.';
      else if(zero)note='За выбранный период нужно пройти каждый парт хотя бы раз. Осталось партов: '+parts.filter(p=>!p.passed).length+'.';
      else{
        if(min<20)note='Мало данных: на одном из партов меньше 20 заходов. ';
        if(adaptiveMode){
          const model=personalForecast(parts,totals,keys,gaming);
          if(!model){
            probability=null;
            note='Для этого периода нет разбивки по дистанции. Нужна синхронизация с модом 2.8.7 или новее. Пока доступен теоретический расчёт.';
          }else{
          probability=model.probability;
          const metric=(label,value)=>'<div><small>'+label+'</small><b>'+value+'</b></div>';
          info='<div class="nerveStats">'+metric('Попыток с нуля',number(model.attempts))+metric('До последнего парта',number(model.finalEntries))+'</div>';
          if(model.finalEntries<5)note='Низкая надёжность: до последнего парта с нуля дошли меньше пяти раз. '+note;
          note+='Для каждого парта важнее всего заходы с нуля, затем длинные раны со StartPos и старты у самого парта. ';
          if(keys.length>1)note+='Недавние дни весят больше. ';
          if(!keys.length)note+='За всё время все попытки учитываются без поправки на дату. ';
          info+=forecastDetails(parts,model,keys);
          }
        }else{
          probability=parts.reduce((p,x)=>p*(x.passed/x.entered),1);
          note+='Перемножаем доли успешных заходов на все парты. На попытке с нуля результат может отличаться от тренировок со StartPos.';
        }
      }
      box.querySelector('strong').innerHTML=probability===null?'—':'≈ '+probabilityText(probability);
      detail.innerHTML=info+'<p>'+esc(period)+' · '+note+'</p>';
    }
    buttons.forEach((button,i)=>button.onclick=()=>{adaptiveMode=!!i;writeStorage('gd.adaptive',adaptiveMode);update()});
    update();
    return box;
  }
  let partPeriod=null,showShortParts=false;
  function pickPeriod(level,dates,gaming,current,choose){
    const dialog=document.createElement('dialog');
    dialog.id='periodPicker';dialog.setAttribute('aria-labelledby','periodTitle');
    dialog.innerHTML=`<div class="periodHeading"><h2 id="periodTitle">Период консистента</h2><button aria-label="Закрыть">×</button></div>
      <button class="allPeriod">За всё время</button>
      <fieldset><legend>Последние N игровых дней</legend>
      <form class="customPeriod"><div class="dayStepper">
        <button type="button" aria-label="Уменьшить количество дней">−</button>
        <input aria-label="Количество игровых дней" type="number" inputmode="numeric" min="1" max="${Math.max(1,gaming.length)}" step="1" required>
        <button type="button" aria-label="Увеличить количество дней">+</button>
      </div><button type="submit">Применить</button></form>
      <small class="periodRange" aria-live="polite"></small><div class="periodPresets"></div></fieldset>
      <div class="datesHeading"><b>Выбери один или несколько дней</b><button class="periodEye">${$('shortDays').innerHTML}</button></div><div class="periodDates"></div>
      <div class="dateActions"><button class="clearDates">Сбросить</button><button class="applyDates" aria-live="polite"></button></div>`;
    const find=s=>dialog.querySelector(s),eye=find('.periodEye'),list=find('.periodDates');
    const apply=key=>{dialog.close();choose(key)};
    find('.periodHeading button').onclick=()=>dialog.close();
    find('.allPeriod').setAttribute('aria-pressed',String(current==='all'));
    find('.allPeriod').onclick=()=>apply('all');
    find('fieldset').hidden=!gaming.length;
    for(let i=2;i<=Math.min(5,gaming.length);i++){
      const b=document.createElement('button');
      b.textContent=dayCount(i);b.setAttribute('aria-pressed',String(current===i));
      b.onclick=()=>apply(i);find('.periodPresets').append(b);
    }
    const form=find('form'),input=find('input'),[minus,plus]=form.querySelectorAll('.dayStepper button');
    input.value=typeof current==='number'?current:Math.min(3,gaming.length);
    function preview(){
      const n=input.valueAsNumber,ok=input.validity.valid;
      minus.disabled=!gaming.length||n<=1;
      plus.disabled=!gaming.length||n>=gaming.length;
      find('button[type=submit]').disabled=!ok;
      find('.periodRange').textContent=!ok?'Введи целое число от 1 до '+gaming.length:
        (n===1?formatDayShort(gaming[0]):formatDayShort(gaming[n-1])+' — '+formatDayShort(gaming[0]))+' · '+n+' из '+gaming.length;
    }
    input.oninput=preview;
    minus.onclick=()=>{input.stepDown();preview()};
    plus.onclick=()=>{input.stepUp();preview()};
    preview();
    form.onsubmit=e=>{e.preventDefault();if(input.validity.valid)apply(input.valueAsNumber)};
    eye.hidden=dates.length===gaming.length;
    const selected=new Set(Array.isArray(current)?current:[]);
    const confirm=find('.applyDates'),clear=find('.clearDates');
    function updateSelection(){
      confirm.disabled=clear.disabled=!selected.size;
      confirm.textContent=selected.size?'Применить · '+dayCount(selected.size):'Применить даты';
    }
    confirm.onclick=()=>apply(dates.filter(date=>selected.has(date)));
    clear.onclick=()=>{selected.clear();drawDates()};
    function drawDates(){
      updateSelection();
      eye.title=showShortParts?'Скрыть короткие дни':'Показать короткие дни ('+(dates.length-gaming.length)+')';
      eye.setAttribute('aria-label',eye.title);eye.setAttribute('aria-pressed',String(showShortParts));
      list.replaceChildren();
      const shown=showShortParts?dates:dates.filter(date=>selected.has(date)||countsDay(level.days.get(date)));
      if(!shown.length)list.textContent='Нет игровых дней. Нажми на глаз, чтобы увидеть короткие сессии.';
      for(const date of shown){
        const d=level.days.get(date),b=document.createElement('button');
        b.setAttribute('aria-pressed',String(selected.has(date)));
        b.innerHTML='<span>'+formatDayTitle(date)+'</span><small>'+(countsDay(d)?'':'Короткий · ')+formatSpan(d.playtimeNs)+'</small>';
        b.onclick=()=>{
          if(selected.has(date))selected.delete(date);else selected.add(date);
          b.setAttribute('aria-pressed',String(selected.has(date)));
          updateSelection();
        };
        list.append(b);
      }
    }
    eye.onclick=()=>{showShortParts=!showShortParts;drawDates()};
    dialog.onclick=e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()}};
    dialog.onclose=()=>dialog.remove();
    drawDates();document.body.append(dialog);dialog.showModal();
  }
  function renderConsistency(level,won){
    const {parts,partDays}=level.totals;
    const validCount=(n,i,arr)=>Number.isSafeInteger(n)&&n>=0&&(!(i%2)||n<=arr[i-1]);
    if(!Array.isArray(parts)||!parts.length||parts.length>100||!parts.every(p=>p&&
      [p.start,p.end].every(n=>Number.isFinite(n)&&Math.round(n*1e6)/1e6===n)&&
      p.start>=0&&p.start<p.end&&p.end<=100&&[p.entered,p.passed].every(validCount)))return;
    const dates=[...level.days.keys()].filter(key=>{
      const counts=partDays?.[key];
      return Array.isArray(counts)&&counts.length===2*parts.length&&counts.every(validCount);
    }).sort().reverse();
    const section=document.createElement('section');
    section.className='partMap';
    section.innerHTML='<div class="partHeader"><h2>Консистент</h2><button id="partPeriod" aria-haspopup="dialog"></button></div><p>Сколько раз ты прошёл парт из всех заходов на него. Для StartPos допускается старт на 0,01% позже границы. Первый парт считается только с нуля.</p><div class="partResults" aria-live="polite"></div>';
    const select=section.querySelector('button'),results=section.lastElementChild;
    const gaming=dates.filter(date=>countsDay(level.days.get(date)));
    if(Array.isArray(partPeriod)){
      partPeriod=partPeriod.filter(date=>dates.includes(date));
      if(!partPeriod.length)partPeriod=null;
    }else if(partPeriod!=='all'&&partPeriod>gaming.length)partPeriod=null;
    select.disabled=!dates.length;
    const bounds=[...new Set(parts.flatMap(p=>[p.start,p.end]))];
    const boundary=n=>bounds.some(x=>x!==n&&x.toFixed(2)===n.toFixed(2))?String(n):String(Number(n.toFixed(2)));
    function draw(){
      const key=partPeriod??(Math.min(3,gaming.length)||'all'),all=key==='all';
      const recent=typeof key==='number',keys=all?[]:recent?gaming.slice(0,key):key;
      const period=all?'За всё время':recent?(key===1?'Последний игровой день':(plural.select(key)==='one'?'Последний ':'Последние ')+dayCount(key)):
        keys.length===1?formatDayTitle(keys[0]):'Выбрано: '+dayCount(keys.length);
      select.textContent=period;
      select.title=all?period:keys.map(formatDayShort).join(', ');
      select.onclick=()=>pickPeriod(level,dates,gaming,key,value=>{
        if(active?.key!==level.key)return;
        partPeriod=value;
        if(section.isConnected)draw();else overview(active);
      });
      const counts=all?null:keys.reduce((sum,date)=>sum.map((v,i)=>v+partDays[date][i]),Array(parts.length*2).fill(0));
      const rows=all?parts:parts.map((p,i)=>({...p,entered:counts[2*i],passed:counts[2*i+1]}));
      const grid=document.createElement('div');
      grid.className='partGrid';
      for(const {start,end,entered,passed} of rows){
        const cell=document.createElement('div');
        const ratio=entered?passed/entered:0;
        cell.style.setProperty('--strength',(entered?6+ratio*38:0)+'%');
        cell.innerHTML='<span title="'+start+' – '+end+'%">'+boundary(start)+' – '+boundary(end)+'%</span><b>'+(entered?Math.round(100*ratio)+'%':'—')+'</b><small>'+(entered?number(passed)+' из '+number(entered):'Нет заходов')+'</small>';
        grid.append(cell);
      }
      results.replaceChildren(grid);
      if(!won){
        const chance=chanceEstimate(rows,period,level.totals,keys,gaming);
        if(chance)results.append(chance);
      }
    }
    draw();
    $('overall').append(section);
  }
  function overview(level){
    const t={...level.totals,milestones:level.totals.milestones?.filter(m=>m.steps.length<=MAX_COVER_RUNS)}, best=t.bestResult;
    const counted=Math.max(t.datedAttempts,t.attempts-(t.cheatedSkipped||0));
    const overLimit=t.coverage?.steps.length>MAX_COVER_RUNS;
    const c=overLimit?{steps:t.coverage.steps.slice(0,MAX_COVER_RUNS),complete:false}:t.coverage||{steps:[],complete:false};
    const streak=streaks([...level.days.values()],playerDate());
    const won=isComplete(level);
    const title=won?'Пройдено':!t.coverage?'Расчёт ранов пока недоступен':c.complete?'Закрыто в '+quantity(c.steps.length,'ран','рана','ранов'):overLimit?'Пока не закрыто за 10 ранов':'Ещё не закрыто';
    const recordLabel=won?'Рекорд до прохождения':'Рекорд с 0%';
    let recordValue=pct(t.bestFromZeroUnits);
    if(won){
      recordValue='—';
      for(const r of t.records||[]){
        if(r.percent>=100)break;
        if(Number.isFinite(r.percent)&&r.percent>0)recordValue=r.percent+'%';
      }
    }
    const covered=c.steps.at(-1)?.[1]||0;
    const lines=c.steps.map(([a,b])=>'<div class="segment"><span>'+run(a,b,1)+'</span><div><i style="left:'+a/UNITS+'%;width:'+(b-a)/UNITS+'%"></i></div></div>').join('');
    const stat=(label,value,note='')=>'<div><small>'+label+'</small><strong>'+value+'</strong>'+(note?'<small>'+note+'</small>':'')+'</div>';
    const keepOpen=$('milestones')&&!$('milestones').hidden&&$('milestones').dataset.level===level.key;
    const milestones=t.milestones?.length?'<div class="milestones"><button id="historyToggle" aria-expanded="'+!!keepOpen+'" aria-controls="milestones">История закрытия</button><div id="milestones" data-level="'+esc(level.key)+'" '+(keepOpen?'':'hidden')+'>'+t.milestones.map(m=>'<div class="milestone"><b>В '+quantity(m.steps.length,'ран','рана','ранов')+'</b><time>'+esc(formatDayShort(m.day))+'</time><small>'+m.steps.map(([a,b])=>run(a,b,1)).join(' · ')+'</small></div>').join('')+'</div></div>':'';
    const track='<section class="track"><h2>'+title+'</h2>'+(!won&&t.coverage&&!c.complete?'<small>Без разрывов с нуля до '+pct(covered)+'</small>':'')+lines+milestones+'</section>';
    const stats=stat('Попытки',number(counted),counted>t.datedAttempts?number(t.datedAttempts)+' по дням · '+number(counted-t.datedAttempts)+' без даты':'За всё время')+(t.versions?.length?'<div><button id="playtime" aria-haspopup="dialog"><small>Плейтайм</small><strong>'+formatSpan(t.playtimeNs)+'</strong><small>По версиям ↗</small></button></div>':stat('Плейтайм',formatSpan(t.playtimeNs),t.includeDeathTime?'Включая время после смерти':'Без времени после смерти'))+
      (won?'':stat('Лучший прогресс',best?run(best.startUnits,best.endUnits,1):'—','Самый длинный ран'))+
      (t.records?.length?'<div><button id="recordButton" aria-haspopup="dialog"><small>'+recordLabel+'</small><strong>'+recordValue+'</strong><small>История рекордов ↗</small></button></div>':stat(recordLabel,recordValue))+
      stat('Игровые дни',dayCount(streak.days),'Больше '+minutes()+' мин за день')+
      (won?'':stat('Подряд сейчас',dayCount(streak.current),'Лучшая серия · '+dayCount(streak.best)));
    $('overall').innerHTML=track+'<div class="facts'+(won?' finishedFacts':'')+'">'+stats+'</div>';
    if($('historyToggle'))$('historyToggle').onclick=()=>{
      const list=$('milestones'),show=$('historyToggle').getAttribute('aria-expanded')!=='true';
      $('historyToggle').setAttribute('aria-expanded',String(show));
      if(show)list.hidden=false;
      slide(list,show,()=>list.hidden=!show);
    };
    revealFacts(level,counted,streak);
    renderConsistency(level,won);
    if($('recordButton'))$('recordButton').onclick=()=>recordHistory(level);
    if($('recordDialog').open&&t.records)recordHistory(level);
    if($('playtime'))$('playtime').onclick=()=>timeBreakdown(level);
    if($('timeDialog').open&&t.versions?.length)timeBreakdown(level);
  }
  const profile=owner?{url:'https://demonlist.org/profile/31976',goals:['Plasma Pulse Finale','BloodLust','Arctic Lights']}:{url:'',goals:[]};
  let top=[],lastTop=0,loadingTop='';
  function isComplete(l){
    const t=l.totals;
    if(t.completed===true)return true;
    if(!(t.bestFromZeroUnits>=100*UNITS))return false;
    if(t.completed==null)return true;
    // Older mods only checked the original. Require a dated normal record
    // and an exact zero-start finish for a merged level, never runIndex alone.
    if(!t.versions?.some(v=>v.original))return false;
    const linked=t.versions.length>1;
    if(linked&&t.checkedCopies)return false;
    return t.records?.some(r=>{
      const day=l.days.get(r.day);
      if(r.percent!==100||!day?.newBestList?.includes(100*UNITS))return false;
      return !linked||day.rows.some(row=>row.startUnits===0&&row.bestEnd===100*UNITS);
    })??false;
  }
  function slide(box,show,done){
    const previous=box.motion;
    const start=previous?box.getBoundingClientRect().height:show?0:box.offsetHeight;
    previous?.cancel();
    if(calm.matches){done();return}
    box.motion=box.animate([
      {height:start+'px',opacity:start?1:0},
      {height:(show?box.scrollHeight:0)+'px',opacity:show?1:0}
    ],{duration:show?360:240,easing:'cubic-bezier(.22,.75,.22,1)'});
    box.motion.onfinish=()=>{box.motion=null;done()};
  }
  const goalIds=new Map([['plasma pulse finale',38655495],['bloodlust',42584142],['arctic lights',52919433]]);
  const norm=name=>name.trim().toLowerCase();
  const goalCache=new Map();
  async function goalInfo(key,level){
    if(/^level:\d+-(editor|local)$/.test(level?.key))return null;
    const id=level?.gdId||(owner&&goalIds.get(key));
    if(id)return getDemon(id);
    const cached=goalCache.get(key);
    if(cached&&Date.now()-cached.time<1800000)return cached.level;
    try{
      const response=await fetch('https://api.demonlist.org/level/classic/list?search='+encodeURIComponent(key),
        {credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(7000)});
      if(!response.ok)return;
      const matches=(await response.json()).data.levels.filter(l=>norm(l.name)===key);
      if(matches.length!==1)return;
      const info=await getDemon(matches[0].ingame_id)||matches[0];
      goalCache.set(key,{time:Date.now(),level:info});
      return info;
    }catch{return cached?.level}
  }
  function placeLink(li,n){
    if(!Number.isSafeInteger(n)||n<1)return;
    const rank=document.createElement('a');
    rank.className='place';rank.title='Global Demonlist';rank.target='_blank';rank.rel='noopener noreferrer';
    rank.href='https://demonlist.org/classic/'+n;
    rank.textContent='#'+n;li.append(rank);
  }
  function planRow(parent,entry,placement){
    const name=entry.name||entry;
    const key=norm(name);
    const level=entry.id?state.analysis.get('level:'+entry.id):[...state.analysis.values()].find(l=>norm(l.name)===key);
    const local=/^\d+-(editor|local)$/.test(entry.id);
    const videos=state.snapshot?.homeVideos;
    const manual=videos?.['$video:'+(entry.id||level?.gdId)]??(local?null:videos?.[key]);
    const source='$video:'+(entry.id||level?.gdId);
    const official=local&&videos?.$autoShowcases!==false?officialVideo('level:'+entry.id):null;
    const showcase=videoURL(manual)||level?.showcase||official;
    const automatic=videoURL(manual)?(videos?.$autoVideos?.[source]===manual||videos?.$autoVideos?.[key]===manual):level?.automatic??!!official;
    const li=document.createElement('li');
    const label=document.createElement('span');
    label.textContent=name;label.className='planName';
    li.append(label);parent.append(li);
    function action(title,href,icon){
      const link=document.createElement('a');
      link.className='planAction';link.href=href;
      link.title=title+' · '+name;link.setAttribute('aria-label',link.title);
      link.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+icon+'</svg>';
      li.append(link);return link;
    }
    if(coverSources({showcase}).length){
      const play=action('Смотреть шоукейс',showcase,'<path fill="currentColor" d="M7 4v16l13-8z"/>');
      play.target='_blank';play.rel='noopener noreferrer';
    }
    if(level)action('Статистика',linkTo(level),'<path stroke="currentColor" stroke-width="3" stroke-linecap="round" d="M5 19v-6m7 6V5m7 14V9"/>');
    const request=local?Promise.resolve(null):goalInfo(key,entry.id?{gdId:Number(entry.id)}:level);
    cardCover(li,{gdId:Number(entry.id)||level?.gdId||(owner&&!local&&goalIds.get(key)),name,bannerUrl:entry.bannerUrl||level?.bannerUrl,showcase,automatic},request);
    request.then(info=>{
      if(!li.isConnected)return;
      if(placement||info)placeLink(li,placement||info.placement);
      else{
        const difficulty=classicDifficulty(entry.id,entry.difficulty||level?.difficulty);
        if(!difficulty)return;
        const tag=document.createElement('span');tag.className='place';tag.textContent=difficulty;li.append(tag);
      }
    });
    return {li,request};
  }
  let topGeneration=0;
  function paintTop(){
    const generation=++topGeneration;
    const parent=$('hardest');parent.replaceChildren();
    const seen=new Set();
    const order=['Auto','Easy','Normal','Hard','Harder','Insane','Demon','Easy Demon','Medium Demon','Hard Demon','Insane Demon','Extreme Demon'];
    const extra=[...state.analysis.values()].filter(isComplete).sort((a,b)=>
      order.indexOf(b.difficulty)-order.indexOf(a.difficulty));
    const candidates=[];
    for(const entry of [...top,...extra]){
      const key=/^level:\d+-(editor|local)$/.test(entry.key)?entry.key:norm(entry.name);
      if(seen.has(key))continue;
      seen.add(key);
      candidates.push({...entry});
    }
    parent.parentElement.hidden=!candidates.length;
    function display(){
      parent.replaceChildren();
      const rows=candidates.slice(0,5).map(entry=>{
        const {li}=planRow(parent,entry.key?{name:entry.name,id:entry.gdId??entry.key.slice(6),difficulty:entry.difficulty}:entry.name,entry.placement);
        return {li,placement:entry.placement,difficulty:entry.difficulty};
      });
      let rank=0,previous='';
      for(const row of rows){
        const group=row.placement?'':row.difficulty;
        if(!group||group!==previous)rank++;
        row.li.dataset.rank=String(rank);
        row.li.value=rank;
        previous=group;
      }
    }
    display();
    const initial=candidates.slice(0,5);
    Promise.all(candidates.map(async row=>{
      if(!row.placement)row.placement=(await goalInfo(norm(row.name),row))?.placement;
    })).then(()=>{
      if(generation!==topGeneration)return;
      candidates.sort((a,b)=>(a.placement||Infinity)-(b.placement||Infinity));
      if(initial.some((row,i)=>row!==candidates[i]||row.key&&row.placement))display();
    });
  }
  async function updateTop(force=false){
    if(!profile.url||loadingTop===profile.url||(!force&&Date.now()-lastTop<900000))return;
    const url=loadingTop=profile.url;
    try{
      const res=await fetch('https://api.demonlist.org/user/get?id='+url.split('/').pop(),{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(9000)});
      if(!res.ok)throw Error();
      const {data}=await res.json();
      if(url!==profile.url)return;
      if(!data?.levels)throw Error();
      const records=['main','extended','advanced','unbounded','verified'].flatMap(k=>Array.isArray(data.levels[k])?data.levels[k]:[]);
      const unique=new Map(records.filter(r=>r?.name&&Number.isSafeInteger(r.placement)&&r.placement>0).map(r=>[r.id,r]));
      top=[...unique.values()].sort((a,b)=>a.placement-b.placement).slice(0,5);
      lastTop=Date.now();
      paintTop();
    }catch{if(url===profile.url){lastTop=Date.now()-840000;paintTop()}}
    finally{if(loadingTop===url)loadingTop=''}
  }
  const getRoute=()=>pathParts()[0]==='player'?pathParts().slice(2):pathParts();
  let full=getRoute()[0]==='level';
  const linkTo=l=>prefix+'/level/'+encodeURIComponent(l.key);
  let completed=false;
  function showHome(list){
    document.title=player+' · GD tracker';
    const map=new Map();
    for(const l of list)for(const d of l.days.values()){
      map.set(d.dayKey,(map.get(d.dayKey)||0)+d.playtimeNs);
    }
    const series=streaks([...map].map(([dayKey,playtimeNs])=>({dayKey,playtimeNs})),playerDate());
    const flame=$('consecutive').closest('.streak');
    flame.title='Больше '+minutes()+' мин за день суммарно по опубликованным уровням';
    flame.dataset.heat=[1,3,7,10,14,21,30].filter(n=>series.current>=n).length;
    $('consecutive').textContent=dayCount(series.current)+' подряд';
    $('bestSeries').textContent='Лучшая серия · '+dayCount(series.best);
    const gdl=state.snapshot?.gdl;
    const url=Number.isSafeInteger(gdl)&&gdl>0?'https://demonlist.org/profile/'+gdl:'';
    if(profile.url!==url){profile.url=url;lastTop=0;top=[]}
    $('profile').hidden=!url;
    if(!url)lastTop=Date.now();
    if(profile.url){$('profile').href=profile.url;$('profile').hidden=false}
    const savedGoals=Array.isArray(state.snapshot?.goals)?state.snapshot.goals:profile.goals;
    const goals=savedGoals.filter(goal=>{
      if(goal.id){
        const level=state.analysis.get('level:'+goal.id);
        return !level||!isComplete(level);
      }
      // Older goals only have names. Keep ambiguous matches visible.
      const name=norm(goal.name||goal);
      const matches=list.filter(level=>norm(level.name)===name);
      return matches.length!==1||!isComplete(matches[0]);
    });
    $('goals').replaceChildren();
    for(const name of goals.slice(0,5))planRow($('goals'),name);
    if(!goals.length)$('goals').innerHTML='<li class="blank">Список пока пуст</li>';
    paintTop();updateTop();
    renderCards(list);
    renderDream(list);
  }
  const dreamLights=[0,1].map(()=>{
    const canvas=document.createElement('canvas');
    canvas.className='dreamLight';canvas.width=24;canvas.height=14;
    return canvas;
  });
  let dreamIndex=0,lightIndex=0;
  async function neutralCover(image){
    try{
      const sample=new Image();
      sample.crossOrigin='anonymous';sample.referrerPolicy='no-referrer';sample.src=image.src;
      await sample.decode();
      const canvas=document.createElement('canvas');
      canvas.width=80;canvas.height=45;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(sample,0,0,80,45);
      const pixels=ctx.getImageData(0,0,80,45).data;
      let visible=0,neutral=0;
      for(let i=0;i<pixels.length;i+=4){
        const r=pixels[i],g=pixels[i+1],b=pixels[i+2],hi=Math.max(r,g,b);
        if(hi<35||pixels[i+3]<128)continue;
        visible++;
        if(hi-Math.min(r,g,b)<=24)neutral++;
      }
      return !visible||neutral/visible>=.7;
    }catch{return null}
  }
  let dreamReady=false;
  function updateDreamLight(){
    const root=document.scrollingElement;
    const bottom=root.scrollHeight-root.clientHeight;
    const threshold=Math.min(root.clientWidth<=640?80:100,bottom/2);
    const atEnd=!$('home').hidden&&bottom>0&&bottom-root.scrollTop<=threshold;
    dreamLights.forEach((canvas,i)=>canvas.style.opacity=atEnd&&dreamReady&&i===lightIndex?'1':'0');
  }
  function renderDream(list){
    const host=$('dream'),raw=state.snapshot?.homeVideos?.$dream;
    const dreams=(Array.isArray(raw)?raw:[raw]).filter(d=>d&&typeof d.name==='string'&&d.name.trim()&&/^[1-9]\d{0,9}$/.test(d.id));
    host.replaceChildren();
    host.hidden=!dreams.length;
    if(!dreams.length){dreamReady=false;updateDreamLight();return}
    dreamIndex=Math.max(0,dreams.findIndex(d=>String(d.id)===host.dataset.current));
    const stage=document.createElement('div');
    stage.className='dreamStage';host.append(stage);
    const counter=document.createElement('span');
    counter.className='dreamCount';counter.setAttribute('aria-live','polite');
    const many=dreams.length>1;
    host.classList.toggle('carousel',many);
    function show(direction){
      dreamIndex=(dreamIndex+direction+dreams.length)%dreams.length;
      const dream=dreams[dreamIndex];
      host.dataset.current=dream.id;
      counter.textContent=(dreamIndex+1)+' / '+dreams.length;
      const old=stage.lastElementChild;
      stage.replaceChildren();
      const slide=document.createElement('div');
      slide.className='dreamSlide';
      if(direction&&old&&!calm.matches){
        old.inert=true;old.setAttribute('aria-hidden','true');
        old.getAnimations().forEach(a=>a.cancel());
        stage.append(old);
        const timing={duration:540,easing:'cubic-bezier(.22,.75,.22,1)',fill:'forwards'};
        old.animate([{transform:'translateX(0)',opacity:1},{transform:`translateX(${-direction*42}%) scale(.94)`,opacity:0}],timing).onfinish=()=>old.remove();
        slide.animate([{transform:`translateX(${direction*86}%) scale(.96)`,opacity:.25},{transform:'translateX(0) scale(1)',opacity:1}],{...timing,fill:'none'});
      }
      stage.append(slide);
      renderDreamSlide(slide,dream,list);
    }
    host.onkeydown=null;
    if(many){
      host.append(counter);
      for(const dir of [-1,1]){
        const arrow=document.createElement('button');
        arrow.className='dreamArrow '+(dir<0?'prev':'next');
        arrow.setAttribute('aria-label',dir<0?'Предыдущий хардест':'Следующий хардест');
        arrow.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
        arrow.onclick=()=>show(dir);host.append(arrow);
      }
      host.onkeydown=e=>{
        if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();show(e.key==='ArrowRight'?1:-1)}
      };
      let touch;
      stage.ontouchstart=e=>touch=e.touches.length===1?e.touches[0]:null;
      stage.ontouchend=e=>{
        if(!touch)return;
        const dx=e.changedTouches[0].clientX-touch.clientX,dy=e.changedTouches[0].clientY-touch.clientY;
        touch=null;
        if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy)*1.5)show(dx<0?1:-1);
      };
    }
    show(0);
  }
  function renderDreamSlide(slide,dream,list){
    const gdId=Number(dream.id),tracked=list.find(l=>l.gdId===gdId);
    const banner=document.createElement(tracked?'a':'div');
    if(tracked)banner.href=linkTo(tracked);
    banner.className='dreamBanner';
    const author=typeof dream.creator==='string'&&dream.creator.trim()?dream.creator+' · ':'';
    banner.innerHTML='<h2>Хардест мечты</h2><strong>'+esc(dream.name)+'</strong><span>'+esc(author)+'ID '+gdId+'</span>';
    slide.append(banner);
    const videos=state.snapshot?.homeVideos;
    const inherited=videos?.['$video:'+gdId];
    const showcase=dream.showcase||videoURL(inherited)||tracked?.showcase;
    const automatic=dream.showcase?videos?.$autoVideos?.['dream:'+gdId]===dream.showcase:
      videoURL(inherited)?videos?.$autoVideos?.['$video:'+gdId]===inherited:tracked?.automatic;
    if(coverSources({showcase}).length&&/^https:\/\//i.test(showcase)){
      const video=document.createElement('a');
      video.className='dreamVideo';video.href=showcase;video.target='_blank';video.rel='noopener noreferrer';
      video.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6 3v18l15-9z"/></svg>Видео';
      video.setAttribute('aria-label','Смотреть видео · '+dream.name);
      slide.append(video);
    }
    const request=getDemon(gdId);
    request.then(info=>{
      if(!info||!banner.isConnected)return;
      const rank=document.createElement('a');
      rank.className='dreamRank';
      rank.href='https://demonlist.org/classic/'+info.placement;
      rank.target='_blank';rank.rel='noopener noreferrer';
      rank.textContent='#'+info.placement+' GDL';
      rank.title='Открыть '+dream.name+' в Global Demonlist';
      slide.append(rank);
    });
    cardCover(banner,{gdId,bannerUrl:dream.bannerUrl||tracked?.bannerUrl,showcase,automatic},request).then(async()=>{
      if(!banner.isConnected||slide.inert)return;
      const image=banner.querySelector('img');
      if(!image){dreamReady=false;updateDreamLight();return}
      // When sampling is blocked, the original cover can still supply the backdrop.
      const [gray,color]=await Promise.all([neutralCover(image),coverAccent(image)]);
      const neutral=gray??gdId===75206202;
      if(!banner.isConnected||slide.inert)return;
      slide.style.setProperty('--dream-accent',neutral?'#e1e2e5':color);
      lightIndex=1-lightIndex;
      const dreamLight=dreamLights[lightIndex],ctx=dreamLight.getContext('2d');
      if(!ctx)return;
      dreamLight.classList.toggle('neutral',neutral);
      slide.classList.toggle('neutral',neutral);
      ctx.clearRect(0,0,24,14);
      ctx.drawImage(image,0,0,24,14);
      dreamReady=true;
      updateDreamLight();
    });
  }
  function renderCards(list){
    $('playing').setAttribute('aria-pressed',String(!completed));
    $('finished').setAttribute('aria-pressed',String(completed));
    const selected=list.filter(l=>isComplete(l)===completed);
    if(!completed){
      const recent=state.snapshot?.homeVideos?.$recent;
      const rank=new Map(Array.isArray(recent)?recent.map((key,i)=>[key,i]):[]);
      const lastDay=l=>[...l.days.keys()].at(-1)||'';
      selected.sort((a,b)=>Number(b.favorite)-Number(a.favorite)
        ||(rank.get(a.key)??rank.size)-(rank.get(b.key)??rank.size)
        ||lastDay(b).localeCompare(lastDay(a)));
    }
    const cards=$('cards');
    cards.replaceChildren();
    for(const level of selected){
      const a=document.createElement('a');
      a.className=completed?'levelCard won':'levelCard';a.href=linkTo(level);
      const seconds=Math.floor(level.totals.playtimeNs/1e9);
      const time=[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
      a.innerHTML='<b>'+esc(level.name)+'</b><small>'+(completed?'100%':pct(level.totals.bestFromZeroUnits))+' · '+time+'</small>';
      let touch=false;
      a.onpointerdown=e=>{touch=e.pointerType==='touch'};
      a.onclick=e=>{
        if(touch&&e.detail&&!a.classList.contains('revealed')){
          e.preventDefault();
          cards.querySelector('.revealed')?.classList.remove('revealed');
          a.classList.add('revealed');
        }
        touch=false;
      };
      a.onblur=()=>a.classList.remove('revealed');
      const corner=document.createElement('span');
      corner.className='cardCorner';
      if(completed){
        const check=document.createElement('span');
        check.className='cardCheck';
        check.setAttribute('role','img');
        check.setAttribute('aria-label','Пройдено');
        check.textContent='✓';
        corner.append(check);
      }
      a.append(corner);
      cards.append(a);
      const request=getDemon(level.gdId);
      request.then(info=>{
        if(!a.isConnected||!info)return;
        const badge=document.createElement('span');
        badge.className='cardRank';
        badge.textContent='#'+info.placement+' GDL';
        corner.append(badge);
      });
      cardCover(a,level,request);
    }
    if(!selected.length)cards.innerHTML='<p class="blank">'+(completed?'Пока нет пройденных уровней со статистикой.':'Пока нет уровней в процессе.')+'</p>';
  }
  function videoURL(id){
    return typeof id==='string'&&/^[\w-]{11}$/.test(id)?'https://youtu.be/'+id:null;
  }
  function preferGDL(level){
    if(level.automatic)return !level.key?.endsWith('-local');
    if(!level.gdId)return false;
    const videos=state.snapshot?.homeVideos;
    const flag=videos?.['$gdl:'+level.gdId]??videos?.['$gdlName:'+norm(level.name||'')];
    return flag==null?videos?.$theme?.gdlFirst===true:flag==='1';
  }
  async function verificationCover(info){
    for(const src of coverSources({showcase:info.verification?.video_url})){
      const img=await loadCover(src);
      if(img)return img;
    }
    return loadCover('https://thumbnails.demonlist.org/classic/'+info.id+'.webp');
  }
  async function resolveCover(level,request,current){
    const first=preferGDL(level);
    if(first){
      const info=await request;
      if(!current())return;
      const img=info&&await verificationCover(info);
      if(img)return img;
    }
    const sources=level.automatic?[...new Set([...coverSources({showcase:level.showcase}),...coverSources(level)])]:coverSources(level);
    for(const url of sources){
      if(!current())return;
      const img=await loadCover(url);
      if(img)return img;
    }
    if(first)return null;
    const info=await request;
    return info&&current()?verificationCover(info):null;
  }
  async function cardCover(a,level,request){
    const img=await resolveCover(level,request??getDemon(level.gdId),()=>a.isConnected);
    if(img&&a.isConnected)a.prepend(img);
  }
  $('playing').onclick=()=>{completed=false;renderCards([...state.analysis.values()])};
  $('finished').onclick=()=>{completed=true;renderCards([...state.analysis.values()])};

  function switchTab(value){
    full=value;
    $('daily').hidden=full;
    $('overall').hidden=!full;
    $('dayTab').setAttribute('aria-selected',String(!full));
    $('levelTab').setAttribute('aria-selected',String(full));
    if(active&&full)overview(active);
  }
  function pickTab(value){
    if(value===full)return;
    const prev=$(full?'levelTab':'dayTab').getBoundingClientRect();
    history.replaceState(null,'',prefix+(value?'/level/':'/days/')+encodeURIComponent(current));
    switchTab(value);
    if(calm.matches)return;
    const tab=$(full?'levelTab':'dayTab'),next=tab.getBoundingClientRect();
    tab.animate([{transform:'translateX('+(prev.left-next.left)+'px) scaleX('+prev.width/next.width+')'},{transform:'none'}],{duration:270,easing:'cubic-bezier(.2,.8,.2,1)',pseudoElement:'::after'});
  }
  $('dayTab').onclick=()=>pickTab(false);
  $('levelTab').onclick=()=>pickTab(true);
  $('tabs').onkeydown=e=>{
    if(['ArrowRight','ArrowLeft','Home','End'].includes(e.key)){
      e.preventDefault();
      pickTab(e.key==='Home'?false:e.key==='End'?true:!full);
      $(full?'levelTab':'dayTab').focus();
    }
  };
  window.addEventListener('hashchange',()=>{
    if(player!==accountName())return;
    showShort=false;full=getRoute()[0]==='level';reset();window.scrollTo(0,0);
  });
  switchTab(full);

  const demonCache=new Map(),demonPending=new Map();
  let bannerKey='',lastBanner=0;
  function getDemon(id){
    if(!demonPending.has(id))demonPending.set(id,fetchDemon(id).finally(()=>demonPending.delete(id)));
    return demonPending.get(id);
  }
  async function fetchDemon(id){
    if(!Number.isSafeInteger(id)||id<1)return null;
    const cached=demonCache.get(id);
    if(cached&&Date.now()-cached.time<1800000)return cached.level;
    try{
      const response=await fetch('https://api.demonlist.org/level/classic/get?ingame_id='+id,
        {credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(7000)});
      if(!response.ok)return null;
      const {data}=await response.json();
      if(data?.ingame_id!==id||!Number.isSafeInteger(data.id)||!Number.isSafeInteger(data.placement)||data.placement<1)return null;
      demonCache.set(id,{time:Date.now(),level:data});
      return data;
    }catch{return cached?.level||null}
  }
  function coverSources(level){
    const urls=[];
    if(level.bannerUrl){
      try{
        const u=new URL(level.bannerUrl);
        if(u.protocol==='https:'&&!u.username&&!u.password)urls.push(u.href);
      }catch{}
    }
    try{
      const u=new URL(level.showcase);
      const host=u.hostname.replace(/^(www|m|music)\./,'');
      const path=u.pathname.split('/');
      let id='';
      if(host==='youtu.be')id=path[1];
      if(host==='youtube.com'||host==='youtube-nocookie.com'){
        if(path[1]==='watch')id=u.searchParams.get('v');
        else if(['embed','shorts','live','v'].includes(path[1]))id=path[2];
      }
      if(/^[\w-]{11}$/.test(id)){
        for(const size of ['maxresdefault','sddefault','hqdefault'])
          urls.push('https://i.ytimg.com/vi/'+id+'/'+size+'.jpg');
      }
    }catch{}
    return [...new Set(urls)];
  }
  function loadCover(src){
    return new Promise(resolve=>{
      const img=new Image();
      img.alt='';
      img.referrerPolicy='no-referrer';
      const finish=value=>{
        clearTimeout(timer);
        img.onload=img.onerror=null;
        resolve(value);
      };
      const timer=setTimeout(()=>finish(null),6500);
      img.onload=()=>finish(img.naturalWidth>=200&&img.naturalHeight>=90?img:null);
      img.onerror=()=>finish(null);
      img.src=src;
    });
  }
  const colors=new Map();
  async function coverAccent(image){
    let color=colors.get(image.src);
    if(!color){
      try{
        const sample=new Image();
        sample.crossOrigin='anonymous';sample.referrerPolicy='no-referrer';sample.src=image.src;
        await sample.decode();
        const canvas=document.createElement('canvas');
        canvas.width=40;canvas.height=24;
        const ctx=canvas.getContext('2d');
        ctx.drawImage(sample,0,0,40,24);
        const pixels=ctx.getImageData(0,0,40,24).data;
        const bins=Array(24).fill(0);
        for(let i=0;i<pixels.length;i+=4){
          const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
          const max=Math.max(r,g,b),delta=max-Math.min(r,g,b);
          if(delta<22||max<52||pixels[i+3]<128)continue;
          const h=max===r?(g-b)/delta:max===g?2+(b-r)/delta:4+(r-g)/delta;
          const j=Math.round((h+6)*4)%24;
          bins[j]+=delta*max;
        }
        const weights=bins.map((n,i)=>2*n+bins[(i+23)%24]+bins[(i+1)%24]);
        const peak=Math.max(...weights);
        if(peak)color='hsl('+weights.indexOf(peak)*15+' 83% 78%)';
      }catch{/* Some image hosts allow display only. */}
      color=color||'#c3a5ff';
      colors.set(image.src,color);
    }
    return color;
  }
  async function accent(image,token){
    const color=await coverAccent(image);
    if(token===bannerKey)document.body.style.setProperty('--level-accent',color);
  }
  function showCover(image){
    const cover=$('cover');
    if(cover.lastElementChild?.lastElementChild?.src===image.src)return;
    const frame=document.createElement('div'),backdrop=image.cloneNode();
    frame.className='coverFrame';
    backdrop.className='ambientCover';backdrop.alt='';backdrop.setAttribute('aria-hidden','true');
    frame.append(backdrop,image);
    const old=[...cover.children];
    cover.append(frame);
    accent(image,bannerKey);
    if(calm.matches){old.forEach(el=>el.remove());return}
    const fade=frame.animate([{opacity:0},{opacity:1}],{duration:620,easing:'ease-in-out'});
    fade.onfinish=()=>old.forEach(el=>el.remove());
  }
  async function drawCover(level,token,demon){
    const fallback=await resolveCover(level,demon,()=>token===bannerKey);
    if(token!==bannerKey)return;
    if(!fallback){$('cover').replaceChildren();document.body.style.removeProperty('--level-accent');return}
    showCover(fallback);
    $('hero').classList.add('loaded');
  }

  async function banner(level){
    const token=JSON.stringify([level.key,level.name,level.gdId,level.showcase,level.bannerUrl,level.difficulty,level.automatic,preferGDL(level)]);
    if(token===bannerKey&&Date.now()-lastBanner<1800000)return;
    const same=token===bannerKey;
    bannerKey=token;lastBanner=Date.now();
    const hero=$('hero'),rank=$('rank'),title=$('title');
    if(!same){
      hero.classList.remove('loaded');
      if(!calm.matches)hero.querySelector('.caption').animate([{opacity:0,transform:'translateY(9px)'},{opacity:1,transform:'none'}],{duration:400,easing:'ease-out'});
      rank.hidden=!level.difficulty;rank.textContent=level.difficulty||'';rank.removeAttribute('href');rank.title='';
      title.textContent=level.name;
      hero.querySelector('.showcaseLink')?.remove();
      document.title=level.name+' · GD tracker';
      if(level.showcase){
        try{
          const url=new URL(level.showcase);
          if(url.protocol==='https:'&&!url.username&&!url.password){
            const link=document.createElement('a');
            link.href=url.href;
            link.target='_blank';link.rel='noopener noreferrer';
            link.title='Смотреть шоукейс';
            link.textContent='▶ Смотреть шоукейс';
            link.className='showcaseLink';
            title.after(link);
          }
        }catch{}
      }
    }
    const demon=getDemon(level.gdId);
    drawCover(level,token,demon);
    const data=await demon;
    if(token!==bannerKey||!data)return;
    if(data.name&&level.key.startsWith('level:')){
      (title.querySelector('a')||title).textContent=data.name;
      const option=Array.from($('level').options).find(o=>o.value===level.key);
      if(option)option.textContent=data.name;
      document.title=data.name+' · GD tracker';
    }
    rank.textContent='#'+data.placement+' GDL';
    rank.href='https://demonlist.org/classic/'+data.placement;
    rank.title='Global Demonlist · '+data.name;
    rank.hidden=false;
  }

  function render(){
    renderStatus();
    const list=[...state.analysis.values()];
    const [page,id]=getRoute();
    const target=id?list.find(l=>encodeURIComponent(l.key)===id):state.analysis.get(current)||list[0];
    const home=!target||!['days','level'].includes(page);
    
    $('home').hidden=!home;
    $('picker').hidden=$('backHome').hidden=$('view').hidden=home;
    $('status').hidden=true;
    if(home){
      if(!state.snapshot){$('home').hidden=true;return}
      $('cover').replaceChildren();document.body.style.removeProperty('--level-accent');
      active=null;bannerKey='';showHome(list);return;
    }
    if(active?.key!==target.key){partPeriod=null;showShortParts=false}
    active=target;
    if($('runSearch').open)queryRuns();
    current=active.key;
    writeStorage('gd.level',current);
    switchTab(page==='level');
    $('level').replaceChildren(...list.map(l=>new Option(l.name,l.key,false,l===active)));
    $('view').classList.toggle('cleared',isComplete(active));
    showCompletion(active);
    banner(active);
    const allDays=[...active.days.values()];
    const regular=allDays.filter(countsDay);
    const shortCount=allDays.length-regular.length;
    const days=(showShort?allDays:regular).sort((a,b)=>b.dayKey.localeCompare(a.dayKey));
    const toggle=$('shortDays');
    toggle.hidden=!shortCount;
    toggle.title=(showShort?'Скрыть':'Показать')+' дни до '+minutes()+' мин включительно ('+shortCount+')';
    toggle.setAttribute('aria-label',toggle.title);
    toggle.setAttribute('aria-expanded',String(showShort));
    $('count').textContent=days.length;
    $('order').textContent=ascending?'Сначала старые ↑':'Сначала новые ↓';
    if(ascending)days.reverse();
    $('history').innerHTML=days.length?days.slice(0,showShort?days.length:limit).map(drawDay).join(''):'<p id="empty">'+(shortCount?'Во все дни плейтайм не превысил '+minutes()+' мин.':'Пока нет записей')+'</p>';
    $('more').hidden=showShort||days.length<=limit;
    $('history').querySelectorAll('details').forEach(el=>{
      const panel=el.querySelector('.fold');
      const content=panel.querySelector('.detail');
      if(el.open)details(el);
      el.querySelector('summary').onclick=e=>{
        e.preventDefault();
        const show=!el.open||el.classList.contains('closing');
        el.classList.toggle('closing',!show);
        if(show){
          el.open=true;
          // Measure the populated day, not the always-present empty .detail wrapper.
          if(!content.children.length)details(el);
        }
        slide(panel,show,()=>{el.open=show;el.classList.remove('closing')});
      };
      el.ontoggle=()=>{
        if(!el.isConnected)return;
        if(el.open){opened.add(el.dataset.day);if(!content.children.length)details(el)}
        else opened.delete(el.dataset.day);
      };
    });

  }
  function reset(){opened.clear();limit=12;render()}
  $('level').onchange=e=>{location.hash=prefix+(full?'/level/':'/days/')+encodeURIComponent(e.target.value)};
  $('shortDays').onclick=()=>{showShort=!showShort;render()};
  $('order').onclick=()=>{ascending=!ascending;reset()};
  $('more').onclick=()=>{limit+=12;render()};
  $('refresh').onclick=()=>{if(!active)updateTop(true);refresh(true)};
  const motion=()=>matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth';
  $('down').onclick=()=>$('results').scrollIntoView({behavior:motion()});
  if('IntersectionObserver' in window && motion()==='smooth'){
    const results=$('results');
    results.classList.add('waiting');
    const observer=new IntersectionObserver(([entry])=>{
      if(entry.isIntersecting){results.classList.remove('waiting');observer.disconnect()}
    },{rootMargin:'0px 0px -5% 0px'});
    observer.observe(results);
  }
  let lastDate=playerDate();
  function poll(){if(!active&&!document.hidden&&Date.now()-lastTop>=900000&&state.snapshot)showHome([...state.analysis.values()]);if(active&&!document.hidden&&state.autoRefresh)banner(active);if(!document.hidden&&lastDate!==playerDate()){lastDate=playerDate();render()}if(state.autoRefresh&&!document.hidden)refresh(false)}
  window.setInterval(poll,60000);
  window.addEventListener('online',poll);
  document.addEventListener('visibilitychange',poll);
  const sparks=document.createElement('div');
  sparks.className='sparks';sparks.setAttribute('aria-hidden','true');
  sparks.append(...dreamLights);
  for(let i=0;i<54;i++){
    const dot=document.createElement('i');
    dot.style.cssText='left:'+(i*37%99)+'%;top:'+(4+i*29%96)+'%;--size:'+(1+i%3)+'px;animation-duration:'+(8+i%9)+'s;animation-delay:-'+(i*7%13)+'s';
    sparks.append(dot);
  }
  document.body.prepend(sparks);
  const artwork=$('floaters');
  const allowDrift=matchMedia('(min-width:1180px) and (min-height:540px) and (pointer:fine) and (prefers-reduced-motion:no-preference)');
  let artFrame=0,artX=0,artY=0;
  function moveArtwork(x,y){
    artX=x;artY=y;
    if(artFrame)return;
    artFrame=requestAnimationFrame(()=>{
    artFrame=0;x=artX;y=artY;
    artwork.style.setProperty('--dx',x+'px');
    artwork.style.setProperty('--dy',y+'px');
    const px=innerWidth*(.5+x/12),py=innerHeight*(.5+y/14);
    for(const img of artwork.querySelectorAll('img')){
      const b=img.getBoundingClientRect(),dx=b.left+b.width/2-px,dy=b.top+b.height/2-py;
      const r=Math.max(1,Math.hypot(dx,dy)),push=24*Math.max(0,1-r/175)**2/r;
      img.style.translate=`${dx*push}px ${dy*push}px`;
    }
    });
  }
  window.addEventListener('pointermove',e=>{
    if(allowDrift.matches)moveArtwork((e.clientX/innerWidth-.5)*12,(e.clientY/innerHeight-.5)*14);
  },{passive:true});
  document.addEventListener('pointerleave',()=>moveArtwork(0,0));
  allowDrift.addEventListener('change',()=>moveArtwork(0,0));
  let scrolling=false;
  function artworkVisibility(){
    if(scrolling)return;
    scrolling=true;
    requestAnimationFrame(()=>{
      scrolling=false;
      updateDreamLight();
      artwork.classList.toggle('below',scrollY>innerHeight*.72);
      const h=$('hero').offsetHeight||innerHeight;
      const t=calm.matches?0:Math.min(1,Math.max(0,scrollY/h));
      $('cover').style.setProperty('--drop',Math.round(h*t*.17)+'px');
      $('cover').style.setProperty('--fade',1-.65*t*t*(3-2*t));
    });
  }
  window.addEventListener('scroll',artworkVisibility,{passive:true});
  window.addEventListener('resize',artworkVisibility);
  new ResizeObserver(artworkVisibility).observe(document.body);
  artworkVisibility();
  refresh(false);
})();


