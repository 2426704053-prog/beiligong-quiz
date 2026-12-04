/* ============================================================
 * 本地存储：设置 / 金句收藏 / 批改记录 / 草稿
 * ============================================================ */
window.ZZ_STORE = (function () {
  'use strict';
  var K = {
    settings: 'zz2027_settings_v1',
    fav: 'zz2027_fav_v1',
    history: 'zz2027_history_v1',
    draft: 'zz2027_draft_v1'
  };

  var DEFAULT_SETTINGS = {
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-chat',
    key: '',
    temperature: 0.3,
    maxTokens: 4096,
    mode: 'auto',             // auto | proxy | direct
    strictness: 'beijing',    // standard | beijing | hell
    extra: '',
    demo: false,
    showReasoning: true
  };

  function read(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var v = JSON.parse(raw);
      return v == null ? fallback : v;
    } catch (e) { return fallback; }
  }
  function write(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); return true; }
    catch (e) { console.warn('存储失败', e); return false; }
  }

  function getSettings() {
    var s = read(K.settings, {});
    var out = Object.assign({}, DEFAULT_SETTINGS, s);
    if (!out.baseUrl) out.baseUrl = DEFAULT_SETTINGS.baseUrl;
    return out;
  }
  function saveSettings(patch) {
    var s = Object.assign(getSettings(), patch || {});
    write(K.settings, s);
    return s;
  }

  function getFavs() { return read(K.fav, []); }
  function saveFavs(list) { write(K.fav, list); }
  function isFav(text) {
    var t = norm(text);
    return getFavs().some(function (f) { return norm(f.text) === t; });
  }
  function toggleFav(item) {
    var list = getFavs();
    var t = norm(item.text);
    var idx = -1;
    for (var i = 0; i < list.length; i++) { if (norm(list[i].text) === t) { idx = i; break; } }
    if (idx >= 0) { list.splice(idx, 1); saveFavs(list); return { added: false, list: list }; }
    list.unshift(Object.assign({
      id: 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      ts: Date.now()
    }, item));
    saveFavs(list);
    return { added: true, list: list };
  }
  function updateFav(id, patch) {
    var list = getFavs();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) { Object.assign(list[i], patch); break; }
    saveFavs(list);
    return list;
  }
  function removeFav(id) {
    var list = getFavs().filter(function (f) { return f.id !== id; });
    saveFavs(list); return list;
  }
  function norm(s) { return String(s || '').replace(/[\s，。、；：""''（）()【】《》！？—…·.,;:!?"'()\[\]\-]/g, ''); }

  function getHistory() { return read(K.history, []); }
  function addHistory(item) {
    var list = getHistory();
    list.unshift(item);
    if (list.length > 200) list = list.slice(0, 200);
    write(K.history, list);
    return list;
  }
  function removeHistory(id) {
    var list = getHistory().filter(function (h) { return h.id !== id; });
    write(K.history, list); return list;
  }
  function clearHistory() { write(K.history, []); }

  function getDraft() { return read(K.draft, null); }
  function saveDraft(d) { write(K.draft, d); }

  function exportAll() {
    return {
      app: 'zhengzhi-ai-2027',
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: (function () { var s = getSettings(); s.key = ''; return s; })(),
      favs: getFavs(),
      history: getHistory()
    };
  }
  function importAll(obj, merge) {
    if (!obj || typeof obj !== 'object') throw new Error('文件格式不正确');
    if (Array.isArray(obj.favs)) {
      if (merge) {
        var cur = getFavs();
        var seen = {};
        cur.forEach(function (f) { seen[norm(f.text)] = 1; });
        obj.favs.forEach(function (f) {
          if (!f || !f.text) return;
          if (seen[norm(f.text)]) return;
          seen[norm(f.text)] = 1;
          cur.push(f);
        });
        saveFavs(cur);
      } else saveFavs(obj.favs);
    }
    if (Array.isArray(obj.history)) {
      if (merge) write(K.history, obj.history.concat(getHistory()).slice(0, 200));
      else write(K.history, obj.history);
    }
    if (obj.settings && typeof obj.settings === 'object') {
      var patch = Object.assign({}, obj.settings);
      if (patch.key === '') delete patch.key;
      saveSettings(patch);
    }
  }
  function wipe() {
    [K.settings, K.fav, K.history, K.draft].forEach(function (k) {
      try { localStorage.removeItem(k); } catch (e) { }
    });
  }

  return {
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    getSettings: getSettings, saveSettings: saveSettings,
    getFavs: getFavs, isFav: isFav, toggleFav: toggleFav, updateFav: updateFav, removeFav: removeFav, saveFavs: saveFavs,
    getHistory: getHistory, addHistory: addHistory, removeHistory: removeHistory, clearHistory: clearHistory,
    getDraft: getDraft, saveDraft: saveDraft,
    exportAll: exportAll, importAll: importAll, wipe: wipe, norm: norm
  };
})();
