/* GD tracker — локальный дашборд статистики Death Tracker.
 * Данные приходят снимком из файла: { version, source, sentAt, levels: [...] }.
 * Вся агрегация выполняется в браузере, даты — в локальном часовом поясе пользователя. */
(() => {
  'use strict';

  const UNITS = 1e6; // 1% = 1 000 000 units в Death Tracker v3
  const TOP_ROWS = 8;
  const TOP_SUB_RUNS = 5; // сколько следующих лучших ранов показывать по клику на строку
  const MAX_END_STATS = TOP_SUB_RUNS + 1; // лучший ран + запас для топ-5 остальных
  const POLL_MS = 10000;
  const LS = {
    levels: 'dtws.selectedLevels.v1',
    range: 'dtws.dayRange.v1',
    sort: 'dtws.sortBy.v1',
    auto: 'dtws.autoRefresh.v1',
    groups: 'dtws.localGroups.v1',
    hiddenGroups: 'dtws.hiddenModGroups.v1',
  };

  const state = {
    snapshot: null,
    status: null,
    receivedAt: null,
    knownLevels: [],
    analysis: new Map(),
    modGroups: [],
    groups: [],
    groupAnalyses: new Map(),
    localGroups: [],
    hiddenGroupIds: new Set(),
    selectedLevels: new Set(),
    expanded: new Set(),
    expandedRuns: new Set(),
    groupEditor: null,
    dayRange: 'all',
    sortBy: 'progress',
    autoRefresh: true,
    error: null,
    loadedOnce: false,
  };
  let refreshing = false;

  // ---------------------------------------------------------------- storage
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

  function loadPrefs() {
    const range = String(readStorage(LS.range, 'all'));
    if (range === 'all' || ['7', '30', '90'].includes(range)) state.dayRange = range;
    const sort = String(readStorage(LS.sort, 'progress'));
    if (['progress', 'end', 'start', 'time'].includes(sort)) state.sortBy = sort;
    const auto = readStorage(LS.auto, true);
    if (typeof auto === 'boolean') state.autoRefresh = auto;

    const localGroups = readStorage(LS.groups, []);
    if (Array.isArray(localGroups)) {
      state.localGroups = localGroups
        .filter((g) => g && typeof g === 'object')
        .map((g) => ({
          name: String(g.name == null ? '' : g.name).trim(),
          keys: Array.isArray(g.keys) ? Array.from(new Set(g.keys.map(String))) : [],
        }))
        .filter((g) => g.name && g.keys.length >= 2);
    }
    const hidden = readStorage(LS.hiddenGroups, []);
    if (Array.isArray(hidden)) {
      state.hiddenGroupIds = new Set(hidden.map(String));
    }
  }

  // ---------------------------------------------------------------- format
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

  function formatRunDuration(sec) {
    if (sec == null || !Number.isFinite(sec) || sec < 0) return '—';
    const total = Math.round(sec);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return `${h}:${pad2(m)}:${pad2(s)}`;
    return `${m}:${pad2(s)}`;
  }

  function formatBytes(bytes) {
    const n = toNum(bytes);
    if (n < 1024) return `${n} Б`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} КБ`;
    return `${(n / (1024 * 1024)).toFixed(2)} МБ`;
  }

  function formatPctValue(v) {
    if (!Number.isFinite(v)) return '—';
    const abs = Math.abs(v);
    let digits = 3;
    if (abs !== 0 && abs < 0.1) digits = 4;
    if (abs !== 0 && abs < 0.001) digits = 6;
    let s = v.toFixed(digits);
    if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s;
  }

  function pctFromUnits(units) {
    return formatPctValue(toNum(units) / UNITS);
  }

  function hueForKey(key) {
    let h = 0;
    for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) % 360;
    return 252 + h % 36;
  }

  function bestRunHtml(best) {
    if (!best) return '<span class="muted">—</span>';
    const start = pctFromUnits(best.startUnits);
    const end = pctFromUnits(best.endUnits);
    const progress = pctFromUnits(Math.max(0, best.progressUnits));
    return `<span class="best-run"><strong>${start}% → ${end}%</strong><span class="best-progress">+${progress}%</span></span>`;
  }

  // ---------------------------------------------------------------- parsing
  // Death Tracker v3 хранит карты как { entries: [...] }, старые уровни — как
  // объект { "endPercent": count } / { "start-end": count } (целые проценты).
  function normalizeDeaths(raw) {
    const result = { entries: [], legacy: false };
    if (!raw || typeof raw !== 'object') return result;
    if (Array.isArray(raw.entries)) {
      for (const e of raw.entries) {
        if (!e || typeof e !== 'object') continue;
        result.entries.push({
          endUnits: toNum(e.endUnits),
          deaths: toNum(e.deaths),
          occurrences: Array.isArray(e.occurrences) ? e.occurrences : [],
        });
      }
      return result;
    }
    result.legacy = true;
    for (const [k, v] of Object.entries(raw)) {
      const count = toNum(v);
      const percent = Number(k);
      if (count <= 0 || !Number.isFinite(percent)) continue;
      result.entries.push({ endUnits: Math.round(percent * UNITS), deaths: count, occurrences: [] });
    }
    return result;
  }

  function normalizeRuns(raw) {
    const result = { entries: [], legacy: false };
    if (!raw || typeof raw !== 'object') return result;
    if (Array.isArray(raw.entries)) {
      for (const e of raw.entries) {
        if (!e || typeof e !== 'object') continue;
        result.entries.push({
          startUnits: toNum(e.startUnits),
          endUnits: toNum(e.endUnits),
          deaths: toNum(e.deaths),
          occurrences: Array.isArray(e.occurrences) ? e.occurrences : [],
        });
      }
      return result;
    }
    result.legacy = true;
    for (const [k, v] of Object.entries(raw)) {
      const count = toNum(v);
      const m = /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(k);
      if (count <= 0 || !m) continue;
      result.entries.push({
        startUnits: Math.round(Number(m[1]) * UNITS),
        endUnits: Math.round(Number(m[2]) * UNITS),
        deaths: count,
        occurrences: [],
      });
    }
    return result;
  }

  function playtimeParts(obj) {
    const readPair = (v) => {
      if (!v || typeof v !== 'object') return 0;
      return toNum(v.playtimeF0 != null ? v.playtimeF0 : v.playtime_f0)
        + toNum(v.playtimeRuns != null ? v.playtimeRuns : v.playtime_runs);
    };
    if (!obj || typeof obj !== 'object') return { general: 0, paused: 0, dead: 0 };
    return {
      general: readPair(obj.playtimeGeneral),
      paused: readPair(obj.playtimePaused),
      dead: readPair(obj.playtimeDead),
    };
  }

  // ---------------------------------------------------------------- analysis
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

  function entryHasRealAttempt(occurrences) {
    if (!Array.isArray(occurrences) || occurrences.length === 0) return true;
    return occurrences.some((occ) => occ && typeof occ === 'object' && !occ.cheated);
  }

  // Топ результатов (по концу рана) для одной стартовой позиции за день.
  // Держим не больше MAX_END_STATS различных концов: лучший + до TOP_SUB_RUNS следующих.
  function addEndStat(stats, endUnits, ts, startedAt, sourceKey, sourceName) {
    for (const s of stats) {
      if (s.endUnits === endUnits) {
        s.count += 1;
        return;
      }
    }
    const entry = { endUnits, count: 1, ts, startedAt, sourceKey, sourceName };
    if (stats.length < MAX_END_STATS) {
      stats.push(entry);
      stats.sort((a, b) => b.endUnits - a.endUnits);
    } else if (endUnits > stats[stats.length - 1].endUnits) {
      stats[stats.length - 1] = entry;
      stats.sort((a, b) => b.endUnits - a.endUnits);
    }
  }

  function mergeEndStat(stats, stat) {
    for (const s of stats) {
      if (s.endUnits === stat.endUnits) {
        s.count += stat.count;
        return;
      }
    }
    const entry = Object.assign({}, stat);
    if (stats.length < MAX_END_STATS) {
      stats.push(entry);
      stats.sort((a, b) => b.endUnits - a.endUnits);
    } else if (stat.endUnits > stats[stats.length - 1].endUnits) {
      stats[stats.length - 1] = entry;
      stats.sort((a, b) => b.endUnits - a.endUnits);
    }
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

  function analyzeLevel(raw) {
    const key = String(raw.key == null ? '' : raw.key);
    const metadata = raw.metadata && typeof raw.metadata === 'object' ? raw.metadata : {};
    let name = String(raw.name || metadata.levelName || key).trim() || key;
    const general = raw.general && typeof raw.general === 'object' ? raw.general : {};
    const deaths = normalizeDeaths(general.deaths);
    const runs = normalizeRuns(general.runs);
    const newBests = (Array.isArray(general.newBests) ? general.newBests : [])
      .map(toNum)
      .filter((v) => v > 0);

    const totals = {
      attempts: 0,
      fromZeroAttempts: 0,
      startedAttempts: 0,
      datedAttempts: 0,
      bestResult: null,
      bestFromZeroUnits: -1,
      playtimeNs: 0,
      pausedNs: 0,
      deadNs: 0,
      sessions: 0,
      cheatedSkipped: 0,
      legacy: deaths.legacy || runs.legacy,
    };

    const considerBest = (startUnits, endUnits) => {
      const candidate = {
        startUnits,
        endUnits,
        progressUnits: Math.max(0, endUnits - startUnits),
      };
      if (isBetterBest(candidate, totals.bestResult)) totals.bestResult = candidate;
      if (startUnits === 0 && endUnits > totals.bestFromZeroUnits) {
        totals.bestFromZeroUnits = endUnits;
      }
    };

    for (const e of deaths.entries) {
      totals.attempts += e.deaths;
      totals.fromZeroAttempts += e.deaths;
      if (entryHasRealAttempt(e.occurrences)) considerBest(0, e.endUnits);
    }
    for (const e of runs.entries) {
      totals.attempts += e.deaths;
      totals.startedAttempts += e.deaths;
      if (entryHasRealAttempt(e.occurrences)) considerBest(e.startUnits, e.endUnits);
    }
    for (const b of newBests) {
      considerBest(0, Math.round(b * UNITS));
    }
    const generalPlaytime = playtimeParts(general);
    totals.playtimeNs = generalPlaytime.general;
    totals.pausedNs = generalPlaytime.paused;
    totals.deadNs = generalPlaytime.dead;

    // days: Map<dayKey, bucket>
    // bucket.starts: Map<startUnits, row> — лучшая попытка с этой стартовой позиции за день.
    const days = new Map();
    const ensureDay = (dayKey) => {
      let bucket = days.get(dayKey);
      if (!bucket) {
        bucket = {
          dayKey,
          attempts: 0,
          fromZeroAttempts: 0,
          starts: new Map(),
          playtimeNs: 0,
          pausedNs: 0,
          deadNs: 0,
          sessions: 0,
          newBests: new Set(),
          firstTs: 0,
          lastTs: 0,
        };
        days.set(dayKey, bucket);
      }
      return bucket;
    };

    const addAttempt = (bucket, startUnits, endUnits, ts, startedAt) => {
      bucket.attempts += 1;
      totals.datedAttempts += 1;
      if (!bucket.firstTs || ts < bucket.firstTs) bucket.firstTs = ts;
      if (ts > bucket.lastTs) bucket.lastTs = ts;
      if (startUnits === 0) bucket.fromZeroAttempts += 1;

      let row = bucket.starts.get(startUnits);
      if (!row) {
        row = {
          startUnits,
          bestEnd: -1,
          bestEndCount: 0,
          bestTs: 0,
          bestStartedAt: null,
          attempts: 0,
          endStats: [],
          sourceKey: key,
          sourceName: name,
        };
        bucket.starts.set(startUnits, row);
      }
      row.attempts += 1;
      addEndStat(row.endStats, endUnits, ts, startedAt, key, name);
      if (endUnits > row.bestEnd) {
        row.bestEnd = endUnits;
        row.bestEndCount = 1;
        row.bestTs = ts;
        row.bestStartedAt = startedAt;
      } else if (endUnits === row.bestEnd) {
        row.bestEndCount += 1;
      }
    };

    // Смерти с 0% (deaths.entries): вхождение содержит только runEndTimestamp.
    for (const e of deaths.entries) {
      for (const occ of e.occurrences) {
        if (!occ || typeof occ !== 'object') continue;
        if (occ.cheated) {
          totals.cheatedSkipped += 1;
          continue;
        }
        const endTs = toNum(occ.runEndTimestamp != null ? occ.runEndTimestamp : occ.runStartTimestamp);
        if (endTs <= 0) continue;
        addAttempt(ensureDay(dayKeyOf(endTs)), 0, e.endUnits, endTs, null);
      }
    }

    // Раны с явной стартовой позиции (runs.entries): есть начало и конец рана.
    for (const e of runs.entries) {
      for (const occ of e.occurrences) {
        if (!occ || typeof occ !== 'object') continue;
        if (occ.cheated) {
          totals.cheatedSkipped += 1;
          continue;
        }
        const endTs = toNum(occ.runEndTimestamp != null ? occ.runEndTimestamp : occ.runStartTimestamp);
        if (endTs <= 0) continue;
        const startRaw = toNum(occ.runStartTimestamp);
        const startedAt = startRaw > 0 ? startRaw : null;
        // День рана определяется по завершению (fallback — по началу).
        addAttempt(ensureDay(dayKeyOf(endTs)), e.startUnits, e.endUnits, endTs, startedAt);
      }
    }

    // Сессии: время игры и новые рекорды относим к дню начала сессии,
    // даже если сессия перешла через полночь.
    const sessions = Array.isArray(raw.sessions) ? raw.sessions : [];
    for (const s of sessions) {
      if (!s || typeof s !== 'object') continue;
      const started = toNum(s.sessionStartDate);
      if (started <= 0) continue; // legacy/неизвестное время сессии
      const data = s.data && typeof s.data === 'object' ? s.data : {};
      const bucket = ensureDay(dayKeyOf(started));
      const pt = playtimeParts(data);
      bucket.playtimeNs += pt.general;
      bucket.pausedNs += pt.paused;
      bucket.deadNs += pt.dead;
      bucket.sessions += 1;
      totals.sessions += 1;
      if (Array.isArray(data.newBests)) {
        for (const v of data.newBests) {
          const num = toNum(v);
          if (num > 0) bucket.newBests.add(Math.round(num * UNITS));
        }
      }
    }

    for (const bucket of days.values()) {
      finalizeBucket(bucket);
    }
    computeRecordFromZero(days, totals.legacy);

    totals.daysWithData = days.size;
    return { key, name, metadata, general, totals, days };
  }

  function mergeAnalyses(id, name, members, source) {
    const totals = {
      attempts: 0,
      fromZeroAttempts: 0,
      startedAttempts: 0,
      datedAttempts: 0,
      bestResult: null,
      bestFromZeroUnits: -1,
      playtimeNs: 0,
      pausedNs: 0,
      deadNs: 0,
      sessions: 0,
      cheatedSkipped: 0,
      legacy: members.every((m) => m.totals.legacy),
    };
    const days = new Map();

    for (const member of members) {
      const mt = member.totals;
      totals.attempts += mt.attempts;
      totals.fromZeroAttempts += mt.fromZeroAttempts;
      totals.startedAttempts += mt.startedAttempts;
      totals.datedAttempts += mt.datedAttempts;
      totals.playtimeNs += mt.playtimeNs;
      totals.pausedNs += mt.pausedNs;
      totals.deadNs += mt.deadNs;
      totals.sessions += mt.sessions;
      totals.cheatedSkipped += mt.cheatedSkipped;
      if (isBetterBest(mt.bestResult, totals.bestResult)) {
        totals.bestResult = mt.bestResult;
      }
      if (mt.bestFromZeroUnits > totals.bestFromZeroUnits) {
        totals.bestFromZeroUnits = mt.bestFromZeroUnits;
      }

      for (const [dayKey, srcBucket] of member.days) {
        let bucket = days.get(dayKey);
        if (!bucket) {
          bucket = {
            dayKey,
            attempts: 0,
            fromZeroAttempts: 0,
            starts: new Map(),
            playtimeNs: 0,
            pausedNs: 0,
            deadNs: 0,
            sessions: 0,
            newBests: new Set(),
            firstTs: 0,
            lastTs: 0,
          };
          days.set(dayKey, bucket);
        }
        bucket.attempts += srcBucket.attempts;
        bucket.fromZeroAttempts += srcBucket.fromZeroAttempts;
        bucket.playtimeNs += srcBucket.playtimeNs;
        bucket.pausedNs += srcBucket.pausedNs;
        bucket.deadNs += srcBucket.deadNs;
        bucket.sessions += srcBucket.sessions;
        if (srcBucket.firstTs && (!bucket.firstTs || srcBucket.firstTs < bucket.firstTs)) {
          bucket.firstTs = srcBucket.firstTs;
        }
        if (srcBucket.lastTs > bucket.lastTs) bucket.lastTs = srcBucket.lastTs;
        for (const u of srcBucket.newBestList || []) bucket.newBests.add(u);

        for (const row of srcBucket.rows || []) {
          const existing = bucket.starts.get(row.startUnits);
          if (!existing) {
            const copy = Object.assign({ bestEndCount: 1 }, row);
            copy.endStats = (row.endStats || []).map((s) => Object.assign({}, s));
            if (!copy.endStats.length) {
              copy.endStats = [{
                endUnits: copy.bestEnd,
                count: copy.bestEndCount,
                ts: copy.bestTs,
                startedAt: copy.bestStartedAt,
                sourceKey: copy.sourceKey,
                sourceName: copy.sourceName,
              }];
            }
            bucket.starts.set(row.startUnits, copy);
            continue;
          }
          existing.attempts += row.attempts;
          if (!Array.isArray(existing.endStats)) existing.endStats = [];
          for (const stat of row.endStats || []) mergeEndStat(existing.endStats, stat);
          const rowCount = row.bestEndCount > 0 ? row.bestEndCount : 1;
          if (row.bestEnd > existing.bestEnd) {
            existing.bestEnd = row.bestEnd;
            existing.bestEndCount = rowCount;
            existing.bestTs = row.bestTs;
            existing.bestStartedAt = row.bestStartedAt;
            existing.sourceKey = row.sourceKey;
            existing.sourceName = row.sourceName;
          } else if (row.bestEnd === existing.bestEnd) {
            existing.bestEndCount = (existing.bestEndCount > 0 ? existing.bestEndCount : 1) + rowCount;
          }
        }
      }
    }

    for (const bucket of days.values()) {
      finalizeBucket(bucket);
    }
    computeRecordFromZero(days, totals.legacy);

    totals.daysWithData = days.size;
    return {
      key: id,
      name,
      metadata: {},
      general: {},
      isGroup: true,
      groupSource: source,
      memberKeys: members.map((m) => m.key),
      memberNames: members.map((m) => m.name),
      totals,
      days,
    };
  }

  // ---------------------------------------------------------------- data flow
  const els = {};

  function groupIdForKeys(keys) {
    return 'group:' + Array.from(new Set(keys)).sort().join('+');
  }

  function parseModGroups(rawGroups, analysisMap) {
    const result = [];
    if (!Array.isArray(rawGroups)) return result;
    const seen = new Set();
    for (const raw of rawGroups) {
      if (!raw || typeof raw !== 'object') continue;
      const keys = [];
      if (Array.isArray(raw.keys)) {
        for (const k of raw.keys) {
          const key = String(k);
          if (analysisMap.has(key) && !keys.includes(key)) keys.push(key);
        }
      }
      if (keys.length < 2) continue;
      const id = groupIdForKeys(keys);
      if (seen.has(id)) continue;
      seen.add(id);
      const name = String(raw.name == null ? '' : raw.name).trim() || `Набор ${result.length + 1}`;
      result.push({ id, name, keys, source: 'mod' });
    }
    return result;
  }

  function rebuildGroups() {
    const groupMap = new Map();
    for (const g of state.modGroups) {
      if (state.hiddenGroupIds.has(g.id)) continue;
      groupMap.set(g.id, Object.assign({}, g, { source: 'mod' }));
    }
    for (const lg of state.localGroups) {
      const keys = [];
      for (const k of lg.keys) {
        if (state.analysis.has(k) && !keys.includes(k)) keys.push(k);
      }
      if (keys.length < 2 || !lg.name) continue;
      const id = groupIdForKeys(keys);
      groupMap.set(id, { id, name: lg.name, keys, source: 'local' });
    }

    state.groupAnalyses = new Map();
    const groups = [];
    for (const g of groupMap.values()) {
      const members = g.keys.map((k) => state.analysis.get(k)).filter(Boolean);
      if (members.length < 2) continue;
      const merged = mergeAnalyses(g.id, g.name, members, g.source);
      state.groupAnalyses.set(g.id, merged);
      groups.push(g);
    }
    state.groups = groups;
  }

  function normalizeSelection() {
    const valid = new Set(state.knownLevels);
    for (const g of state.groups) valid.add(g.id);
    const next = new Set();
    for (const key of state.selectedLevels) {
      if (valid.has(key)) next.add(key);
    }

    // Группа и её участники не могут быть выбраны одновременно (иначе статистика
    // задвоится). Если выбраны пересекающиеся группы, остаётся первая.
    const acceptedGroups = [];
    for (const g of state.groups) {
      if (!next.has(g.id)) continue;
      if (acceptedGroups.some((other) => other.keys.some((k) => g.keys.includes(k)))) {
        next.delete(g.id);
        continue;
      }
      acceptedGroups.push(g);
    }
    for (const g of acceptedGroups) {
      for (const k of g.keys) next.delete(k);
    }
    state.selectedLevels = next;
  }

  function saveGroupsPrefs() {
    writeStorage(LS.groups, state.localGroups.map((g) => ({ name: g.name, keys: g.keys })));
    writeStorage(LS.hiddenGroups, Array.from(state.hiddenGroupIds));
  }

  function saveSelection() {
    writeStorage(LS.levels, Array.from(state.selectedLevels));
  }

  function applySnapshot(snapshot, status) {
    state.snapshot = snapshot || {};
    state.status = status || null;
    state.receivedAt = status ? status.receivedAt : null;

    const levels = Array.isArray(state.snapshot.levels) ? state.snapshot.levels : [];
    state.analysis = new Map();
    const known = [];
    levels.forEach((raw, idx) => {
      if (!raw || typeof raw !== 'object') return;
      const fallbackKey = `level-${idx}`;
      const key = String(raw.key == null || raw.key === '' ? fallbackKey : raw.key);
      try {
        const analyzed = analyzeLevel(Object.assign({}, raw, { key }));
        state.analysis.set(key, analyzed);
        known.push(key);
      } catch (err) {
        console.error('GD tracker: не удалось разобрать уровень', key, err);
      }
    });
    state.knownLevels = known;
    state.modGroups = parseModGroups(state.snapshot.groups, state.analysis);
    rebuildGroups();

    const knownEntities = new Set(known);
    for (const g of state.groups) knownEntities.add(g.id);

    const saved = readStorage(LS.levels, null);
    if (Array.isArray(saved)) {
      state.selectedLevels = new Set(saved.map(String).filter((k) => knownEntities.has(k)));
    } else {
      // По умолчанию выбираем сведённые наборы (если они заданы) и остальные уровни.
      const inGroup = new Set();
      for (const g of state.groups) for (const k of g.keys) inGroup.add(k);
      state.selectedLevels = new Set();
      for (const g of state.groups) state.selectedLevels.add(g.id);
      for (const k of known) if (!inGroup.has(k)) state.selectedLevels.add(k);
    }
    normalizeSelection();

    state.expanded = new Set(Array.from(state.expanded).filter((id) => {
      const split = id.indexOf('|');
      return split > 0 && knownEntities.has(id.slice(split + 1));
    }));

    // Раскрытые строки ранов: формат "dayKey|levelKey|startUnits".
    const validRunLevels = new Set(known);
    for (const g of state.groups) validRunLevels.add(g.id);
    state.expandedRuns = new Set(Array.from(state.expandedRuns).filter((id) => {
      const first = id.indexOf('|');
      const second = id.indexOf('|', first + 1);
      if (first < 0 || second < 0) return false;
      return validRunLevels.has(id.slice(first + 1, second));
    }));
  }

  let localFile;
  async function remember(handle) {
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open('gd-tracker-files',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('files');
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>{
        const db=req.result;
        const tx=db.transaction('files',handle?'readwrite':'readonly');
        const store=tx.objectStore('files');
        const op=handle?store.put(handle,'stats'):store.get('stats');
        tx.oncomplete=()=>{db.close();resolve(op.result)};
        tx.onabort=()=>{db.close();reject(tx.error)};
      };
    });
  }
  async function refresh(force) {
    if (refreshing) return;
    refreshing = true;
    const wasLoaded = state.loadedOnce;
    const prevError = state.error;
    let changed = false;
    if (force) setBusy(true);
    try {
      {
        if(!localFile){
          applySnapshot({levels:[]},{hasData:false});
        } else {
          const file = localFile.getFile ? await localFile.getFile() : localFile;
          if(force || state.fileStamp!==file.lastModified){
            const data=JSON.parse(await file.text());
            if(!Array.isArray(data?.levels)) throw Error('Выберите snapshot.json');
            applySnapshot(data,{hasData:true,levels:data.levels.length,receivedAt:Math.floor(file.lastModified/1000)});
            state.fileStamp=file.lastModified;
          }
        }
        changed=force || !wasLoaded || state.fileStamp!==state.lastRenderedStamp; state.lastRenderedStamp=state.fileStamp; state.error=null; return;
      }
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

  function setBusy(busy) {
    const btn = els.refreshBtn;
    if (!btn) return;
    btn.disabled = busy;
    btn.classList.toggle('is-busy', busy);
    btn.textContent = busy ? 'Обновляю…' : 'Обновить';
  }

  // ---------------------------------------------------------------- rendering
  function plural(n, one, few, many) {
    const a = Math.abs(n) % 100;
    const b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  }

  function compareRows(sortBy) {
    return (a, b) => {
      const pa = a.bestEnd - a.startUnits;
      const pb = b.bestEnd - b.startUnits;
      if (sortBy === 'end') {
        if (b.bestEnd !== a.bestEnd) return b.bestEnd - a.bestEnd;
        if (pb !== pa) return pb - pa;
      } else if (sortBy === 'start') {
        if (a.startUnits !== b.startUnits) return a.startUnits - b.startUnits;
        if (pb !== pa) return pb - pa;
      } else if (sortBy === 'time') {
        if (b.bestTs !== a.bestTs) return b.bestTs - a.bestTs;
        if (pb !== pa) return pb - pa;
      } else {
        if (pb !== pa) return pb - pa;
        if (b.bestEnd !== a.bestEnd) return b.bestEnd - a.bestEnd;
      }
      return a.startUnits - b.startUnits;
    };
  }

  function renderStatus() {
    const el = els.syncStatus;
    if (!el) return;
    el.classList.remove('is-error', 'is-ok');
    if (state.error) {
      el.textContent = state.snapshot
        ? 'Файл недоступен — показаны последние загруженные данные'
        : 'Файл недоступен';
      el.classList.add('is-error');
      return;
    }
    const st = state.status;
    if (!state.snapshot) {
      el.textContent = 'Загрузка данных…';
      return;
    }
    if (!st || !st.hasData) {
      el.textContent='Выберите snapshot.json';
      return;
    }
    const parts = [];
    if (st.receivedAt) parts.push('Обновлено ' + formatDateTime(st.receivedAt));
    if (st.levels != null) parts.push(`${nf.format(toNum(st.levels))} ур.`);
    if (st.bytes) parts.push(formatBytes(st.bytes));
    if (st.source) parts.push('источник: ' + st.source);
    el.textContent = parts.join(' · ');
    el.classList.add('is-ok');
  }

  function render() {
    renderStatus();
    const hasLevels = state.analysis.size > 0;
    els.loading.hidden = state.loadedOnce;
    els.errorBanner.hidden = !state.error;
    if (state.error) {
      els.errorBanner.textContent = hasLevels
        ? `Не удалось обновить файл (${state.error}). Показаны последние загруженные данные.`
        : `Не удалось прочитать файл (${state.error}). Выберите snapshot.json заново.`;
    }
    if (!state.loadedOnce) {
      els.empty.hidden = true;
      els.dashboard.hidden = true;
      return;
    }
    els.empty.hidden = hasLevels;
    els.dashboard.hidden = !hasLevels;
    if (hasLevels) renderDashboard();
  }

  function summaryCard(label, value, sub) {
    return `<div class="summary-card">
      <div class="summary-label">${esc(label)}</div>
      <div class="summary-value">${value}</div>
      <div class="summary-sub">${sub}</div>
    </div>`;
  }

  function renderSummary(selected, daysAll, daysShown) {
    let periodAttempts = 0;
    let periodPlay = 0;
    let periodFromZero = -1;
    for (const dk of daysShown) {
      for (const a of selected) {
        const b = a.days.get(dk);
        if (!b) continue;
        periodAttempts += b.attempts;
        periodPlay += b.playtimeNs;
        if (b.fromZeroBestUnits > periodFromZero) periodFromZero = b.fromZeroBestUnits;
      }
    }
    let totalAttempts = 0;
    let totalPlay = 0;
    let totalDated = 0;
    let bestOverall = null;
    let bestFromZero = -1;
    for (const a of selected) {
      totalAttempts += a.totals.attempts;
      totalPlay += a.totals.playtimeNs;
      totalDated += a.totals.datedAttempts;
      if (a.totals.bestFromZeroUnits > bestFromZero) bestFromZero = a.totals.bestFromZeroUnits;
      if (isBetterBest(a.totals.bestResult, bestOverall)) bestOverall = a.totals.bestResult;
    }
    const cards = [
      summaryCard(
        'Выбрано уровней',
        nf.format(selected.length),
        selected.length
          ? `дней: ${nf.format(daysShown.length)} из ${nf.format(daysAll.length)}`
          : 'выберите уровни в фильтре'
      ),
      summaryCard(
        'Попыток за период',
        nf.format(periodAttempts),
        `всего по выборке: ${nf.format(totalAttempts)} · с датой: ${nf.format(totalDated)}`
      ),
      summaryCard(
        'Время в игре за период',
        formatSpan(periodPlay),
        `всего по выборке: ${formatSpan(totalPlay)}`
      ),
      summaryCard(
        'Лучший с 0% за период',
        periodFromZero >= 0 ? pctFromUnits(periodFromZero) + '%' : '—',
        bestFromZero >= 0
          ? `за всё время: ${pctFromUnits(bestFromZero)}% · среди выбранных`
          : 'за этот период попыток с 0% нет'
      ),
      summaryCard(
        'Лучший результат',
        bestOverall ? `${pctFromUnits(bestOverall.startUnits)}% → ${pctFromUnits(bestOverall.endUnits)}%` : '—',
        bestOverall
          ? `прогресс +${pctFromUnits(bestOverall.progressUnits)}% · за всё время, среди выбранных`
          : 'за всё время, среди выбранных'
      ),
    ];
    els.summary.innerHTML = cards.join('');
  }

  function renderLevelTotals(selected) {
    if (!selected.length) {
      els.levelTotals.innerHTML = '<p class="muted table-empty">Уровни не выбраны.</p>';
      return;
    }
    const rows = selected.map((a) => {
      const t = a.totals;
      const isGroup = !!a.isGroup;
      const legacyBadge = t.legacy
        ? '<span class="badge badge-warn" title="Death Tracker хранит этот уровень в старом формате — без временных меток попыток. Разбивка по дням доступна только по сессиям (время игры).">старый формат</span>'
        : '';
      const keyCell = isGroup
        ? `<span class="badge badge-key badge-keys-multi" title="${esc(a.memberKeys.join(', '))}">${esc(a.memberKeys.join(' + '))}</span>`
        : `<span class="badge badge-key">${esc(a.key)}</span>`;
      const nameCell = isGroup
        ? `<span class="level-name-cell">${esc(a.name)}</span><div class="cell-sub muted">${esc(a.memberNames.join(' + '))}</div>`
        : `<span class="level-name-cell">${esc(a.name)}</span>`;
      return `<tr class="${isGroup ? 'is-group-row' : ''}">
        <td><span class="level-dot" style="--level-color:hsl(${hueForKey(a.key)} 85% 66%)"></span>${nameCell}</td>
        <td>${keyCell}</td>
        <td class="num best-cell">${bestRunHtml(t.bestResult)}</td>
        <td class="num" title="Максимальный процент, достигнутый в попытках с 0% (среди выбранных)">${t.bestFromZeroUnits >= 0 ? pctFromUnits(t.bestFromZeroUnits) + '%' : '—'}</td>
        <td class="num">${nf.format(t.attempts)}</td>
        <td class="num" title="Попытки с сохранёнными метками времени (без читерских)">${nf.format(t.datedAttempts)}</td>
        <td class="num">${formatSpan(t.playtimeNs)}</td>
        <td class="num">${nf.format(t.daysWithData)}</td>
        <td>${legacyBadge}</td>
      </tr>`;
    }).join('');
    els.levelTotals.innerHTML = `<table class="data-table">
      <thead><tr>
        <th>Уровень</th><th>Key</th>
        <th class="num">Лучший результат</th>
        <th class="num" title="Максимальный процент в попытках с 0%">Лучший с 0%</th>
        <th class="num">Попыток всего</th>
        <th class="num" title="Попытки с сохранёнными метками времени">С датой</th>
        <th class="num">Время в игре</th>
        <th class="num">Дней</th>
        <th></th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
  }

  function renderLevelDayTables(selected, daysShown) {
    if (!els.levelDayTables) return;
    if (!selected.length) {
      els.levelDayTables.innerHTML = '<p class="muted table-empty">Уровни не выбраны.</p>';
      return;
    }
    const blocks = [];
    for (const level of selected) {
      const color = `hsl(${hueForKey(level.key)} 85% 66%)`;
      const isGroup = !!level.isGroup;
      const keyBadge = isGroup
        ? `<span class="badge badge-key badge-keys-multi" title="${esc(level.memberKeys.join(', '))}">${esc(level.memberKeys.join(' + '))}</span>`
        : `<span class="badge badge-key" title="Key уровня в Death Tracker">${esc(level.key)}</span>`;
      const rows = [];
      for (const dk of daysShown) {
        const b = level.days.get(dk);
        if (!b) continue;
        const best = b.bestResult; const copies = best && b.rows.find(row=>row.startUnits===best.startUnits)?.bestEndCount;
        const progressHtml = best
          ? `<div class="day-progress"><strong>+${pctFromUnits(best.progressUnits)}%</strong><span>${pctFromUnits(best.startUnits)}% → ${pctFromUnits(best.endUnits)}% ${copies>1?"×"+copies:""}</span></div>`
          : '<span class="muted">—</span>';
        rows.push(`<tr>
          <td class="day-col" title="${esc(formatDayTitle(dk))}, ${esc(weekdayOf(dk))}"><span class="day-name">${esc(formatDayShort(dk))}</span> <span class="day-wd">${esc(WEEKDAYS_SHORT[parseDayKey(dk).getDay()])}</span></td>
          <td class="num">${nf.format(b.attempts)}</td>
          <td class="num">${formatSpan(b.playtimeNs)}</td>
          <td class="num${b.dayFromZeroUnits >= 0 ? ' zero-day' : ''}">${b.dayFromZeroUnits >= 0 ? pctFromUnits(b.dayFromZeroUnits) + '%' : '<span class="muted">—</span>'}</td>
          <td class="num progress-col">${progressHtml}</td>
          <td class="num record-col">${b.recordFromZeroUnits >= 0 ? pctFromUnits(b.recordFromZeroUnits) + '%' : '<span class="muted">—</span>'}</td>
        </tr>`);
      }
      const tableHtml = rows.length
        ? `<div class="table-wrap"><table class="data-table day-stats-table">
            <colgroup>
              <col class="ds-col-day">
              <col class="ds-col-attempts">
              <col class="ds-col-play">
              <col class="ds-col-best0">
              <col class="ds-col-progress">
              <col class="ds-col-record">
            </colgroup>
            <thead><tr>
              <th>День</th>
              <th class="num" title="Попытки с сохранёнными метками времени за этот день">Попыток</th>
              <th class="num" title="Время в игре из сессий, начатых в этот день">Время в игре</th>
              <th class="num" title="Лучший результат с 0% именно за этот день">Лучший рекорд с 0% за день</th>
              <th class="num" title="Максимальный прогресс (конец − старт) за день; при равенстве — больший конец">Лучший прогресс за день</th>
              <th class="num" title="Лучший результат с 0% за всё время до этого дня включительно — рекорды, поставленные позже, не показываются">Рекорд с 0% в целом</th>
            </tr></thead>
            <tbody>${rows.join('')}</tbody>
          </table></div>`
        : '<p class="muted table-empty">За выбранный период по этому уровню нет данных.</p>';
      blocks.push(`<div class="level-day-block" style="--level-color:${color}">
        <div class="level-day-head">
          <span class="level-dot"></span>
          <h3>${esc(level.name)}</h3>
          ${keyBadge}
        </div>
        ${tableHtml}
      </div>`);
    }
    els.levelDayTables.innerHTML = blocks.join('');
  }

  function renderLevelDayCard(level, bucket) {
    const color = `hsl(${hueForKey(level.key)} 85% 66%)`;
    const expandId = bucket.dayKey + '|' + level.key;
    const rows = bucket.rows.slice().sort(compareRows(state.sortBy));
    const expanded = state.expanded.has(expandId);
    const visible = expanded ? rows : rows.slice(0, TOP_ROWS);
    const isGroup = !!level.isGroup;
    const memberTitle = isGroup
      ? level.memberNames.map((n, i) => `${n} (${level.memberKeys[i]})`).join(', ')
      : '';

    let tableHtml;
    if (!rows.length) {
      tableHtml = `<div class="day-empty-note">За этот день нет попыток с сохранёнными метками времени — в сессиях есть только время игры.</div>`;
    } else {
      const bodyRows = visible.map((row) => {
        const progress = Math.max(0, row.bestEnd - row.startUnits);
        const barWidth = Math.max(0, Math.min(100, progress / UNITS));
        const whenTitle = row.bestStartedAt
          ? `Начат: ${formatDateTime(row.bestStartedAt)} · завершён: ${formatDateTime(row.bestTs)}`
          : `Время завершения: ${formatDateTime(row.bestTs)}`;
        const sourceHtml = isGroup && row.sourceName
          ? `<div class="row-source" title="${esc(row.sourceName)}${row.sourceKey ? ` (${esc(row.sourceKey)})` : ''}">${esc(row.sourceName)}</div>`
          : '';
        const repeatCount = row.bestEndCount > 1 ? row.bestEndCount : 1;
        const runTitle = `Старт ${pctFromUnits(row.startUnits)}% → ${pctFromUnits(row.bestEnd)}% (прогресс +${pctFromUnits(progress)}%)${repeatCount > 1 ? ` · повторён ${repeatCount} раз(а)` : ''}`;
        const subRuns = row.subRuns || [];
        const canOpen = subRuns.length > 0;
        const runId = `${bucket.dayKey}|${level.key}|${row.startUnits}`;
        const isRunOpen = canOpen && state.expandedRuns.has(runId);
        const toggleHtml = canOpen
          ? `<span class="run-toggle" aria-hidden="true">${isRunOpen ? '▾' : '▸'}</span>`
          : '';
        const toggleTitle = canOpen
          ? `Нажмите, чтобы ${isRunOpen ? 'скрыть' : 'показать'} ещё лучшие раны с этого старта (${subRuns.length})`
          : '';
        const mainRow = `<tr class="run-main-row${canOpen ? ' is-expandable' : ''}${isRunOpen ? ' is-open' : ''}"${canOpen ? ` data-action="toggle-run" data-run-id="${esc(runId)}" title="${esc(toggleTitle)}"` : ''}>
          <td>
            <span class="run-line">
              ${toggleHtml}
              <span class="run-range" title="${esc(runTitle)}"><strong>${pctFromUnits(row.startUnits)}%</strong><span class="run-arrow">→</span><strong class="run-end">${pctFromUnits(row.bestEnd)}%</strong></span>
              ${repeatCount > 1 ? `<span class="run-count" title="Этот ран с той же стартовой позиции и тем же концом повторён ${repeatCount} раз(а)">×${nf.format(repeatCount)}</span>` : ''}
            </span>
            ${sourceHtml}
          </td>
          <td class="progress-cell">
            <div class="progress-line">
              <span class="progress-value">+${pctFromUnits(progress)}%</span>
              <span class="progress-bar"><span style="width:${barWidth.toFixed(2)}%"></span></span>
            </div>
          </td>
          <td class="num time-col" title="${esc(whenTitle)}">${formatClock(row.bestTs)}</td>
        </tr>`;

        if (!isRunOpen) return mainRow;

        const subRowsHtml = subRuns.map((stat) => {
          const subProgress = Math.max(0, stat.endUnits - row.startUnits);
          const subBar = Math.max(0, Math.min(100, subProgress / UNITS));
          const subWhenTitle = stat.startedAt
            ? `Начат: ${formatDateTime(stat.startedAt)} · завершён: ${formatDateTime(stat.ts)}`
            : `Время завершения: ${formatDateTime(stat.ts)}`;
          const subSource = isGroup && stat.sourceName
            ? `<div class="row-source" title="${esc(stat.sourceName)}${stat.sourceKey ? ` (${esc(stat.sourceKey)})` : ''}">${esc(stat.sourceName)}</div>`
            : '';
          const subCount = stat.count > 1 ? stat.count : 1;
          const subTitle = `Старт ${pctFromUnits(row.startUnits)}% → ${pctFromUnits(stat.endUnits)}% (прогресс +${pctFromUnits(subProgress)}%)${subCount > 1 ? ` · повторён ${subCount} раз(а)` : ''}`;
          return `<tr class="sub-run-row">
            <td>
              <span class="run-line sub-run-line">
                <span class="sub-run-arrow" aria-hidden="true">↳</span>
                <span class="run-range" title="${esc(subTitle)}"><span class="run-arrow">→</span><strong class="run-end">${pctFromUnits(stat.endUnits)}%</strong></span>
                ${subCount > 1 ? `<span class="run-count" title="Повторён ${subCount} раз(а)">×${nf.format(subCount)}</span>` : ''}
              </span>
              ${subSource}
            </td>
            <td class="progress-cell">
              <div class="progress-line">
                <span class="progress-value">+${pctFromUnits(subProgress)}%</span>
                <span class="progress-bar"><span style="width:${subBar.toFixed(2)}%"></span></span>
              </div>
            </td>
            <td class="num time-col" title="${esc(subWhenTitle)}">${formatClock(stat.ts)}</td>
          </tr>`;
        }).join('');
        return mainRow + subRowsHtml;
      }).join('');

      const footer = rows.length > TOP_ROWS
        ? `<div class="table-footer">
            <span class="muted">Показано ${visible.length} из ${nf.format(rows.length)} ${plural(rows.length, 'стартовой позиции', 'стартовых позиций', 'стартовых позиций')}</span>
            <button type="button" class="btn btn-ghost btn-small" data-action="expand" data-id="${esc(expandId)}">${expanded ? 'Свернуть' : `Показать все (${nf.format(rows.length)})`}</button>
          </div>`
        : `<div class="table-footer"><span class="muted">Стартовых позиций: ${nf.format(rows.length)}</span></div>`;

      tableHtml = `<div class="table-wrap"><table class="runs-table">
        <thead><tr>
          <th title="Лучшая попытка для каждой стартовой позиции: старт → конец">Лучшие раны</th>
          <th>Прогресс</th>
          <th class="num" title="Время завершения лучшей попытки (локальное)">Когда</th>
        </tr></thead>
        <tbody>${bodyRows}</tbody>
      </table></div>${footer}`;
    }

    const sessionLine = bucket.sessions > 0
      ? `<div class="session-line">Сессий: ${nf.format(bucket.sessions)}${bucket.pausedNs >= 1e9 ? ` · пауза: ${formatSpan(bucket.pausedNs)}` : ''}${bucket.deadNs >= 1e9 ? ` · экран смерти: ${formatSpan(bucket.deadNs)}` : ''}${bucket.firstTs ? ` · попытки с ${formatClock(bucket.firstTs)} до ${formatClock(bucket.lastTs)}` : ''}</div>`
      : '';

    const headerBadge = isGroup
      ? `<span class="badge badge-key badge-keys-multi" title="${esc(memberTitle)}">${esc(level.memberKeys.join(' + '))}</span>`
      : `<span class="badge badge-key" title="Key уровня в Death Tracker">${esc(level.key)}</span>`;

    return `<article class="level-card${isGroup ? ' is-group-card' : ''}" style="--level-color:${color}">
      <header class="level-card-head">
        <div class="level-title">
          <span class="level-dot"></span>
          <h3>${esc(level.name)}</h3>
          ${headerBadge}
        </div>
        <div class="level-best"><span class="muted">Лучший результат за день:</span> ${bestRunHtml(bucket.bestResult)}</div>
      </header>
      <div class="stat-chips">
        <div class="stat-chip"><span class="stat-chip-label">Время в игре</span><span class="stat-chip-value">${formatSpan(bucket.playtimeNs)}</span></div>
        <div class="stat-chip"><span class="stat-chip-label">Попыток</span><span class="stat-chip-value">${nf.format(bucket.attempts)}</span></div>
        <div class="stat-chip" title="Максимальный процент, достигнутый в этот день в попытках с 0%"><span class="stat-chip-label">Лучший с 0% за день</span><span class="stat-chip-value">${bucket.dayFromZeroUnits >= 0 ? pctFromUnits(bucket.dayFromZeroUnits) + '%' : '—'}</span></div>
        <div class="stat-chip" title="Лучший результат с 0% на этот день: максимум из попыток с 0% за этот и все предыдущие дни (рекорды, поставленные позже, не учитываются)"><span class="stat-chip-label">Рекорд с 0% на этот день</span><span class="stat-chip-value">${bucket.recordFromZeroUnits >= 0 ? pctFromUnits(bucket.recordFromZeroUnits) + '%' : '—'}</span></div>
      </div>
      ${sessionLine}
      ${tableHtml}
    </article>`;
  }

  function renderDay(dayKey, selected) {
    const cards = [];
    const totals = { attempts: 0, playtimeNs: 0, sessions: 0, levels: 0 };
    for (const a of selected) {
      const bucket = a.days.get(dayKey);
      if (!bucket) continue;
      totals.attempts += bucket.attempts;
      totals.playtimeNs += bucket.playtimeNs;
      totals.sessions += bucket.sessions;
      totals.levels += 1;
      cards.push(renderLevelDayCard(a, bucket));
    }

    const headParts = [];
    headParts.push(`<span class="day-total"><b>${nf.format(totals.attempts)}</b> ${plural(totals.attempts, 'попытка', 'попытки', 'попыток')}</span>`);
    headParts.push(`<span class="day-total"><b>${formatSpan(totals.playtimeNs)}</b> в игре</span>`);
    if (totals.sessions) headParts.push(`<span class="day-total"><b>${nf.format(totals.sessions)}</b> ${plural(totals.sessions, 'сессия', 'сессии', 'сессий')}</span>`);
    headParts.push(`<span class="day-total"><b>${nf.format(totals.levels)}</b> ${plural(totals.levels, 'уровень', 'уровня', 'уровней')}</span>`);

    return `<section class="day" data-day="${esc(dayKey)}">
      <header class="day-head">
        <div class="day-title-wrap">
          <h2 class="day-title">${esc(formatDayTitle(dayKey))}</h2>
          <span class="day-weekday">${esc(weekdayOf(dayKey))}</span>
        </div>
        <div class="day-totals">${headParts.join('')}</div>
      </header>
      <div class="day-levels">${cards.join('')}</div>
    </section>`;
  }

  function knownLevelAnalyses() {
    return state.knownLevels.map((k) => state.analysis.get(k)).filter(Boolean);
  }

  function renderGroupEditor(levels) {
    const ed = state.groupEditor;
    if (!ed) {
      els.groupEditor.hidden = true;
      els.groupEditor.innerHTML = '';
      return;
    }
    els.groupEditor.hidden = false;
    const options = levels.map((l) => {
      const checked = ed.keys.has(l.key);
      return `<label class="group-option${checked ? ' is-checked' : ''}">
        <input type="checkbox" data-group-key="${esc(l.key)}"${checked ? ' checked' : ''}>
        <span class="group-option-dot" style="background:hsl(${hueForKey(l.key)} 85% 66%)"></span>
        <span class="group-option-name">${esc(l.name)}</span>
        <span class="chip-key">${esc(l.key)}</span>
      </label>`;
    }).join('');
    const editing = !!ed.editingId;
    els.groupEditor.innerHTML = `<div class="group-editor-head">
        <strong>${editing ? 'Изменить список уровней' : 'Свести уровни в одну статистику'}</strong>
        <button type="button" class="link-btn" data-action="close-group-editor">закрыть</button>
      </div>
      <div class="group-editor-body">
        <label class="group-name-label" for="group-name-input">Название</label>
        <input id="group-name-input" class="text-input" type="text" maxlength="80" placeholder="Например, PPF" value="${esc(ed.name)}" autocomplete="off">
        <div class="group-levels-label muted">Отметьте уровни (минимум 2):</div>
        <div class="group-options">${options}</div>
      </div>
      <div class="group-editor-actions">
        <button type="button" class="btn btn-primary btn-small" data-action="save-group">${editing ? 'Сохранить' : 'Готово'}</button>
        <button type="button" class="btn btn-small" data-action="close-group-editor">Отмена</button>
        <span class="muted group-editor-hint">Попытки, время игры и рекорды выбранных уровней будут считаться вместе.</span>
      </div>
      <div class="group-editor-error"${ed.error ? '' : ' hidden'}>${esc(ed.error || '')}</div>`;
  }

  function setGroupEditorError(message) {
    if (!state.groupEditor) return;
    state.groupEditor.error = message || '';
    renderGroupEditor(knownLevelAnalyses());
  }

  function openGroupEditor(id) {
    if (id) {
      const g = state.groups.find((x) => x.id === id);
      if (!g || g.source !== 'local') return;
      state.groupEditor = { editingId: g.id, name: g.name, keys: new Set(g.keys), error: '' };
    } else {
      const selectedLevels = Array.from(state.selectedLevels).filter((k) => state.analysis.has(k));
      state.groupEditor = { editingId: null, name: '', keys: new Set(selectedLevels), error: '' };
    }
    renderGroupEditor(knownLevelAnalyses());
  }

  function closeGroupEditor() {
    state.groupEditor = null;
    renderGroupEditor(knownLevelAnalyses());
  }

  function saveGroupEditor() {
    const ed = state.groupEditor;
    if (!ed) return;
    const name = ed.name.trim();
    const keys = Array.from(ed.keys).filter((k) => state.analysis.has(k));
    if (!name) {
      setGroupEditorError('Укажите название.');
      return;
    }
    if (keys.length < 2) {
      setGroupEditorError('Выберите минимум два уровня.');
      return;
    }

    const newId = groupIdForKeys(keys);
    const others = state.groups.filter((g) => g.id !== ed.editingId);
    for (const other of others) {
      const common = other.keys.filter((k) => keys.includes(k));
      if (common.length) {
        const lvl = state.analysis.get(common[0]);
        setGroupEditorError(`Уровень «${lvl ? lvl.name : common[0]}» уже входит в «${other.name}». Удалите или измените его сначала.`);
        return;
      }
    }

    const wasSelected = ed.editingId ? state.selectedLevels.has(ed.editingId) : true;
    state.localGroups = state.localGroups.filter((g) => groupIdForKeys(g.keys) !== ed.editingId);
    state.localGroups.push({ name, keys });
    state.hiddenGroupIds.delete(newId);
    if (ed.editingId) state.selectedLevels.delete(ed.editingId);
    if (wasSelected) state.selectedLevels.add(newId);
    for (const k of keys) state.selectedLevels.delete(k);
    state.groupEditor = null;
    rebuildGroups();
    normalizeSelection();
    saveGroupsPrefs();
    saveSelection();
    render();
  }

  function deleteGroup(groupId) {
    const g = state.groups.find((x) => x.id === groupId);
    if (!g) return;
    const wasSelected = state.selectedLevels.has(groupId);
    state.localGroups = state.localGroups.filter((lg) => groupIdForKeys(lg.keys) !== groupId);
    if (state.modGroups.some((mg) => mg.id === groupId)) {
      state.hiddenGroupIds.add(groupId);
    }
    state.selectedLevels.delete(groupId);
    if (wasSelected) {
      for (const k of g.keys) {
        if (state.analysis.has(k)) state.selectedLevels.add(k);
      }
    }
    if (state.groupEditor && state.groupEditor.editingId === groupId) state.groupEditor = null;
    rebuildGroups();
    normalizeSelection();
    saveGroupsPrefs();
    saveSelection();
    render();
  }

  function restoreModGroups() {
    const restoredIds = new Set(
      state.modGroups.filter((g) => state.hiddenGroupIds.has(g.id)).map((g) => g.id)
    );
    state.hiddenGroupIds.clear();
    rebuildGroups();
    for (const g of state.groups) {
      if (restoredIds.has(g.id)) state.selectedLevels.add(g.id);
    }
    normalizeSelection();
    saveGroupsPrefs();
    saveSelection();
    render();
  }

  function renderDashboard() {
    const levels = knownLevelAnalyses();
    const groups = state.groups.map((g) => state.groupAnalyses.get(g.id)).filter(Boolean);

    els.dayRange.value = state.dayRange;
    els.sortBy.value = state.sortBy;
    els.autoRefresh.checked = state.autoRefresh;

    els.levelChips.innerHTML = levels.map((a) => {
      const active = state.selectedLevels.has(a.key);
      return `<button type="button" class="chip${active ? ' is-active' : ''}" data-action="toggle-level" data-key="${esc(a.key)}" aria-pressed="${active}" title="${esc(a.name)} — key ${esc(a.key)}">
        <span class="chip-dot" style="background:hsl(${hueForKey(a.key)} 85% 66%)"></span>
        <span class="chip-name">${esc(a.name)}</span>
        <span class="chip-key">${esc(a.key)}</span>
      </button>`;
    }).join('');

    els.groupChips.innerHTML = groups.map((g) => {
      const active = state.selectedLevels.has(g.key);
      const memberTitle = g.memberNames.map((n, i) => `${n} (${g.memberKeys[i]})`).join(', ');
      const actions = g.groupSource === 'local'
        ? `<button type="button" class="chip-action" data-action="edit-group" data-id="${esc(g.key)}" title="Изменить" aria-label="Изменить">✎</button>
           <button type="button" class="chip-action chip-action-danger" data-action="delete-group" data-id="${esc(g.key)}" title="Удалить" aria-label="Удалить">×</button>`
        : `<button type="button" class="chip-action chip-action-danger" data-action="delete-group" data-id="${esc(g.key)}" title="Скрыть на этом сайте" aria-label="Скрыть">×</button>`;
      return `<span class="group-chip-wrap${active ? ' is-active' : ''}">
        <button type="button" class="chip chip-group${active ? ' is-active' : ''}" data-action="toggle-level" data-key="${esc(g.key)}" aria-pressed="${active}" title="${esc(memberTitle)}">
          <span class="chip-dot" style="background:hsl(${hueForKey(g.key)} 85% 66%)"></span>
          <span class="chip-name">${esc(g.name)}</span>
          <span class="chip-badge">${g.memberKeys.length} ур.</span>
        </button>
        ${actions}
      </span>`;
    }).join('');
    els.groupChips.hidden = groups.length === 0;

    const hiddenModCount = state.modGroups.filter((g) => state.hiddenGroupIds.has(g.id)).length;
    if (els.restoreGroupsBtn) {
      els.restoreGroupsBtn.hidden = hiddenModCount === 0;
      els.restoreGroupsBtn.textContent = `вернуть из настроек мода (${hiddenModCount})`;
    }

    renderGroupEditor(levels);

    const selected = [];
    for (const g of groups) if (state.selectedLevels.has(g.key)) selected.push(g);
    for (const a of levels) if (state.selectedLevels.has(a.key)) selected.push(a);

    const daySet = new Set();
    for (const a of selected) {
      for (const dk of a.days.keys()) daySet.add(dk);
    }
    const daysAll = Array.from(daySet).sort().reverse();
    let daysShown = daysAll;
    if (state.dayRange !== 'all' && daysAll.length) {
      const cutoff = addDaysKey(daysAll[0], -(Number(state.dayRange) - 1));
      daysShown = daysAll.filter((dk) => dk >= cutoff);
    }

    renderSummary(selected, daysAll, daysShown);
    renderLevelTotals(selected);
    renderLevelDayTables(selected, daysShown);

    if (!selected.length) {
      els.days.innerHTML = `<div class="panel placeholder">
        <h2>Выберите хотя бы один уровень</h2>
        <p class="muted">Отметьте нужные уровни в списке выше — по ним появится статистика по дням.</p>
      </div>`;
      return;
    }
    if (!daysShown.length) {
      els.days.innerHTML = `<div class="panel placeholder">
        <h2>За выбранный период нет данных</h2>
        <p class="muted">Попробуйте выбрать «Все дни» или другой период.</p>
      </div>`;
      return;
    }
    els.days.innerHTML = daysShown.map((dk) => renderDay(dk, selected)).join('');
  }

  // ---------------------------------------------------------------- events / init
  function onDocumentClick(event) {
    const target = event.target.closest('[data-action]');
    if (!target) return;
    const action = target.getAttribute('data-action');

    if (action === 'toggle-level') {
      const key = target.getAttribute('data-key');
      if (!key) return;
      const isGroup = state.groupAnalyses.has(key);
      if (!isGroup && !state.analysis.has(key)) return;
      if (state.selectedLevels.has(key)) {
        state.selectedLevels.delete(key);
      } else {
        state.selectedLevels.add(key);
        if (isGroup) {
          const g = state.groups.find((x) => x.id === key);
          if (g) {
            for (const k of g.keys) state.selectedLevels.delete(k);
            for (const other of state.groups) {
              if (other.id === key) continue;
              if (other.keys.some((k) => g.keys.includes(k))) state.selectedLevels.delete(other.id);
            }
          }
        } else {
          for (const g of state.groups) {
            if (g.keys.includes(key)) state.selectedLevels.delete(g.id);
          }
        }
      }
      saveSelection();
      render();
    } else if (action === 'select-all-levels') {
      state.selectedLevels = new Set(state.knownLevels);
      saveSelection();
      render();
    } else if (action === 'expand') {
      const id = target.getAttribute('data-id');
      if (!id) return;
      if (state.expanded.has(id)) state.expanded.delete(id);
      else state.expanded.add(id);
      render();
    } else if (action === 'toggle-run') {
      const runId = target.getAttribute('data-run-id');
      if (!runId) return;
      if (state.expandedRuns.has(runId)) state.expandedRuns.delete(runId);
      else state.expandedRuns.add(runId);
      render();
    } else if (action === 'refresh') {
      refresh(true);
    } else if (action === 'open-group-editor') {
      openGroupEditor(null);
    } else if (action === 'close-group-editor') {
      closeGroupEditor();
    } else if (action === 'save-group') {
      saveGroupEditor();
    } else if (action === 'edit-group') {
      const id = target.getAttribute('data-id');
      if (id) openGroupEditor(id);
    } else if (action === 'delete-group') {
      const id = target.getAttribute('data-id');
      if (id) deleteGroup(id);
    } else if (action === 'restore-mod-groups') {
      restoreModGroups();
    }
  }

  function clearGroupEditorError() {
    if (!state.groupEditor || !state.groupEditor.error) return;
    state.groupEditor.error = '';
    if (!els.groupEditor) return;
    const err = els.groupEditor.querySelector('.group-editor-error');
    if (err) {
      err.hidden = true;
      err.textContent = '';
    }
  }

  function onDocumentInput(event) {
    const t = event.target;
    if (!t || !state.groupEditor) return;
    if (t.id === 'group-name-input') {
      state.groupEditor.name = t.value;
      clearGroupEditorError();
    }
  }

  function onDocumentChange(event) {
    const t = event.target;
    if (!t || !state.groupEditor) return;
    if (t.matches && t.matches('[data-group-key]')) {
      const key = t.getAttribute('data-group-key');
      if (t.checked) state.groupEditor.keys.add(key);
      else state.groupEditor.keys.delete(key);
      const label = t.closest('.group-option');
      if (label) label.classList.toggle('is-checked', t.checked);
      clearGroupEditorError();
    }
  }

  function init() {
    els.syncStatus = document.getElementById('sync-status');
    els.refreshBtn = document.getElementById('refresh-btn');
    els.errorBanner = document.getElementById('error-banner');
    els.loading = document.getElementById('loading-state');
    els.empty = document.getElementById('empty-state');
    els.dashboard = document.getElementById('dashboard');
    els.summary = document.getElementById('summary');
    els.levelChips = document.getElementById('level-chips');
    els.groupChips = document.getElementById('group-chips');
    els.restoreGroupsBtn = document.getElementById('restore-mod-groups');
    els.groupEditor = document.getElementById('group-editor');
    els.levelTotals = document.getElementById('level-totals');
    els.levelDayTables = document.getElementById('level-day-tables');
    els.days = document.getElementById('days');
    els.dayRange = document.getElementById('day-range');
    els.sortBy = document.getElementById('sort-by');
    els.autoRefresh = document.getElementById('auto-refresh');

    const choose=document.getElementById('openFile');
    document.getElementById('connectFile').onclick=()=>choose.click();
    let saved;
    const input=document.getElementById('fileInput');
    input.onchange=()=>{if(input.files[0]){localFile=input.files[0];refresh(true)}};
    document.getElementById('openFile').onclick=async()=>{
      if(saved){
        const handle=saved; saved=null;
        if(await handle.requestPermission({mode:'read'}).catch(()=>false)==='granted'){
          localFile=handle;refresh(true);return;
        }
        return;
      }
      if(!window.showOpenFilePicker) return input.click();
      try{
        [localFile]=await window.showOpenFilePicker({types:[{description:'GD tracker',accept:{'application/json':['.json']}}]});
        remember(localFile).catch(()=>{}); refresh(true);
      }catch(e){if(e.name!=='AbortError') input.click()}
    };
    loadPrefs();
    els.dayRange.value = state.dayRange;
    els.sortBy.value = state.sortBy;
    els.autoRefresh.checked = state.autoRefresh;

    document.addEventListener('click', onDocumentClick);
    document.addEventListener('input', onDocumentInput);
    document.addEventListener('change', onDocumentChange);

    els.dayRange.addEventListener('change', () => {
      state.dayRange = els.dayRange.value;
      writeStorage(LS.range, state.dayRange);
      if (state.loadedOnce) render();
    });

    els.sortBy.addEventListener('change', () => {
      state.sortBy = els.sortBy.value;
      writeStorage(LS.sort, state.sortBy);
      if (state.loadedOnce) render();
    });

    els.autoRefresh.addEventListener('change', () => {
      state.autoRefresh = els.autoRefresh.checked;
      writeStorage(LS.auto, state.autoRefresh);
    });

    refresh(false);
    if(window.showOpenFilePicker) remember().then(async h=>{
      if(!h || localFile)return;
      const access=await h.queryPermission({mode:'read'});
      if(localFile)return;
      if(access==='granted'){localFile=h;refresh(true)}
      else if(access==='prompt'){saved=h;document.getElementById('connectFile').textContent='Разрешить чтение snapshot.json'}
    }).catch(()=>{});
    window.setInterval(() => {
      if (state.autoRefresh && !document.hidden) refresh(false);
    }, POLL_MS);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && state.autoRefresh) refresh(false);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();


