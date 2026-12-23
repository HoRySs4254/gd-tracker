(()=>{
'use strict';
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

    const range = String(readStorage(LS.range, 'all'));
    if (range === 'all' || ['7', '30', '90'].includes(range)) state.dayRange = range;
    const sort = String(readStorage(LS.sort, 'progress'));
    if (['progress', 'end', 'start'].includes(sort)) state.sortBy = sort;
    const auto = readStorage(LS.auto, true);
    if (typeof auto === 'boolean') state.autoRefresh = auto;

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


  function applySnapshot(data,status){
    const map=new Map(data.levels.map(l=>[l.key,unpack(l)]));
    state.analysis=map; state.snapshot=data; state.receivedAt=status.receivedAt;
  }
  function unpack(raw) {
    const {key,name,totals}=raw;
    const days=new Map();
    for(const d of raw.days){
      const rows=d.rows.map(([startUnits,attempts,ends])=>{
        const endStats=ends.map(([endUnits,count])=>({endUnits,count,sourceKey:key,sourceName:name,ts:0,startedAt:null}));
        return {startUnits,attempts,endStats,bestEnd:endStats[0].endUnits,bestEndCount:endStats[0].count,
          sourceKey:key,sourceName:name,bestTs:0,bestStartedAt:null};
      });
      const day={...d,rows,firstTs:0,lastTs:0};
      finalizeBucket(day);
      days.set(day.dayKey,day);
    }
    computeRecordFromZero(days,totals.legacy);
    return {key,name,totals,days,gdId:raw.gdId,showcase:raw.showcase,bannerUrl:raw.bannerUrl};
  }
  async function refresh(force) {
    if (refreshing) return;
    refreshing = true;
    const wasLoaded = state.loadedOnce;
    const prevError = state.error;
    let changed = false;
    if (force) setBusy(true);
    try {
      const stamp=force?Date.now():Math.floor(Date.now()/60000);
      const url='https://raw.githubusercontent.com/HoRySs4254/gd-tracker/refs/heads/stats/public.json?v='+stamp;
      const response=await fetch(url,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(20000)});
      if(!response.ok)throw Error('GitHub '+response.status);
      const data=await response.json();
      if(data.format!==2||!Array.isArray(data.levels))throw Error('Формат данных');
      if(!state.snapshot||data.sentAt>state.snapshot.sentAt||(force&&data.sentAt===state.snapshot.sentAt)){
        applySnapshot(data,{hasData:true,levels:data.levels.length,receivedAt:data.sentAt});
        changed=true;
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
  const pct=u=>u==null||u<0?'—':(u>=UNITS*100?100:Math.min(99,Math.round(u/UNITS)))+'%';
  const copies=n=>n>1?' <em>×'+number(n)+'</em>':'';
  const run=(a,b,n)=>pct(a)+' – '+pct(b)+copies(n);
  let current=readStorage('gd.level',null), limit=12, ascending=false, active;
  const opened=new Set();
  function setBusy(b){$('refresh').disabled=b}
  function renderStatus(){
    $('status').textContent=state.receivedAt?formatDateTime(state.receivedAt):'Нет данных';
    $('error').hidden=!state.error;
    $('error').textContent='Не удалось обновить статистику. Попробуйте ещё раз.';
  }
  function chart(days){
    const points=days.slice().reverse().filter(d=>d.dayFromZeroUnits>=0);
    if(points.length<2)return '';
    const values=points.map(d=>d.dayFromZeroUnits/UNITS);
    const top=Math.max(...values),low=Math.min(...values);
    const coords=values.map((n,i)=>[i*144/(values.length-1),46-39*(n-low)/Math.max(1,top-low)]);
    const path='M'+coords.map(p=>p.join(',')).join(' L');
    return '<svg viewBox="0 0 148 55" role="img" aria-label="Результаты с нуля по дням"><title>Лучшие результаты с нуля по дням</title><defs><linearGradient id="fade" x2="0" y2="1"><stop stop-color="#b38aff" stop-opacity=".32"/><stop offset="1" stop-color="#b38aff" stop-opacity="0"/></linearGradient></defs><path d="'+path+' V55 H0Z" fill="url(#fade)"/><path d="'+path+'" stroke="#b995ff" fill="none" stroke-width="2.4" stroke-linejoin="round"/><circle cx="144" cy="'+coords.at(-1)[1]+'" r="3.3" fill="#dcc4ff"/></svg>';
  }
  function metric(label,value,extra=''){
    return '<div class="metric"><div><small>'+label+'</small><strong>'+value+'</strong></div>'+extra+'</div>';
  }
  function drawDay(d){
    const date=parseDayKey(d.dayKey),r=d.bestRow;
    const label=date.getDate()+' '+MONTHS_SHORT[date.getMonth()]+(date.getFullYear()===new Date().getFullYear()?'':" ’"+String(date.getFullYear()).slice(-2));
    const repeat=r?r.endStats.filter(e=>pct(e.endUnits)===pct(r.bestEnd)).reduce((n,e)=>n+e.count,0):0;
    const range=r?'<span>'+run(r.startUnits,r.bestEnd,repeat)+'</span><span class="rail"><i style="margin-left:'+r.startUnits/UNITS+'%;width:'+Math.max(0,(r.bestEnd-r.startUnits)/UNITS)+'%"></i></span>':'—';
    return '<details data-day="'+d.dayKey+'" '+(opened.has(d.dayKey)?'open':'')+'><summary class="row"><span class="date">'+label+'<small>'+WEEKDAYS_SHORT[date.getDay()]+'</small></span><span>'+number(d.attempts)+'</span><span>'+formatSpan(d.playtimeNs)+'</span><span class="zero">'+pct(d.dayFromZeroUnits)+'</span><span class="run">'+range+'</span></summary><div class="detail"></div></details>';
  }
  function details(el){
    const d=active.days.get(el.dataset.day);
    const box=el.querySelector('.detail');
    box.innerHTML='<p>С нуля '+pct(d.dayFromZeroUnits)+' · Рекорд к этому дню '+pct(d.recordFromZeroUnits)+' · Сессий '+d.sessions+' · Пауза '+formatSpan(d.pausedNs)+' · После смерти '+formatSpan(d.deadNs)+'</p>';
    if(!d.rows.length){box.innerHTML+='<small>Нет ранов с датой за этот день.</small>';return}
    box.innerHTML+='<div class="line"><b>Раны по позициям</b><div class="space"></div><select aria-label="Порядок ранов"><option value="progress">По прогрессу</option><option value="start">По старту</option><option value="end">По финишу</option></select></div><div class="items"></div>';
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
        const content='<b>'+pct(r.startUnits)+' – '+best.end+copies(best.count)+'</b><small>'+attemptsLabel(r.attempts)+'</small>';
        if(!stats.length)return '<div class="slot"><div class="result">'+content+'</div></div>';
        return '<div class="slot"><button type="button" class="result" aria-expanded="false">'+content+'</button><div class="ends" hidden><span>Ещё с '+pct(r.startUnits)+'</span>'+stats.map(e=>'<span>'+e.end+copies(e.count)+'</span>').join('')+'</div></div>';
      }).join('');
      area.querySelectorAll('button.result').forEach(btn=>btn.onclick=()=>{
        const extra=btn.nextElementSibling;
        extra.hidden=!extra.hidden;
        btn.setAttribute('aria-expanded',String(!extra.hidden));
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

  function streaks(days,today){
    const dates=days.filter(d=>d.playtimeNs>1800e9).map(d=>d.dayKey).sort();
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
  function overview(level){
    const t=level.totals, best=t.bestResult;
    const c=t.coverage||{steps:[],complete:false};
    const streak=streaks([...level.days.values()],playerDate());
    const title=!t.coverage?'Расчёт ранов пока недоступен':c.complete?'Закрыто за '+quantity(c.steps.length,'ран','рана','ранов'):'Ещё не закрыто';
    const covered=c.steps.at(-1)?.[1]||0;
    const lines=c.steps.map(([a,b])=>'<div class="segment"><span>'+run(a,b,1)+'</span><div><i style="left:'+a/UNITS+'%;width:'+(b-a)/UNITS+'%"></i></div></div>').join('');
    const stat=(label,value,note='')=>'<div><small>'+label+'</small><strong>'+value+'</strong>'+(note?'<small>'+note+'</small>':'')+'</div>';
    const track='<section class="track"><h2>'+title+'</h2>'+(t.coverage&&!c.complete?'<small>Без разрывов с нуля до '+pct(covered)+'</small>':'')+lines+'</section>';
    const stats=stat('Попытки',number(t.attempts),'За всё время')+stat('Плейтайм',formatSpan(t.playtimeNs),'За всё время')+
      stat('Лучший прогресс',best?run(best.startUnits,best.endUnits,1):'—','Самый длинный ран')+
      stat('Рекорд с 0%',pct(t.bestFromZeroUnits))+
      stat('Игровые дни',dayCount(streak.days),'Больше 30 мин за день')+
      stat('Подряд сейчас',dayCount(streak.current),'Лучшая серия · '+dayCount(streak.best));
    $('overall').innerHTML=track+'<div class="facts">'+stats+'</div>';
  }
  let full=location.hash==='#level';
  function switchTab(value){
    full=value;
    $('daily').hidden=full;
    $('overall').hidden=!full;
    $('period').hidden=full;
    $('dayTab').setAttribute('aria-selected',String(!full));
    $('levelTab').setAttribute('aria-selected',String(full));
    if(active&&full)overview(active);
  }
  function pickTab(value){
    history.replaceState(null,'',value?'#level':'#days');
    switchTab(value);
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
  window.addEventListener('hashchange',()=>switchTab(location.hash==='#level'));
  switchTab(full);

  const demonCache=new Map();
  let bannerKey='',lastBanner=0;
  async function getDemon(id){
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
  async function drawCover(level,token,demon){
    const sources=coverSources(level);
    for(const src of sources){
      const image=await loadCover(src);
      if(token!==bannerKey)return;
      if(image){
        $('cover').replaceChildren(image);
        $('hero').classList.add('loaded');
        return;
      }
    }
    const data=await demon;
    if(token!==bannerKey||!data)return;
    const fallback=await loadCover('https://thumbnails.demonlist.org/classic/'+data.id+'.webp');
    if(token!==bannerKey||!fallback)return;
    $('cover').replaceChildren(fallback);
    $('hero').classList.add('loaded');
  }

  async function banner(level){
    const token=JSON.stringify([level.key,level.name,level.gdId,level.showcase,level.bannerUrl]);
    if(token===bannerKey&&Date.now()-lastBanner<1800000)return;
    const same=token===bannerKey;
    bannerKey=token;lastBanner=Date.now();
    const hero=$('hero'),rank=$('rank'),title=$('title');
    if(!same){
      hero.classList.remove('loaded');
      rank.hidden=true;
      title.textContent=level.name;
      document.title=level.name+' · GD tracker';
      if(level.showcase){
        try{
          const url=new URL(level.showcase);
          if(url.protocol==='https:'&&!url.username&&!url.password){
            const link=document.createElement('a');
            link.href=url.href;
            link.target='_blank';link.rel='noopener noreferrer';
            link.title='Смотреть шоукейс';
            link.textContent=level.name;
            title.replaceChildren(link);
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
    $('view').hidden=!list.length;
    if(!list.length){if(!state.error)$('status').textContent='Нет опубликованных уровней';return}
    active=state.analysis.get(current)||list[0];
    current=active.key;
    if(full)overview(active);
    $('level').replaceChildren(...list.map(l=>new Option(l.name,l.key,false,l===active)));
    banner(active);
    const cutoff=state.dayRange==='all'?'':addDaysKey(dayKeyOfDate(new Date()),1-Number(state.dayRange));
    const days=[...active.days.values()].filter(d=>d.dayKey>=cutoff).sort((a,b)=>b.dayKey.localeCompare(a.dayKey));
    const sum=k=>days.reduce((acc,d)=>acc+d[k],0);
    const rec=days.reduce((a,d)=>Math.max(a,d.dayFromZeroUnits),-1);
    $('metrics').innerHTML=metric('Попытки',number(sum('attempts')))+metric('Плейтайм',formatSpan(sum('playtimeNs')))+metric('Лучший с 0%',pct(rec),chart(days));
    $('count').textContent=days.length;
    $('order').textContent=ascending?'Сначала старые ↑':'Сначала новые ↓';
    if(ascending)days.reverse();
    $('history').innerHTML=days.length?'<div class="row head"><span>Дата</span><span>Попытки</span><span>Плейтайм</span><span class="zero">С нуля</span><span>Лучший ран</span></div>'+days.slice(0,limit).map(drawDay).join(''):'<p id="empty">За этот период нет записей</p>';
    $('more').hidden=days.length<=limit;
    $('history').querySelectorAll('details').forEach(el=>{
      if(el.open)details(el);
      el.ontoggle=()=>{
        if(!el.isConnected)return;
        if(el.open){opened.add(el.dataset.day);if(!el.querySelector('.detail').children.length)details(el)}
        else opened.delete(el.dataset.day);
      };
    });
    const t=active.totals;
    $('stats').textContent='Всего попыток '+number(t.attempts)+' · С датой '+number(t.datedAttempts)+' · Рекорд с 0% '+pct(t.bestFromZeroUnits);
  }
  function reset(){opened.clear();limit=12;render()}
  $('level').onchange=e=>{current=e.target.value;writeStorage('gd.level',current);reset()};
  $('period').value=state.dayRange;
  $('period').onchange=e=>{state.dayRange=e.target.value;writeStorage(LS.range,state.dayRange);reset()};
  $('order').onclick=()=>{ascending=!ascending;reset()};
  $('more').onclick=()=>{limit+=12;render()};
  $('settings').onclick=()=>$('dialog').showModal();
  $('close').onclick=()=>$('dialog').close();
  $('refresh').onclick=()=>refresh(true);
  $('auto').checked=state.autoRefresh;
  $('auto').onchange=e=>{state.autoRefresh=e.target.checked;writeStorage(LS.auto,state.autoRefresh);if(state.autoRefresh)refresh(true)};
  function poll(){if(active&&!document.hidden&&state.autoRefresh)banner(active);if(full&&active&&!document.hidden)overview(active);if(state.autoRefresh&&!document.hidden)refresh(false)}
  window.setInterval(poll,60000);
  document.addEventListener('visibilitychange',poll);
  refresh(false);
})();


