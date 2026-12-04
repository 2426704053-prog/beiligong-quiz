/* ============================================================
 * 京考政治·阅卷组 —— 主程序
 * ============================================================ */
(function () {
  'use strict';

  var PROMPTS = window.ZZ_PROMPTS;
  var API = window.ZZ_API;
  var STORE = window.ZZ_STORE;
  var GUIDE = window.ZZ_GUIDE;
  var DATA = window.ZZ_DATA || { principles: [], sentences: [], topics: [], templates: [], meta: {} };
  var SOURCES = window.ZZ_SOURCES || [];
  var SUBJ = PROMPTS.SUBJECTS;
  var EXAM_DATE = new Date('2026-12-19T08:30:00+08:00');

  var S = {
    view: 'grade',
    subjectId: 'mayuan',
    gold: { q: '', subject: '', src: '', onlyFav: false, flash: false },
    pr: { q: '', subject: '' },
    topicSubject: '',
    last: null,          // { ctx, res, meta }
    chat: [],
    chatBusy: false,
    grading: false,
    srcId: null
  };

  /* ---------------- 小工具 ---------------- */
  function $(id) { return document.getElementById(id); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function nl2br(s) { return esc(s).replace(/\n/g, '<br>'); }
  function debounce(fn, ms) { var t; return function () { var a = arguments, self = this; clearTimeout(t); t = setTimeout(function () { fn.apply(self, a); }, ms); }; }
  function toast(msg, type) {
    var box = $('toasts');
    var d = document.createElement('div');
    d.className = 'toast' + (type ? ' ' + type : '');
    d.textContent = msg;
    box.appendChild(d);
    setTimeout(function () { d.style.opacity = '0'; d.style.transition = 'opacity .3s'; }, 2600);
    setTimeout(function () { d.remove(); }, 3000);
  }
  function copy(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('已复制', 'ok'); }, function () { fallbackCopy(text); });
    } else fallbackCopy(text);
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('已复制', 'ok'); } catch (e) { toast('复制失败，请手动选择', 'err'); }
    ta.remove();
  }
  function fmtDate(ts) {
    var d = new Date(ts);
    function p(n) { return n < 10 ? '0' + n : n; }
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function mdSafe(s) { return String(s || '').replace(/\|/g, '\\|'); }
  // 按 DeepSeek 官网价粗估成本（chat：输入 2 元/百万、输出 8 元/百万；reasoner 翻倍）
  function costOf(usage, model) {
    if (!usage) return null;
    var pin = usage.prompt_tokens || 0, pout = usage.completion_tokens || 0;
    var inRate = model === 'deepseek-reasoner' ? 4 : 2;
    var outRate = model === 'deepseek-reasoner' ? 16 : 8;
    return (pin * inRate + pout * outRate) / 1e6;
  }
  function fmtCost(c) {
    if (c == null) return '';
    return '¥' + (c < 0.01 ? c.toFixed(4) : c.toFixed(3));
  }

  /* 学科名归一 */
  function subjIdOf(name) {
    var n = String(name || '');
    if (/马原|马克思|哲学/.test(n)) return 'mayuan';
    if (/新思想|习思想|新时代|党建|中国特色社会主义/.test(n)) return 'xinsixiang';
    if (/史纲|历史/.test(n)) return 'shigang';
    if (/思修|道德|法治/.test(n)) return 'sixiu';
    if (/当代|国际/.test(n)) return 'dangdai';
    return null;
  }
  function subjectOf(id) { return SUBJ.filter(function (s) { return s.id === id; })[0] || SUBJ[0]; }
  function subjNameOf(id) { return subjectOf(id).name; }

  /* ---------------- 设置与状态 ---------------- */
  function settings() { return STORE.getSettings(); }
  function updateStatus() {
    var s = settings(), el = $('api-status');
    el.className = 'status-dot';
    if (!navigator.onLine) {
      el.className += ' warn';
      el.querySelector('span').textContent = '离线：可看背诵，批改需联网';
      return;
    }
    if (s.demo) { el.className += ' warn'; el.querySelector('span').textContent = '演示模式'; return; }
    if (!s.key) { el.className += ' warn'; el.querySelector('span').textContent = '未配置 API'; return; }
    el.className += ' ok';
    var mode = API.effectiveMode(s);
    el.querySelector('span').textContent = (s.model === 'deepseek-reasoner' ? 'Reasoner' : 'DeepSeek') +
      (mode === 'direct' ? ' 线上直连' : ' 本机代理') + ' 已就绪';
    el.title = mode === 'direct'
      ? '线上直连模式：浏览器直接请求 DeepSeek（部署到 GitHub Pages 后用这个）'
      : '本机代理模式：通过 server.py 转发（双击 启动.bat 打开时用这个）';
  }
  function updateBadges() {
    $('nav-gold-count').textContent = STORE.getFavs().length;
    $('nav-hist-count').textContent = STORE.getHistory().length;
  }

  /* ---------------- 倒计时 ---------------- */
  (function tick() {
    var el = $('countdown');
    if (!el) return;
    var diff = EXAM_DATE - new Date();
    if (diff <= 0) { el.innerHTML = '初试已开始 · 稳住，按部就班'; return; }
    var days = Math.floor(diff / 86400000);
    var hours = Math.floor(diff % 86400000 / 3600000);
    if (days > 0) el.innerHTML = '距 2027 考研初试 <b>' + days + '</b> 天';
    else el.innerHTML = '距初试 <b>' + hours + '</b> 小时';
    setTimeout(tick, 60000);
  })();

  /* ---------------- 导航 ---------------- */
  function switchView(name) {
    S.view = name;
    $$('.nav-item').forEach(function (b) { b.classList.toggle('active', b.dataset.view === name); });
    $$('.view').forEach(function (v) { v.classList.toggle('active', v.id === 'view-' + name); });
    if (name === 'gold') renderGold();
    if (name === 'paper') renderPaper();
    if (name === 'principles') renderPrinciples();
    if (name === 'topics') renderTopics();
    if (name === 'templates') renderGuide();
    if (name === 'history') renderHistory();
    if (name === 'sources') renderSources();
    if (name === 'settings') fillSettings();
    try { history.replaceState(null, '', '#' + name); } catch (e) { }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function bindNav() {
    $('nav').addEventListener('click', function (e) {
      var b = e.target.closest('.nav-item');
      if (b) switchView(b.dataset.view);
    });
  }

  /* ================= 阅卷台 ================= */
  function renderSubjectSeg() {
    $('subject-seg').innerHTML = SUBJ.map(function (s) {
      return '<button data-id="' + s.id + '" class="' + (s.id === S.subjectId ? 'active' : '') + '">' + s.code + ' ' + s.name + '</button>';
    }).join('');
    $('subject-seg').onclick = function (e) {
      var b = e.target.closest('button[data-id]');
      if (!b) return;
      S.subjectId = b.dataset.id;
      renderSubjectSeg();
      refreshInject();
      toast('已切到 ' + subjNameOf(S.subjectId) + '，' + subjectOf(S.subjectId).code + ' 题');
    };
  }

  function answerStats() {
    var a = $('in-answer').value;
    var q = $('in-question').value + '\n' + $('in-material').value;
    var chk = PROMPTS.localCheck(a, q);
    $('answer-stat').textContent = chk.chars + ' 字 · ' + chk.paragraphs + ' 段';
    var box = $('precheck');
    var sd = $('struct-diag');
    if (!a.trim()) { box.innerHTML = ''; if (sd) sd.innerHTML = ''; return chk; }
    box.innerHTML = chk.checks.map(function (c) {
      return '<span class="pc ' + (c.ok ? 'pass' : 'fail') + '" title="' + esc(c.tip) + '">' +
        (c.ok ? '✓ ' : '✕ ') + c.label + '</span>';
    }).join('') + '<span class="pc" title="机检只是预检，真正给分靠阅卷老师">机检 ' + chk.pass + '/' + chk.total + '</span>';

    // 三部曲结构诊断
    if (sd) {
      var dg = PROMPTS.structureDiag(a);
      var t = dg.total || 1;
      var pct = {
        principle: Math.round(dg.segs.principle / t * 100),
        analysis: Math.round(dg.segs.analysis / t * 100),
        elevation: Math.round(dg.segs.elevation / t * 100)
      };
      sd.innerHTML =
        '<div class="sd-title">三部曲结构诊断 <span class="hint">建议比例 定原理 25% · 析材料 55% · 升华 20%</span></div>' +
        '<div class="sd-bars">' +
        '<div class="sd-bar"><span>定原理 ' + dg.segs.principle + ' 字</span><div class="bar"><i style="width:' + pct.principle + '%"></i></div></div>' +
        '<div class="sd-bar mid"><span>析材料 ' + dg.segs.analysis + ' 字</span><div class="bar"><i style="width:' + pct.analysis + '%"></i></div></div>' +
        '<div class="sd-bar"><span>升华 ' + dg.segs.elevation + ' 字</span><div class="bar"><i style="width:' + pct.elevation + '%"></i></div></div>' +
        '</div>' +
        (dg.tips.length ? '<div class="sd-tips">' + dg.tips.slice(0, 3).map(function (x) { return '<span class="pc fail">' + esc(x) + '</span>'; }).join('') + '</div>' : '');
    }
    return chk;
  }

  /* 知识注入：粗粒度关键词匹配 */
  function pickKnowledge(subjectId, text) {
    var q = String(text || '');
    var sid = subjectId;
    var cand = (DATA.principles || []).map(function (p) {
      var score = 0;
      var psid = subjIdOf(p.subject);
      if (psid === sid) score += 2.5;
      if (/党建/.test(p.subject || '')) score += 0.8;
      if (q && q.indexOf(p.name) >= 0) score += 5;
      (p.keywords || []).forEach(function (k) {
        if (k && q.indexOf(k) >= 0) score += 3;
      });
      return { p: p, score: score };
    }).filter(function (x) { return x.score > 0.5; }).sort(function (a, b) { return b.score - a.score; });

    var chosen = cand.slice(0, 4).map(function (x) { return x.p; });
    if (chosen.length < 2) {
      (DATA.principles || []).forEach(function (p) {
        if (chosen.length >= 2) return;
        if (subjIdOf(p.subject) === sid && chosen.indexOf(p) < 0) chosen.push(p);
      });
    }
    // 金句：同科 + 关键词命中
    var kw = [];
    chosen.forEach(function (p) { kw = kw.concat(p.keywords || []); });
    var sent = (DATA.sentences || []).map(function (s) {
      var sc = 0;
      if (subjIdOf(s.subject) === sid) sc += 1.2;
      (s.tags || []).forEach(function (t) { if (t && q.indexOf(t) >= 0) sc += 2; });
      if (s.topic && q.indexOf(s.topic) >= 0) sc += 2;
      kw.forEach(function (k) { if (k && s.text && s.text.indexOf(k) >= 0) sc += 0.7; });
      return { s: s, score: sc };
    }).filter(function (x) { return x.score >= 1.2; }).sort(function (a, b) { return b.score - a.score; });
    var sents = sent.slice(0, 6).map(function (x) { return x.s; });
    return { principles: chosen, sentences: sents };
  }

  function refreshInject() {
    var q = $('in-question').value + '\n' + $('in-material').value;
    var inj = pickKnowledge(S.subjectId, q);
    var box = $('inject-list');
    if (!inj.principles.length && !inj.sentences.length) {
      box.innerHTML = '<span class="hint">资料库里没匹配到明确素材（可先把设问写具体些），阅卷会按统编教材通用表述给分。</span>';
      S.inject = inj;
      return;
    }
    var html = '';
    if (inj.principles.length) {
      html += '<div style="margin-bottom:6px"><span class="chip ink">原理素材 ' + inj.principles.length + '</span></div>';
      html += inj.principles.map(function (p) {
        return '<details style="margin-bottom:6px"><summary style="cursor:pointer;font-size:13px"><b>' + esc(p.name) + '</b>' +
          ' <span class="chip">' + esc(p.subject) + '</span> <span class="chip gold">' + esc(p.level) + '</span></summary>' +
          '<div style="font-size:12.5px;color:#6b6253;padding:6px 0 0 14px;line-height:1.85">' +
          (p.trigger ? '<div style="color:#8a6a4a">适用信号：' + esc(p.trigger) + '</div>' : '') +
          (p.points || []).map(function (x) { return '<div>· ' + esc(x) + '</div>'; }).join('') + '</div></details>';
      }).join('');
    }
    if (inj.sentences.length) {
      html += '<div style="margin:8px 0 6px"><span class="chip gold">可用规范表述 ' + inj.sentences.length + '</span></div>' +
        inj.sentences.slice(0, 4).map(function (s) {
          return '<div style="font-size:12.5px;color:#6b6253;line-height:1.8;margin-bottom:4px">· ' + esc(s.text) + '</div>';
        }).join('');
    }
    box.innerHTML = html;
    S.inject = inj;
  }

  /* ---------------- 批改 ---------------- */
  function setLoading(on, hint) {
    $('loading').classList.toggle('on', on);
    $('loading-hint').textContent = hint || '';
  }

  // 单题批改（可复用：阅卷台 / 整卷模式）
  function gradeOne(ctx, s, inj, hooks) {
    hooks = hooks || {};
    return new Promise(function (resolve, reject) {
      var raw = '';
      API.chatStream(PROMPTS.buildGradingMessages({
        subjectId: ctx.subjectId, question: ctx.question, material: ctx.material, answer: ctx.answer,
        injected: inj, strictness: s.strictness, extra: s.extra
      }), s, {
        onReasoning: function (d, all) { if (hooks.onReasoning) hooks.onReasoning(all); },
        onDelta: function (d, all) { raw = all; if (hooks.onDelta) hooks.onDelta(all); },
        onDone: function (out) {
          raw = out.content || raw;
          var res;
          try { res = API.normalizeResult(API.parseJsonLoose(raw), 10); }
          catch (e) { e.raw = raw; return reject(e); }
          resolve({ res: res, usage: out.usage || null, ms: out.ms || 0, raw: raw });
        },
        onError: function (e) { reject(e); }
      });
    });
  }

  function doGrade() {
    if (S.grading) return;
    answerStats();
    var q = $('in-question').value.trim();
    var m = $('in-material').value.trim();
    var a = $('in-answer').value.trim();
    if (!q) { toast('先把设问写上', 'err'); $('in-question').focus(); return; }
    if (!a) { toast('答案还是空的，先写两句再交给阅卷老师', 'err'); $('in-answer').focus(); return; }

    var s = settings();
    var inj = pickKnowledge(S.subjectId, q + '\n' + m);
    if (a.length > 1500 && !confirm('答案比较长（' + a.length + ' 字），批改会更慢、也更容易漏点。继续？')) return;
    var ctx = {
      subjectId: S.subjectId,
      subjectName: subjectOf(S.subjectId).code + ' ' + subjectOf(S.subjectId).name,
      question: q, material: m, answer: a,
      strictness: s.strictness
    };

    if (s.demo) { renderDemo(); return; }
    if (!s.key) { renderNeedKey(); return; }

    S.grading = true;
    S.chat = [];
    var t0 = Date.now();
    setLoading(true, '第一步：审设问 → 第二步：定原理 → 第三步：逐点核对材料');
    var panel = document.createElement('div');
    panel.className = 'card';
    panel.innerHTML =
      '<div class="stream-panel">' +
      '<div class="stream-head"><span class="dotpulse"></span><span>北京阅卷组正在批改……</span><span id="stream-time" style="margin-left:auto"></span></div>' +
      '<div class="reasoning" id="reason-box" style="display:none"></div>' +
      '<div class="stream-raw" id="stream-raw"></div>' +
      '</div>';
    $('result-empty').style.display = 'none';
    $('result-body').style.display = 'block';
    $('result-body').innerHTML = '';
    $('result-body').appendChild(panel);

    var timer = setInterval(function () {
      var e = $('stream-time');
      if (e) e.textContent = ((Date.now() - t0) / 1000).toFixed(0) + 's';
    }, 500);

    var updateRaw = (function () {
      var last = 0;
      return function (txt) {
        var now = Date.now();
        if (now - last < 90) return;
        last = now;
        var e = $('stream-raw');
        if (e) { e.textContent = txt.slice(-1400); e.scrollTop = e.scrollHeight; }
      };
    })();

    gradeOne(ctx, s, inj, {
      onReasoning: function (all) {
        var box = $('reason-box');
        if (!box) return;
        if (!s.showReasoning) { box.style.display = 'none'; return; }
        box.style.display = 'block';
        box.textContent = '阅卷思路：\n' + all.slice(-2000);
        box.scrollTop = box.scrollHeight;
      },
      onDelta: function (all) { updateRaw(all); }
    }).then(function (out) {
      clearInterval(timer);
      S.grading = false;
      setLoading(false);
      var meta = { model: s.model, ms: out.ms || (Date.now() - t0), strictness: s.strictness, injected: inj, demo: false, usage: out.usage || null };
      meta.cost = costOf(meta.usage, s.model);
      S.last = { ctx: ctx, res: out.res, meta: meta };
      renderResult();
      saveHistory();
      toast('批改完成：' + out.res.total + ' / 10 · ' + out.res.grade, out.res.total >= 7.5 ? 'ok' : '');
    }).catch(function (e) {
      clearInterval(timer);
      S.grading = false;
      setLoading(false);
      if (e && e.raw !== undefined) {
        renderError('模型返回的内容不是标准 JSON，没法自动排版。可以再点一次「开始阅卷」，或把模型换成 deepseek-chat 试试。\n\n' + e.message + '\n\n原始返回：\n' + String(e.raw).slice(0, 1200));
      } else {
        renderError((e && e.message) || '调用失败');
      }
    });
  }

  function renderNeedKey() {
    $('result-empty').style.display = 'none';
    $('result-body').style.display = 'block';
    $('result-body').innerHTML =
      '<div class="card"><div class="card-h"><h2>还差一个 API Key</h2></div>' +
      '<div class="warn-box">批改要用 DeepSeek 接口。到 platform.deepseek.com 生成一个 Key，粘到「设置 → API Key」里，保存后就能真批（Key 只存在你本机）。<br><br>没有 Key 也可以先点「看演示批改」感受一下流程。</div>' +
      '<div class="card-actions">' +
      '<button class="btn btn-primary" id="btn-need-set">去设置</button>' +
      '<button class="btn" id="btn-need-demo">看演示批改</button>' +
      '</div></div>';
    $('btn-need-set').onclick = function () { switchView('settings'); };
    $('btn-need-demo').onclick = function () { renderDemo(demoCtx()); };
  }

  function renderError(msg) {
    $('result-empty').style.display = 'none';
    $('result-body').style.display = 'block';
    $('result-body').innerHTML =
      '<div class="card"><div class="card-h"><h2>批改失败</h2></div>' +
      '<div class="warn-box" style="white-space:pre-wrap">' + esc(msg) + '</div>' +
      '<div class="card-actions">' +
      '<button class="btn btn-primary" id="btn-retry">重试</button>' +
      '<button class="btn" id="btn-to-set">去设置</button>' +
      '<button class="btn btn-ghost" id="btn-demo2">看演示批改</button>' +
      '</div></div>';
    $('btn-retry').onclick = doGrade;
    $('btn-to-set').onclick = function () { switchView('settings'); };
    $('btn-demo2').onclick = function () { renderDemo(S.last ? S.last.ctx : demoCtx()); };
  }

  /* ---------------- 结果渲染 ---------------- */
  function scoreColor(t) { return t >= 7.5 ? '' : (t >= 5 ? 'warn' : 'bad'); }

  function renderResult() {
    var L = S.last;
    if (!L) return;
    var r = L.res, ctx = L.ctx, meta = L.meta || {};
    var total = r.total;
    var gradeChar = total >= 9 ? '优' : total >= 7.5 ? '良' : total >= 5 ? '中' : '差';

    var partsHtml = ['principle', 'analysis', 'elevation'].map(function (k) {
      var lb = { principle: '定原理', analysis: '析材料', elevation: '升华' }[k];
      var p = r.parts[k];
      var pct = Math.round(p.score / p.max * 100);
      return '<div class="part-row">' +
        '<div class="ph"><b>' + lb + '</b><span class="hint">' + p.max + ' 分</span>' +
        '<span class="sc">' + p.score + ' <s>/ ' + p.max + '</s></span></div>' +
        '<div class="bar ' + (pct >= 75 ? '' : pct >= 45 ? 'warn' : 'bad') + '"><i style="width:' + pct + '%"></i></div>' +
        (p.comment ? '<div class="pc-txt">' + esc(p.comment) + '</div>' : '') +
        '</div>';
    }).join('');

    var dedHtml = r.deductions.length ? '<div class="block"><div class="block-h">扣分清单<span class="side">共 ' +
      r.deductions.reduce(function (a, d) { return a + d.points; }, 0).toFixed(1) + ' 分</span></div><div class="ded-list">' +
      r.deductions.map(function (d) {
        return '<div class="ded"><span class="p">' + (d.points > 0 ? '-' : '') + d.points + '</span>' +
          '<span class="t">' + esc(d.item) + (d.reason ? '<div class="r">' + esc(d.reason) + '</div>' : '') + '</span></div>';
      }).join('') + '</div></div>' : '';

    var annHtml = r.lineComments.length ? '<div class="block"><div class="block-h">逐句批注<span class="side">摘的是你原话</span></div>' +
      r.lineComments.map(function (c) {
        return '<div class="annot">' +
          '<span class="q">「' + esc(c.quote) + '」</span>' +
          '<div class="issue"><span class="chip red">' + esc(c.type) + '</span> ' + esc(c.issue) + '</div>' +
          (c.fix ? '<div class="fix">→ 改成：' + esc(c.fix) + '</div>' : '') +
          '</div>';
      }).join('') + '</div>' : '';

    var missHtml = r.missing.length ? '<div class="block"><div class="block-h">还差的采分点<span class="side">背下来，下次直接写</span></div>' +
      r.missing.map(function (m) {
        return '<div class="missing-item"><span class="k">✕</span><span class="v"><b>' + esc(m.point) + '</b>' +
          (m.detail ? '<div style="color:#7a7161;font-size:12.5px;margin-top:2px">' + esc(m.detail) + '</div>' : '') + '</span></div>';
      }).join('') + '</div>' : '';

    var rwHtml = r.rewrite ? '<div class="block"><div class="block-h">高分改写<span class="side"><button class="btn btn-sm" data-act="copy-rewrite">复制</button></span></div>' +
      '<div class="rewrite">' + esc(r.rewrite) + '</div></div>' : '';

    var goldHtml = r.goldSentences.length ? '<div class="block"><div class="block-h">本次金句<span class="side">点 ☆ 收进金句库</span></div><div class="gold-list">' +
      r.goldSentences.map(function (g, i) {
        var on = STORE.isFav(g);
        return '<div class="gold-line"><span class="tx">' + esc(g) + '</span><span class="act">' +
          '<button class="star ' + (on ? 'on' : '') + '" data-act="fav" data-i="' + i + '" title="收藏">' + (on ? '★' : '☆') + '</button>' +
          '</span></div>';
      }).join('') + '</div></div>' : '';

    var nextHtml = r.nextActions.length ? '<div class="block"><div class="block-h">下一步必改</div><div style="display:flex;gap:6px;flex-wrap:wrap">' +
      r.nextActions.map(function (x) { return '<span class="chip gold">' + esc(x) + '</span>'; }).join('') + '</div></div>' : '';

    var riskHtml = (r.risk && !/^无/.test(r.risk)) ? '<div class="block"><div class="block-h">政治口径风险</div><div class="warn-box">' + esc(r.risk) + '</div></div>' : '';

    var metaHtml = [
      meta.demo ? '<span class="chip red">演示数据（未调用 API）</span>' : (meta.model ? '<span class="chip green">' + esc(meta.model) + '</span>' : ''),
      meta.ms ? '<span class="chip">' + (meta.ms / 1000).toFixed(1) + 's</span>' : '',
      (function () {
        if (!meta.usage) return '';
        var ut = meta.usage.total_tokens || ((meta.usage.prompt_tokens || 0) + (meta.usage.completion_tokens || 0));
        if (!ut) return '';
        return '<span class="chip" title="输入 ' + (meta.usage.prompt_tokens || 0) + ' tokens / 输出 ' + (meta.usage.completion_tokens || 0) + ' tokens · 按官网价粗估">' +
          (ut + ' tokens · 约 ' + fmtCost(meta.cost)) + '</span>';
      })(),
      meta.strictness ? '<span class="chip">' + esc((PROMPTS.STRICTNESS[meta.strictness] || {}).name || '') + '</span>' : '',
      meta.injected ? '<span class="chip">注入 ' + (meta.injected.principles.length + meta.injected.sentences.length) + ' 条素材</span>' : ''
    ].filter(Boolean).join(' ');

    var html =
      '<div class="card">' +
      '<div class="score-hero">' +
      '<div class="score-num">' + (total % 1 === 0 ? total : total.toFixed(1)) + '<small> / 10</small></div>' +
      '<div class="score-meta"><div class="grade">' + esc(r.grade) + ' · ' + gradeChar + '</div>' +
      '<div class="ol">' + esc(r.oneLine) + '</div>' +
      '<div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap">' + metaHtml + '</div></div>' +
      '<div class="seal">' + gradeChar + '</div>' +
      '</div>' +
      partsHtml + dedHtml + annHtml + missHtml + rwHtml + goldHtml + nextHtml + riskHtml +
      '<div class="block"><div class="block-h">追问阅卷老师<span class="side">比如：这 1.5 分为什么扣？</span></div>' +
      '<div class="chat-box"><div class="chat-log" id="chat-log"></div>' +
      '<div class="chat-input"><input type="text" id="chat-text" placeholder="不服就怼：为什么这分扣了？换成你会怎么写？" autocomplete="off">' +
      '<button class="btn btn-primary" id="chat-send">问</button></div></div></div>' +
      '<div class="actions-row">' +
      '<button class="btn" data-act="save">存入成绩单</button>' +
      '<button class="btn" data-act="export">导出这次批改（Markdown）</button>' +
      '<button class="btn" data-act="resend">用同一答案再批一次</button>' +
      '<button class="btn btn-ghost" data-act="clear-result">收起</button>' +
      '</div>' +
      '</div>';

    $('result-empty').style.display = 'none';
    $('result-body').style.display = 'block';
    $('result-body').innerHTML = html;
    $('result-body').scrollIntoView({ behavior: 'smooth', block: 'start' });

    // 事件
    $('result-body').onclick = function (e) {
      var t = e.target.closest('[data-act]');
      if (!t) return;
      var act = t.dataset.act;
      if (act === 'copy-rewrite') copy(r.rewrite);
      else if (act === 'fav') {
        var i = +t.dataset.i;
        var g = r.goldSentences[i];
        var out = STORE.toggleFav({ text: g, subject: subjNameOf(ctx.subjectId), tags: [], source: 'AI 批改推荐' });
        t.classList.toggle('on', out.added);
        t.textContent = out.added ? '★' : '☆';
        toast(out.added ? '已收藏' : '已取消收藏', 'ok');
        updateBadges(); renderGold();
      }
      else if (act === 'save') { saveHistory(); toast('已存入成绩单', 'ok'); }
      else if (act === 'export') exportGrading(L);
      else if (act === 'resend') doGrade();
      else if (act === 'clear-result') {
        $('result-body').style.display = 'none';
        $('result-empty').style.display = '';
        S.last = null;
      }
    };
    bindChat();
    renderChatLog();
    // 记录机检与注入
    S.last.checks = PROMPTS.localCheck(ctx.answer, ctx.question + '\n' + ctx.material);
  }

  /* ---------------- 追问 ---------------- */
  function bindChat() {
    var btn = $('chat-send'), input = $('chat-text');
    if (!btn) return;
    function send() {
      var text = input.value.trim();
      if (!text || S.chatBusy) return;
      var L = S.last;
      if (!L) return;
      input.value = '';
      S.chat.push({ role: 'user', content: text });
      renderChatLog();
      S.chatBusy = true;
      btn.disabled = true;
      var msgs = PROMPTS.buildChatMessages({
        strictness: L.ctx.strictness,
        subjectName: L.ctx.subjectName,
        question: L.ctx.question,
        answer: L.ctx.answer,
        total: L.res.total,
        grade: L.res.grade,
        oneLine: L.res.oneLine,
        deductions: L.res.deductions
      }, S.chat);
      API.chatOnce(msgs, settings()).then(function (out) {
        S.chat.push({ role: 'assistant', content: out.content || '（没说话）' });
        renderChatLog();
      }).catch(function (e) {
        S.chat.push({ role: 'assistant', content: '（接口报错：' + e.message + '）' });
        renderChatLog();
      }).finally(function () { S.chatBusy = false; btn.disabled = false; });
    }
    btn.onclick = send;
    input.onkeydown = function (e) { if (e.key === 'Enter') send(); };
  }
  function renderChatLog() {
    var box = $('chat-log');
    if (!box) return;
    if (!S.chat.length) {
      box.innerHTML = '<div style="font-size:12.5px;color:#9a9181;padding:6px 4px">不懂就追问：哪一分扣得冤、某一段怎么写、这句原理能不能换，都可以问。</div>';
      return;
    }
    box.innerHTML = S.chat.map(function (m) {
      return '<div class="chat-msg ' + (m.role === 'user' ? 'me' : '') + '">' +
        '<div class="who">' + (m.role === 'user' ? '我' : '陈') + '</div>' +
        '<div class="bubble">' + nl2br(m.content) + '</div></div>';
    }).join('');
    box.scrollTop = box.scrollHeight;
  }

  /* ---------------- 演示批改 ---------------- */
  function demoCtx() {
    return {
      subjectId: 'mayuan',
      subjectName: '34 马原',
      strictness: 'beijing',
      question: '结合材料，运用矛盾普遍性与特殊性辩证关系原理，说明推进改革为什么必须坚持"先试点、后推广"。',
      material: '某省在推进农村宅基地制度改革时，没有一上来就在全省铺开，而是先选择 3 个县开展试点：允许农户在县域内流转宅基地使用权，探索自愿有偿退出机制。试点两年间，3 个县盘活闲置宅基地 1.2 万亩，农民财产性收入平均增加 3800 元，但也出现了历史遗留权属纠纷、跨村流转受限等问题。在总结试点经验、修正政策细则后，该省才将改革逐步推广到全省，并针对不同县域的实际情况分类施策。'
    };
  }
  function demoAnswer() {
    return '矛盾普遍性和特殊性是辩证统一的。矛盾无处不在，无时不有，不同事物的矛盾各有其特点。材料中某省没有一上来就在全省推开，而是先选 3 个县试点，取得经验后再逐步推广。这说明改革要具体问题具体分析，不能照搬照抄。同时，试点中发现的共性问题，可以为全省提供借鉴，说明共性寓于个性之中。因此，我们要坚持两点论和重点论，既要全面推开，又要抓住重点。新时代青年要努力奋斗，为改革贡献力量。';
  }
  function demoResult() {
    var ans = demoAnswer();
    return {
      total: 5, grade: '四类卷',
      oneLine: '原理报了个名就跑了，材料抄了三行，最后还拐到"青年奋斗"上——北京卷这三样都不得分。',
      parts: {
        principle: { score: 1.5, max: 3, comment: '名称勉强对，但"共性寓于个性之中"没写全，最后一句也没接到设问上。' },
        analysis: { score: 3, max: 5, comment: '有材料但只是复述，缺"试点→个别→一般"的推链条，分层也不够。' },
        elevation: { score: 0.5, max: 2, comment: '结论跑到"两点论重点论"上，原理错位；结尾是空口号，无理论落点。' }
      },
      deductions: [
        { item: '原理错位：两点论与重点论', points: -0.5, reason: '"两点论和重点论"属于主次矛盾原理，不是矛盾普遍性与特殊性。' },
        { item: '无分点、通篇两段', points: -0.5, reason: '没有 ①②③，阅卷老师找分困难。' }
      ],
      lineComments: [
        { quote: '矛盾普遍性和特殊性是辩证统一的。', type: '原理', issue: '只有一句大结论，没写"共性寓于个性之中"这一核心内容。', fix: '矛盾的普遍性即共性，特殊性即个性，共性寓于个性之中，没有离开个性的共性，也没有离开共性的个性。' },
        { quote: '这说明改革要具体问题具体分析，不能照搬照抄。', type: '材料', issue: '材料与原理之间缺"个别→一般"的推论，读起来像贴标签。', fix: '试点是从个别中取得经验，把个别经验上升为一般规律；再回到不同县域的个别实际，正体现了由特殊到普遍、再由普遍到特殊的认识秩序。' },
        { quote: '因此，我们要坚持两点论和重点论，既要全面推开，又要抓住重点。', type: '原理', issue: '原理错位，扣分点。', fix: '因此，推进改革要坚持共性与个性具体的历史的统一，把试点取得的普遍性经验与各地特殊性结合起来，分类施策。' },
        { quote: '新时代青年要努力奋斗，为改革贡献力量。', type: '升华', issue: '与设问无关的空口号，0 分。', fix: '这启示我们，进一步全面深化改革必须坚持试点先行、由点及面，在把握规律中尊重差异，把制度优势转化为治理效能。' }
      ],
      missing: [
        { point: '共性寓于个性之中', detail: '任何现实存在的事物的矛盾都是共性和个性的有机统一，共性寓于个性之中。' },
        { point: '矛盾特殊性决定事物性质', detail: '矛盾的特殊性决定了事物的不同性质，只有如实分析矛盾特殊性，才能准确把握事物的本质和发展规律。' },
        { point: '由特殊到普遍、再由普遍到特殊的认识秩序', detail: '试点——总结——推广，正是个别—一般—个别的辩证运动。' }
      ],
      rewrite: '【定原理】\n矛盾的普遍性与特殊性辩证关系原理指出：矛盾的普遍性即共性，特殊性即个性，任何现实事物的矛盾都是共性和个性的有机统一，共性寓于个性之中，没有离开个性的共性，也没有离开共性的个性。矛盾的特殊性决定事物的不同性质，要求我们具体问题具体分析。这决定了改革既要从个别中把握一般，又要以一般指导个别。\n\n【析材料】\n① 材料中该省先在 3 个县试点，从个别实践中摸清规律，体现了矛盾的特殊性，说明改革必须从具体实际出发，不能一上来就搞"一刀切"。\n② 试点形成的可复制经验上升为全省政策，体现了共性寓于个性之中，说明个别经验能够上升为一般规律，为面上推广提供依据。\n③ 推广中针对不同县域分类施策，体现了普遍性指导与特殊性实际相结合，说明只有把一般要求落到具体条件上，改革才能真正落地。\n\n【升华】\n这启示我们，进一步全面深化改革必须坚持试点先行、由点及面，坚持共性与个性具体的历史的统一。既要以普遍性规律指导全局，又要尊重各地特殊性，因地制宜、分类施策，把制度优势更好转化为治理效能，为中国式现代化提供坚实制度保障。',
      goldSentences: [
        '共性寓于个性之中，没有离开个性的共性，也没有离开共性的个性。',
        '试点—总结—推广，正是由个别到一般、再由一般到个别的辩证运动。',
        '进一步全面深化改革，必须坚持试点先行、由点及面，把制度优势更好转化为治理效能。'
      ],
      nextActions: ['原理内容写全三条', '每个材料点补一句推论', '删掉与设问无关的结尾', '用①②③分点'],
      risk: '无'
    };
  }
  function renderDemo(ctx) {
    ctx = ctx || demoCtx();
    S.subjectId = ctx.subjectId;
    renderSubjectSeg();
    $('in-question').value = ctx.question;
    $('in-material').value = ctx.material || '';
    $('in-answer').value = demoAnswer();
    answerStats();
    S.chat = [];
    var meta = { demo: true, ms: 2600, strictness: 'beijing', injected: pickKnowledge('mayuan', ctx.question), model: '演示' };
    S.last = { ctx: ctx, res: demoResult(), meta: meta };
    renderResult();
    toast('这是演示批改，填了 API Key 后就是真批', 'warn');
  }

  /* ---------------- 历史 ---------------- */
  function saveHistory() {
    if (!S.last) return;
    var L = S.last;
    var item = {
      id: 'h' + Date.now().toString(36),
      ts: Date.now(),
      subjectId: L.ctx.subjectId,
      subjectName: L.ctx.subjectName,
      question: L.ctx.question,
      material: L.ctx.material,
      answer: L.ctx.answer,
      total: L.res.total,
      grade: L.res.grade,
      oneLine: L.res.oneLine,
      res: L.res,
      meta: {
        demo: !!(L.meta && L.meta.demo),
        model: (L.meta && L.meta.model) || '',
        strictness: L.ctx.strictness,
        usage: (L.meta && L.meta.usage) || null,
        cost: (L.meta && L.meta.cost) || null
      },
      deductions: L.res.deductions
    };
    STORE.addHistory(item);
    updateBadges();
  }

  function renderHistory() {
    var all = STORE.getHistory();
    var singles = all.filter(function (h) { return h.type !== 'paper'; });
    var papers = all.filter(function (h) { return h.type === 'paper'; });
    var avg = singles.length ? singles.reduce(function (a, h) { return a + h.total; }, 0) / singles.length : 0;
    var best = singles.length ? Math.max.apply(null, singles.map(function (h) { return h.total; })) : 0;
    var paperAvg = papers.length ? papers.reduce(function (a, h) { return a + h.total; }, 0) / papers.length : 0;
    var totalCost = all.reduce(function (a, h) { return a + ((h.meta && h.meta.cost) || 0); }, 0);

    var subjStat = {};
    singles.forEach(function (h) {
      var n = subjNameOf(h.subjectId);
      if (!subjStat[n]) subjStat[n] = { sum: 0, n: 0 };
      subjStat[n].sum += h.total; subjStat[n].n++;
    });
    var subjHtml = Object.keys(subjStat).map(function (k) {
      var a = subjStat[k].sum / subjStat[k].n;
      return '<div class="kv-item"><span class="k">' + esc(k) + '</span><span>' + a.toFixed(1) + ' 分 / ' + subjStat[k].n + ' 次</span></div>';
    }).join('') || '<div class="hint">还没有分科数据</div>';

    $('stat-cards').innerHTML = [
      { lb: '单题批改', vl: singles.length, sub: '道分析题' },
      { lb: '单题均分', vl: avg ? avg.toFixed(1) : '—', sub: '北京平均约 5 分' },
      { lb: '整卷模拟', vl: papers.length, sub: paperAvg ? '均分 ' + paperAvg.toFixed(1) + ' / 50' : '还没交过整卷' },
      { lb: '最高分', vl: best ? best : '—', sub: '满分 10' },
      { lb: '估算花费', vl: totalCost ? fmtCost(totalCost) : '—', sub: '按 DeepSeek 官网价粗估' }
    ].map(function (x) {
      return '<div class="stat"><div class="lb">' + x.lb + '</div><div class="vl">' + x.vl + '</div><div class="sub">' + x.sub + '</div></div>';
    }).join('') + '<div class="stat"><div class="lb">分科均分</div><div class="kv-list" style="margin-top:4px">' + subjHtml + '</div></div>';

    // 曲线：单题用 10 分制，整卷折成 10 分制（总分÷5）一起看趋势
    var chartList = all.slice(0, 12).map(function (h) {
      return { ts: h.ts, total: h.type === 'paper' ? h.total / 5 : h.total };
    }).reverse();
    drawChart(chartList);

    // 最常扣分点（单题 + 整卷内每题）
    var weak = {};
    function addDed(d) {
      var k = String((d && d.item) || '').trim();
      if (!k) return;
      weak[k] = (weak[k] || 0) + 1;
    }
    singles.forEach(function (h) { (h.deductions || []).forEach(addDed); });
    papers.forEach(function (h) {
      if (!h.paper || !h.paper.results) return;
      h.paper.results.forEach(function (r) { ((r.res && r.res.deductions) || []).forEach(addDed); });
    });
    var weakTop = Object.keys(weak).map(function (k) { return { k: k, n: weak[k] }; })
      .sort(function (a, b) { return b.n - a.n; }).slice(0, 6);
    $('weak-card').innerHTML = weakTop.length
      ? '<div class="card"><div class="card-h"><h2>最常扣分的地方</h2><div class="grow"></div><span class="hint">按全部批改记录统计，前三项改掉至少涨 1 分</span></div>' +
      weakTop.map(function (w, i) {
        return '<div class="kv-item" style="padding:4px 0"><span class="k">' + (i + 1) + '. ' + esc(w.k) + '</span>' +
          '<span class="chip red">' + w.n + ' 次</span></div>';
      }).join('') + '</div>'
      : '';

    $('hist-list').innerHTML = all.length ? all.map(function (h) {
      if (h.type === 'paper') {
        return '<div class="hist-item" data-id="' + h.id + '">' +
          '<div class="sc">' + h.total + '<small>/50</small></div>' +
          '<div class="mid"><div class="q">整卷模拟 · ' + esc(h.question) + '</div>' +
          '<div class="m">' + esc(h.grade) + ' · ' + fmtDate(h.ts) + '</div></div>' +
          '<div class="acts"><button class="btn btn-sm" data-act="open">重看</button><button class="btn btn-sm btn-ghost" data-act="del">删</button></div>' +
          '</div>';
      }
      return '<div class="hist-item" data-id="' + h.id + '">' +
        '<div class="sc">' + h.total + '</div>' +
        '<div class="mid"><div class="q">' + esc((h.question || '').slice(0, 62)) + '</div>' +
        '<div class="m">' + esc(subjNameOf(h.subjectId)) + ' · ' + esc(h.grade || '') + ' · ' + fmtDate(h.ts) + (h.meta && h.meta.demo ? ' · 演示' : '') + '</div></div>' +
        '<div class="acts"><button class="btn btn-sm" data-act="open">重看</button><button class="btn btn-sm btn-ghost" data-act="del">删</button></div>' +
        '</div>';
    }).join('') : '<div class="hint" style="padding:16px 4px">还没有批改记录。去阅卷台写一道题吧。</div>';

    $('hist-list').onclick = function (e) {
      var item = e.target.closest('.hist-item');
      if (!item) return;
      var h = STORE.getHistory().filter(function (x) { return x.id === item.dataset.id; })[0];
      if (!h) return;
      if (e.target.dataset.act === 'del') {
        STORE.removeHistory(h.id); renderHistory(); updateBadges(); toast('已删除');
        return;
      }
      if (h.type === 'paper' && h.paper) {
        S.paper.items = h.paper.items.map(function (x) { return Object.assign({}, x); });
        S.paper.result = h.paper;
        S.paper.elapsed = h.paper.elapsed || 0;
        S.paper.running = false;
        var slots = $('paper-slots');
        if (slots) { slots.dataset.built = ''; slots.innerHTML = ''; }
        switchView('paper');
        renderPaper();
        return;
      }
      S.last = { ctx: { subjectId: h.subjectId, subjectName: h.subjectName, question: h.question, material: h.material, answer: h.answer, strictness: (h.meta && h.meta.strictness) || 'beijing' }, res: h.res, meta: h.meta || {} };
      S.chat = [];
      $('in-question').value = h.question || '';
      $('in-material').value = h.material || '';
      $('in-answer').value = h.answer || '';
      S.subjectId = h.subjectId || 'mayuan';
      renderSubjectSeg(); answerStats();
      switchView('grade');
      renderResult();
    };
  }

  function drawChart(list) {
    var c = $('score-chart');
    if (!c) return;
    var dpr = window.devicePixelRatio || 1;
    var w = c.clientWidth || 600, h = 190;
    c.width = w * dpr; c.height = h * dpr;
    var g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    var padL = 30, padR = 14, padT = 12, padB = 26;
    var iw = w - padL - padR, ih = h - padT - padB;
    g.strokeStyle = '#e6dcc8'; g.lineWidth = 1; g.font = '11px "PingFang SC", sans-serif'; g.fillStyle = '#9a9181';
    for (var v = 0; v <= 10; v += 2.5) {
      var y = padT + ih - ih * (v / 10);
      g.beginPath(); g.moveTo(padL, y); g.lineTo(w - padR, y); g.stroke();
      g.fillText(String(v), 6, y + 4);
    }
    // 北京均分 5
    var y5 = padT + ih - ih * 0.5;
    g.save(); g.setLineDash([5, 4]); g.strokeStyle = '#c33a3f'; g.beginPath(); g.moveTo(padL, y5); g.lineTo(w - padR, y5); g.stroke(); g.restore();
    if (!list.length) {
      g.fillStyle = '#a79c88'; g.font = '13px "PingFang SC", sans-serif';
      g.fillText('还没有数据', padL + 10, padT + ih / 2);
      return;
    }
    var step = list.length > 1 ? iw / (list.length - 1) : 0;
    var pts = list.map(function (h, i) {
      return { x: padL + step * i, y: padT + ih - ih * (h.total / 10), h: h };
    });
    // 面积
    var grad = g.createLinearGradient(0, padT, 0, padT + ih);
    grad.addColorStop(0, 'rgba(164,37,43,.20)'); grad.addColorStop(1, 'rgba(164,37,43,0)');
    g.beginPath(); g.moveTo(pts[0].x, padT + ih);
    pts.forEach(function (p) { g.lineTo(p.x, p.y); });
    g.lineTo(pts[pts.length - 1].x, padT + ih); g.closePath(); g.fillStyle = grad; g.fill();
    // 折线
    g.beginPath(); g.lineWidth = 2; g.strokeStyle = '#a4252b';
    pts.forEach(function (p, i) { i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y); });
    g.stroke();
    pts.forEach(function (p) {
      g.beginPath(); g.arc(p.x, p.y, 3.5, 0, Math.PI * 2); g.fillStyle = '#fffdf7'; g.fill();
      g.lineWidth = 2; g.strokeStyle = '#a4252b'; g.stroke();
    });
    g.fillStyle = '#7c7365'; g.font = '10.5px "PingFang SC", sans-serif';
    pts.forEach(function (p, i) {
      if (list.length > 6 && i % 2) return;
      var d = new Date(p.h.ts);
      g.fillText((d.getMonth() + 1) + '/' + d.getDate(), p.x - 12, h - 8);
    });
  }

  /* ---------------- 导出 ---------------- */
  function exportGrading(L) {
    if (!L) return;
    var r = L.res, ctx = L.ctx;
    var md = [
      '# 北京阅卷组批改单',
      '',
      '- 题型：' + ctx.subjectName + '（10 分）',
      '- 时间：' + new Date().toLocaleString(),
      '- 得分：**' + r.total + ' / 10**（' + r.grade + '）',
      '- 评语：' + r.oneLine,
      '',
      '## 一、设问', ctx.question, '',
      '## 二、材料', ctx.material || '（无）', '',
      '## 三、我的答案', ctx.answer, '',
      '## 四、分项得分',
      '| 部分 | 得分 | 点评 |',
      '| --- | --- | --- |',
      '| 定原理 | ' + r.parts.principle.score + ' / 3 | ' + mdSafe(r.parts.principle.comment) + ' |',
      '| 析材料 | ' + r.parts.analysis.score + ' / 5 | ' + mdSafe(r.parts.analysis.comment) + ' |',
      '| 升华 | ' + r.parts.elevation.score + ' / 2 | ' + mdSafe(r.parts.elevation.comment) + ' |',
      '',
      '## 五、扣分清单', r.deductions.length ? r.deductions.map(function (d) { return '- ' + d.points + ' ' + d.item + '：' + d.reason; }).join('\n') : '- 无',
      '',
      '## 六、逐句批注', r.lineComments.length ? r.lineComments.map(function (c) { return '- 「' + c.quote + '」\n  - 问题：' + c.issue + '\n  - 改法：' + c.fix; }).join('\n') : '- 无',
      '',
      '## 七、还差的采分点', r.missing.map(function (m) { return '- ' + m.point + '：' + m.detail; }).join('\n'),
      '',
      '## 八、高分改写', '', '```', r.rewrite, '```', '',
      '## 九、本次金句', r.goldSentences.map(function (g) { return '- ' + g; }).join('\n'), '',
      '## 十、下一步', r.nextActions.map(function (x) { return '- ' + x; }).join('\n'),
      '',
      '---', '由「京考政治·阅卷组」生成 · 2027 考研政治分析题'
    ].join('\n');
    download('批改_' + ctx.subjectName.replace(/\s/g, '') + '_' + r.total + '分.md', md, 'text/markdown');
    toast('已导出 Markdown', 'ok');
  }
  function download(name, text, mime) {
    var blob = new Blob([text], { type: (mime || 'text/plain') + ';charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }

  /* ================= 金句库 ================= */
  function allSentences() {
    var list = (DATA.sentences || []).slice();
    var seen = {};
    list.forEach(function (s) { seen[STORE.norm(s.text)] = 1; });
    STORE.getFavs().forEach(function (f) {
      if (seen[STORE.norm(f.text)]) return;
      seen[STORE.norm(f.text)] = 1;
      list.push({ id: f.id, subject: f.subject || '我的收藏', topic: f.topic || '', text: f.text, tags: f.tags || [], level: f.level || '自定义', source: f.source || '我的收藏', custom: true });
    });
    return list;
  }
  function renderGoldFilters() {
    var subjects = ['全部'];
    allSentences().forEach(function (s) {
      var n = normSubjLabel(s.subject);
      if (n && subjects.indexOf(n) < 0) subjects.push(n);
    });
    $('gold-subject').innerHTML = subjects.map(function (x) { return '<option value="' + esc(x) + '">' + esc(x) + '</option>'; }).join('');
    var srcs = ['全部来源'];
    (DATA.sentences || []).forEach(function (s) { if (s.source && srcs.indexOf(s.source) < 0) srcs.push(s.source); });
    $('gold-src').innerHTML = srcs.map(function (x) { return '<option value="' + esc(x) + '">' + esc(x) + '</option>'; }).join('');
    $('gold-new-subject').innerHTML = ['马原', '新思想', '史纲', '思修', '当代', '党建', '通用'].map(function (x) { return '<option>' + x + '</option>'; }).join('');
    $('gold-subj-chips').innerHTML = subjects.map(function (x) {
      return '<button class="chip click ' + (S.gold.subject === (x === '全部' ? '' : x) ? 'ink' : '') + '" data-subj="' + esc(x === '全部' ? '' : x) + '">' + esc(x) + '</button>';
    }).join('');
    $('gold-subj-chips').onclick = function (e) {
      var b = e.target.closest('[data-subj]');
      if (!b) return;
      S.gold.subject = b.dataset.subj;
      $('gold-subject').value = b.dataset.subj || '全部';
      renderGold();
    };
    $('gold-subject').onchange = function () { S.gold.subject = this.value === '全部' ? '' : this.value; renderGold(); };
    $('gold-src').onchange = function () { S.gold.src = this.value === '全部来源' ? '' : this.value; renderGold(); };
    $('gold-search').oninput = debounce(function () { S.gold.q = this.value.trim(); renderGold(); }, 150);
    $('gold-onlyfav').onclick = function () {
      S.gold.onlyFav = !S.gold.onlyFav;
      this.classList.toggle('btn-primary', S.gold.onlyFav);
      renderGold();
    };
    $('gold-flash').onclick = function () {
      S.gold.flash = !S.gold.flash;
      this.classList.toggle('btn-primary', S.gold.flash);
      renderGold();
    };
    $('gold-add').onclick = function () {
      var p = $('gold-add-panel');
      p.style.display = p.style.display === 'none' ? 'block' : 'none';
    };
    $('gold-cancel').onclick = function () { $('gold-add-panel').style.display = 'none'; };
    $('gold-save').onclick = function () {
      var text = $('gold-new-text').value.trim();
      if (text.length < 8) { toast('太短了，至少写一句完整的话', 'err'); return; }
      var subject = $('gold-new-subject').value;
      var tags = $('gold-new-tags').value.split(/[,，\s]+/).filter(Boolean);
      STORE.toggleFav({ text: text, subject: subject, tags: tags, source: '手动添加' });
      $('gold-new-text').value = ''; $('gold-new-tags').value = '';
      updateBadges(); renderGold(); toast('已收藏', 'ok');
    };
    $('gold-export').onclick = exportFavs;
  }

  function exportFavs() {
    var favs = STORE.getFavs();
    if (!favs.length) { toast('还没有收藏，先点任意金句的 ☆', 'err'); return; }
    var groups = {};
    favs.forEach(function (f) {
      var k = normSubjLabel(f.subject || '其他');
      (groups[k] = groups[k] || []).push(f.text);
    });
    var lines = ['# 京考政治·金句收藏（' + favs.length + ' 条）', '', '> 导出时间：' + new Date().toLocaleString(), ''];
    Object.keys(groups).forEach(function (k) {
      lines.push('## ' + k, '');
      groups[k].forEach(function (t, i) { lines.push((i + 1) + '. ' + t); });
      lines.push('');
    });
    download('金句收藏_' + new Date().toISOString().slice(0, 10) + '.md', lines.join('\n'), 'text/markdown');
    toast('已导出 ' + favs.length + ' 条收藏', 'ok');
  }
  function normSubjLabel(s) {
    var n = String(s || '');
    if (/马原/.test(n)) return '马原';
    if (/新思想|党建/.test(n)) return '新思想';
    if (/史纲/.test(n)) return '史纲';
    if (/思修/.test(n)) return '思修';
    if (/当代/.test(n)) return '当代';
    if (/通用/.test(n)) return '通用';
    return n || '其他';
  }
  function renderGold() {
    var list = allSentences();
    var q = S.gold.q;
    var favs = STORE.getFavs();
    var favSet = {};
    favs.forEach(function (f) { favSet[STORE.norm(f.text)] = 1; });
    list = list.filter(function (s) {
      if (S.gold.onlyFav && !favSet[STORE.norm(s.text)]) return false;
      if (S.gold.subject && normSubjLabel(s.subject) !== S.gold.subject) return false;
      if (S.gold.src && s.source !== S.gold.src) return false;
      if (q) {
        var hay = (s.text + ' ' + (s.topic || '') + ' ' + (s.tags || []).join(' ') + ' ' + s.subject).toLowerCase();
        if (hay.indexOf(q.toLowerCase()) < 0) return false;
      }
      return true;
    });
    $('gold-count').textContent = list.length + ' 条' + (S.gold.onlyFav ? '（收藏）' : '');
    var grid = $('gold-grid');
    if (!list.length) {
      grid.innerHTML = '<div class="empty" style="grid-column:1/-1"><div class="big">没有匹配的金句</div><p>换个关键词，或点「＋ 加金句」自己存一条。</p></div>';
    } else {
      grid.innerHTML = list.map(function (s) {
        var on = !!favSet[STORE.norm(s.text)];
        return '<div class="gold-card ' + (S.gold.flash ? 'blur' : '') + '" data-text="' + esc(s.text) + '">' +
          '<div class="top"><span class="chip">' + esc(normSubjLabel(s.subject)) + '</span>' +
          (s.level ? '<span class="chip gold">' + esc(s.level) + '</span>' : '') +
          (s.topic ? '<span class="chip">' + esc(s.topic) + '</span>' : '') + '</div>' +
          '<div class="tx">' + esc(s.text) + '</div>' +
          '<div class="foot">' +
          '<button class="btn btn-sm" data-act="use">用一句</button>' +
          '<button class="btn btn-sm btn-ghost" data-act="copy">复制</button>' +
          '<span class="star ' + (on ? 'on' : '') + '" data-act="star" title="收藏">' + (on ? '★' : '☆') + '</span>' +
          '</div></div>';
      }).join('');
    }
    grid.onclick = function (e) {
      var card = e.target.closest('.gold-card');
      if (!card) return;
      var act = e.target.dataset.act;
      var text = card.dataset.text;
      if (S.gold.flash && !act) { card.classList.toggle('reveal'); return; }
      if (act === 'copy') { copy(text); return; }
      if (act === 'star') {
        var out = STORE.toggleFav({ text: text, subject: '我的收藏', tags: [], source: '金句库' });
        updateBadges(); renderGold();
        toast(out.added ? '已收藏' : '已取消', 'ok');
        return;
      }
      if (act === 'use') {
        var ta = $('in-answer');
        var add = (ta.value.trim() ? '\n' : '') + text;
        ta.value += add;
        answerStats();
        switchView('grade');
        toast('已插入到答案末尾', 'ok');
      }
    };
  }

  /* ================= 原理库 ================= */
  function renderPrinciplesFilter() {
    var subjects = ['全部'];
    (DATA.principles || []).forEach(function (p) {
      var n = normSubjLabel(p.subject) + (p.level === '拓展' ? '' : '');
      if (subjects.indexOf(n) < 0) subjects.push(n);
    });
    $('pr-subj-chips').innerHTML = subjects.map(function (x) {
      return '<button class="chip click" data-subj="' + esc(x === '全部' ? '' : x) + '">' + esc(x) + '</button>';
    }).join('');
    $('pr-subj-chips').onclick = function (e) {
      var b = e.target.closest('[data-subj]');
      if (!b) return;
      S.pr.subject = b.dataset.subj;
      renderPrinciples();
    };
    $('pr-search').oninput = debounce(function () { S.pr.q = this.value.trim(); renderPrinciples(); }, 150);
    var expanded = false;
    $('pr-expand').onclick = function () {
      expanded = !expanded;
      this.textContent = expanded ? '全部收起' : '全部展开';
      $$('.principle', $('principle-list')).forEach(function (p) { p.classList.toggle('open', expanded); });
    };
  }
  function renderPrinciples() {
    var q = S.pr.q;
    var list = (DATA.principles || []).filter(function (p) {
      if (S.pr.subject && normSubjLabel(p.subject) !== S.pr.subject) return false;
      if (q) {
        var hay = (p.name + ' ' + (p.keywords || []).join(' ') + ' ' + (p.points || []).join(' ') + ' ' + (p.trigger || '') + ' ' + p.subject).toLowerCase();
        if (hay.indexOf(q.toLowerCase()) < 0) return false;
      }
      return true;
    });
    $$('#pr-subj-chips .chip').forEach(function (b) { b.classList.toggle('ink', (b.dataset.subj || '') === (S.pr.subject || '')); });
    $('pr-count').textContent = list.length + ' 条原理';
    if (!list.length) {
      $('principle-list').innerHTML = '<div class="empty"><div class="big">没有匹配的原理</div><p>换个关键词，或去「资料原文」里翻。</p></div>';
      return;
    }
    $('principle-list').innerHTML = list.map(function (p, i) {
      return '<div class="principle" data-i="' + i + '">' +
        '<div class="ph"><h3>' + esc(p.name) + '</h3>' +
        '<span class="chip">' + esc(normSubjLabel(p.subject)) + '</span>' +
        '<span class="chip ' + (p.level === '拓展' ? '' : 'gold') + '">' + esc(p.level || '必背') + '</span>' +
        '<span class="arrow">▶</span></div>' +
        '<div class="pb">' +
        (p.trigger ? '<div class="trigger"><b>什么时候用：</b>' + esc(p.trigger) + '</div>' : '') +
        (p.keywords && p.keywords.length ? '<div style="margin-bottom:8px">' + p.keywords.map(function (k) { return '<span class="chip gold">' + esc(k) + '</span>'; }).join(' ') + '</div>' : '') +
        (p.points || []).map(function (pt) { return '<p class="pt">' + esc(pt) + '</p>'; }).join('') +
        (p.usage ? '<div class="usage">答题落点：' + esc(p.usage) + '</div>' : '') +
        '<div class="card-actions"><button class="btn btn-sm" data-act="insert">插入我的答案</button>' +
        '<button class="btn btn-sm" data-act="copy">复制原理</button>' +
        '<button class="btn btn-sm btn-ghost" data-act="practice">拿它开练</button></div>' +
        '</div></div>';
    }).join('');
    $('principle-list').onclick = function (e) {
      var card = e.target.closest('.principle');
      if (!card) return;
      var p = list[+card.dataset.i];
      var act = e.target.dataset.act;
      if (!act) { card.classList.toggle('open'); return; }
      if (act === 'copy') { copy(p.name + '\n' + (p.points || []).join('\n')); return; }
      if (act === 'insert') {
        var ta = $('in-answer');
        var txt = '【定原理】材料体现了' + p.name + '。' + (p.points || []).join('').replace(/^[①②③④⑤⑥]\s*/, '');
        ta.value += (ta.value.trim() ? '\n' : '') + '【定原理】材料体现了' + p.name + '。' + (p.points || []).join('');
        answerStats(); switchView('grade');
        toast('已插入定原理段（自己再补"对接设问"那一句）', 'ok');
        return;
      }
      if (act === 'practice') {
        $('in-question').value = '结合材料，运用「' + p.name + '」原理，说明材料中的做法为什么是必要的。';
        $('in-material').value = '';
        S.subjectId = subjIdOf(p.subject) || S.subjectId;
        renderSubjectSeg(); refreshInject(); switchView('grade');
        toast('题目已备好，材料自己贴，答案写完点阅卷');
      }
    };
  }

  /* ================= 押题库 ================= */
  function renderTopicsFilter() {
    var subjects = ['全部'];
    (DATA.topics || []).forEach(function (t) {
      var n = normSubjLabel(t.subject);
      if (subjects.indexOf(n) < 0) subjects.push(n);
    });
    $('topic-subject').innerHTML = subjects.map(function (x) { return '<option value="' + esc(x === '全部' ? '' : x) + '">' + esc(x) + '</option>'; }).join('');
    $('topic-subject').onchange = function () { S.topicSubject = this.value; renderTopics(); };
  }
  function renderTopics() {
    var list = (DATA.topics || []).filter(function (t) { return !S.topicSubject || normSubjLabel(t.subject) === S.topicSubject; });
    $('topic-count').textContent = list.length + ' 个方向';
    if (!list.length) {
      $('topic-grid').innerHTML = '<div class="empty" style="grid-column:1/-1"><div class="big">押题库是空的</div><p>请先让数据代理生成 data/knowledge.json。</p></div>';
      return;
    }
    $('topic-grid').innerHTML = list.map(function (t, i) {
      return '<div class="topic" data-i="' + i + '">' +
        '<div class="top" style="display:flex;gap:6px;flex-wrap:wrap"><span class="chip">' + esc(normSubjLabel(t.subject)) + '</span>' +
        (t.angles || []).map(function (a) { return '<span class="chip gold">' + esc(a) + '</span>'; }).join('') + '</div>' +
        '<h3>' + esc(t.title) + '</h3>' +
        (t.question ? '<div class="q">' + esc(t.question) + '</div>' : '') +
        '<div class="pts">' + (t.points || []).slice(0, 3).map(function (pt) {
          return '<div class="pt"><b>' + esc(pt.label || '要点') + '</b>' + esc(pt.text) + '</div>';
        }).join('') + '</div>' +
        '<div class="foot"><button class="btn btn-sm btn-primary" data-act="practice">就用这题开练</button>' +
        '<button class="btn btn-sm" data-act="more">展开要点</button>' +
        '<button class="btn btn-sm btn-ghost" data-act="copy">复制</button></div>' +
        '</div>';
    }).join('');
    $('topic-grid').onclick = function (e) {
      var card = e.target.closest('.topic');
      if (!card) return;
      var t = list[+card.dataset.i];
      var act = e.target.dataset.act;
      if (act === 'copy') { copy(t.title + '\n' + (t.question || '') + '\n' + (t.points || []).map(function (p) { return (p.label || '') + '：' + p.text; }).join('\n')); return; }
      if (act === 'more') {
        card.querySelector('.pts').innerHTML = (t.points || []).map(function (pt) {
          return '<div class="pt"><b>' + esc(pt.label || '要点') + '</b>' + esc(pt.text) + '</div>';
        }).join('');
        e.target.style.display = 'none';
        return;
      }
      if (act === 'practice') {
        $('in-question').value = t.question || ('结合材料，说明' + t.title + '。');
        $('in-material').value = '';
        S.subjectId = subjIdOf(t.subject) || S.subjectId;
        renderSubjectSeg(); refreshInject(); switchView('grade');
        toast('已把押题设问放进阅卷台，写答案吧');
      }
    };
  }

  /* ================= 答题模板 ================= */
  function renderGuide() {
    if ($('guide-root').dataset.rendered) return;
    $('guide-root').dataset.rendered = '1';
    var G = GUIDE;
    var html = '';
    html += '<div class="card" style="background:linear-gradient(135deg,#fffdf7,#f7f1e2)">' +
      '<div style="font-family:var(--serif);font-size:23px;letter-spacing:.06em">' + esc(G.hero.title) + '</div>' +
      '<div style="font-size:13.5px;color:#6b6253;margin:8px 0 14px;max-width:760px">' + esc(G.hero.sub) + '</div>' +
      '<div class="stat-cards" style="margin-bottom:0">' + G.hero.stats.map(function (s) {
        return '<div class="stat"><div class="lb">' + esc(s.k) + '</div><div class="vl">' + esc(s.v) + '</div><div class="sub">' + esc(s.d) + '</div></div>';
      }).join('') + '</div></div>';

    html += '<div class="guide-grid">' + G.trilogy.map(function (t) {
      return '<div class="card"><div class="guide-step"><div class="n">' + t.no + '</div><div class="c">' +
        '<h4>' + esc(t.title) + ' <span class="chip red">' + esc(t.score) + '</span> <span class="chip">' + esc(t.time) + '</span></h4>' +
        '<p>' + esc(t.what) + '</p>' +
        t.how.map(function (h) { return '<div style="font-size:13px;color:#5a5344;padding-left:2px;line-height:1.9">· ' + esc(h) + '</div>'; }).join('') +
        '<div style="margin-top:10px"><div class="chip green">这样写（' + (t.title === '定原理' ? '8 分' : t.title === '析材料' ? '8 分' : '8 分') + '）</div>' +
        '<div class="mono-box" style="margin-top:6px">' + esc(t.good) + '</div>' +
        '<div class="chip red" style="margin-top:10px">别这样写（0.5 分）</div>' +
        '<div class="mono-box" style="margin-top:6px;color:#8a6a62">' + esc(t.bad) + '</div></div>' +
        '</div></div></div>';
    }).join('') + '</div>';

    html += '<div class="card"><div class="card-h"><h2>各学科专用骨架</h2></div>' +
      G.subjects.map(function (s) {
        return '<div style="padding:12px 0;border-bottom:1px dashed var(--line-2)">' +
          '<div style="font-family:var(--serif);font-size:15.5px;margin-bottom:8px">' + esc(s.subject) + '</div>' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">' + s.structure.map(function (x) {
            return '<span class="chip gold">' + esc(x) + '</span>';
          }).join('') + '</div>' +
          s.tips.map(function (x) { return '<div style="font-size:13px;color:#5a5344;line-height:1.9">· ' + esc(x) + '</div>'; }).join('') +
          '</div>';
      }).join('') + '</div>';

    html += '<div class="card"><div class="card-h"><h2>万能模块</h2><span class="hint">背下来直接套，注意替换 ××</span></div>' +
      G.universal.map(function (u, i) {
        return '<div style="margin-bottom:12px"><div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">' +
          '<b style="font-family:var(--serif);font-size:14.5px">' + esc(u.name) + '</b>' +
          '<button class="btn btn-sm" data-copy="' + i + '">复制</button></div>' +
          '<div class="mono-box">' + esc(u.text) + '</div></div>';
      }).join('') + '</div>';

    html += '<div class="card"><div class="card-h"><h2>北京阅卷组扣分表</h2><span class="hint">照着改，比背十篇范文管用</span></div>' +
      '<div style="overflow:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">' +
      '<thead><tr style="background:#f6efdf"><th style="text-align:left;padding:8px 10px">扣分项</th><th style="text-align:left;padding:8px 10px">扣多少</th><th style="text-align:left;padding:8px 10px">说明</th></tr></thead><tbody>' +
      G.rubric.map(function (r) {
        return '<tr style="border-bottom:1px solid var(--line-2)"><td style="padding:8px 10px;color:#5a5344">' + esc(r.item) + '</td>' +
          '<td style="padding:8px 10px;color:var(--red);white-space:nowrap">' + esc(r.points) + '</td>' +
          '<td style="padding:8px 10px;color:#7a7161">' + esc(r.note) + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';

    html += '<div class="card"><div class="card-h"><h2>考场动作清单</h2></div>' +
      G.exam.map(function (x) { return '<div style="font-size:13.5px;color:#4d4639;line-height:1.95;padding:3px 0">· ' + esc(x) + '</div>'; }).join('') +
      '</div>';

    $('guide-root').innerHTML = html;
    $('guide-root').onclick = function (e) {
      var b = e.target.closest('[data-copy]');
      if (!b) return;
      copy(G.universal[+b.dataset.copy].text);
    };
  }

  /* ================= 资料原文 ================= */
  function renderSources() {
    if ($('src-list').dataset.rendered) return;
    $('src-list').dataset.rendered = '1';
    if (!SOURCES.length) {
      $('src-list').innerHTML = '<div class="hint">资料原文还没生成（跑 tools/embed_data.py）。</div>';
      return;
    }
    $('src-list').innerHTML = SOURCES.map(function (s) {
      return '<div class="src-card" data-id="' + esc(s.id) + '"><div class="t">' + esc(s.title) + '</div>' +
        '<div class="m">' + s.pages + ' 页 · ' + s.chars + ' 字</div></div>';
    }).join('');
    $('src-list').onclick = function (e) {
      var c = e.target.closest('.src-card');
      if (!c) return;
      var s = SOURCES.filter(function (x) { return x.id === c.dataset.id; })[0];
      if (!s) return;
      $$('.src-card').forEach(function (x) { x.classList.toggle('act', x === c); });
      $('src-view').textContent = s.text;
      $('src-view').scrollTop = 0;
    };
  }

  /* ================= 设置 ================= */
  function fillSettings() {
    var s = settings();
    $('set-key').value = s.key || '';
    $('set-base').value = s.baseUrl;
    $('set-model').value = s.model;
    $('set-mode').value = s.mode;
    $('set-temp').value = s.temperature;
    $('set-maxtok').value = s.maxTokens;
    $('set-extra').value = s.extra || '';
    $('set-demo').checked = !!s.demo;
    $('set-reasoning').checked = !!s.showReasoning;
    var eff = API.effectiveMode(s);
    $('mode-hint').textContent = eff === 'direct'
      ? '当前是线上环境：浏览器直接请求 DeepSeek（手机需能访问 api.deepseek.com）'
      : '当前是本机环境：请求经 server.py 代理转发（双击 启动.bat 使用）';
    renderStrictSeg();
    updateStatus();
  }
  function renderStrictSeg() {
    var s = settings();
    $('set-strictness').innerHTML = Object.keys(PROMPTS.STRICTNESS).map(function (k) {
      var x = PROMPTS.STRICTNESS[k];
      return '<button data-k="' + k + '" class="' + (s.strictness === k ? 'active' : '') + '">' + x.name + '</button>';
    }).join('');
    $('strict-desc').textContent = (PROMPTS.STRICTNESS[s.strictness] || {}).desc || '';
    $('set-strictness').onclick = function (e) {
      var b = e.target.closest('button[data-k]');
      if (!b) return;
      STORE.saveSettings({ strictness: b.dataset.k });
      renderStrictSeg();
      toast('阅卷尺度：' + PROMPTS.STRICTNESS[b.dataset.k].name);
    };
  }
  function bindSettings() {
    $('btn-save-set').onclick = function () {
      STORE.saveSettings({
        key: $('set-key').value.trim(),
        baseUrl: $('set-base').value.trim() || 'https://api.deepseek.com',
        model: $('set-model').value,
        mode: $('set-mode').value,
        temperature: parseFloat($('set-temp').value) || 0.3,
        maxTokens: parseInt($('set-maxtok').value, 10) || 4096,
        extra: $('set-extra').value,
        demo: $('set-demo').checked,
        showReasoning: $('set-reasoning').checked
      });
      updateStatus();
      toast('设置已保存', 'ok');
    };
    $('btn-test').onclick = function () {
      var s = Object.assign(settings(), {
        key: $('set-key').value.trim(),
        baseUrl: $('set-base').value.trim() || 'https://api.deepseek.com',
        mode: $('set-mode').value
      });
      $('test-out').textContent = '测试中…';
      API.testConnection(s).then(function (r) {
        $('test-out').textContent = r.msg;
        toast(r.ok ? '连接成功' : '连接失败', r.ok ? 'ok' : 'err');
      });
    };
    $('btn-export').onclick = function () {
      download('京考政治数据备份_' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(STORE.exportAll(), null, 1), 'application/json');
    };
    $('btn-show-key').onclick = function () {
      var k = $('set-key');
      var show = k.type === 'password';
      k.type = show ? 'text' : 'password';
      this.textContent = show ? '隐藏' : '显示';
    };
    $('btn-import').onclick = function () { $('file-import').click(); };
    $('file-import').onchange = function () {
      var f = this.files[0];
      if (!f) return;
      var fr = new FileReader();
      fr.onload = function () {
        try {
          STORE.importAll(JSON.parse(fr.result), true);
          updateBadges(); renderGold(); fillSettings();
          toast('导入成功（合并模式）', 'ok');
        } catch (e) { toast('导入失败：' + e.message, 'err'); }
      };
      fr.readAsText(f);
    };
    $('btn-wipe').onclick = function () {
      if (!confirm('清空后金句收藏和成绩单都没了，确定？建议先导出。')) return;
      STORE.wipe(); updateBadges(); renderGold(); fillSettings();
      toast('已清空本机数据');
    };
  }

  /* ================= 整卷模拟（34—38 题） ================= */
  var PAPER_KEY = 'zz2027_paper_v1';

  function paperDefaultItems() {
    return SUBJ.map(function (s) { return { subjectId: s.id, question: '', material: '', answer: '' }; });
  }
  function loadPaperItems() {
    try {
      var raw = localStorage.getItem(PAPER_KEY);
      if (raw) {
        var arr = JSON.parse(raw);
        if (Array.isArray(arr) && arr.length === SUBJ.length) return arr;
      }
    } catch (e) { }
    return paperDefaultItems();
  }
  function savePaperItems() {
    try { localStorage.setItem(PAPER_KEY, JSON.stringify(S.paper.items)); } catch (e) { }
  }
  function paperSec() {
    return S.paper.elapsed + (S.paper.running ? Math.floor((Date.now() - S.paper.t0) / 1000) : 0);
  }
  function fmtClock(t) {
    var mm = Math.floor(t / 60), ss = t % 60;
    return (mm < 10 ? '0' : '') + mm + ':' + (ss < 10 ? '0' : '') + ss;
  }
  function paperTimerTick() {
    var el = $('paper-timer');
    if (!el) return;
    var t = paperSec();
    el.textContent = fmtClock(t);
    el.className = t > 100 * 60 ? 'over' : '';
  }
  function paperTimerToggle() {
    if (S.paper.running) {
      S.paper.elapsed = paperSec();
      S.paper.running = false;
      clearInterval(S.paper.timer);
      S.paper.timer = null;
      var b1 = $('paper-timer-toggle'); if (b1) b1.textContent = '继续计时';
    } else {
      S.paper.running = true;
      S.paper.t0 = Date.now();
      clearInterval(S.paper.timer);
      S.paper.timer = setInterval(paperTimerTick, 1000);
      var b2 = $('paper-timer-toggle'); if (b2) b2.textContent = '暂停计时';
    }
    paperTimerTick();
  }
  function paperTimerReset() {
    clearInterval(S.paper.timer);
    S.paper.timer = null;
    S.paper.running = false;
    S.paper.elapsed = 0;
    var b = $('paper-timer-toggle'); if (b) b.textContent = '开始计时';
    paperTimerTick();
  }

  function renderPaper() {
    var box = $('paper-slots');
    if (!box) return;
    if (!box.dataset.built) {
      box.dataset.built = '1';
      box.innerHTML = SUBJ.map(function (s, i) {
        return '<div class="paper-slot" data-i="' + i + '">' +
          '<div class="ps-head">' +
          '<span class="ps-no">' + s.code + '</span><b>' + s.name + '</b>' +
          '<span class="chip">' + s.full + '</span>' +
          '<span class="ps-count" data-count="' + i + '">0 字</span>' +
          '<button class="btn btn-sm btn-ghost" data-act="toggle">展开</button>' +
          '</div>' +
          '<div class="ps-body">' +
          '<div class="field"><label>设问</label><textarea data-f="question" data-i="' + i + '" rows="2" placeholder="这道题的设问……"></textarea></div>' +
          '<div class="field"><label>材料（可留空）</label><textarea data-f="material" data-i="' + i + '" rows="2" placeholder="材料原文……"></textarea></div>' +
          '<div class="field"><label>我的答案</label><textarea data-f="answer" data-i="' + i + '" rows="5" placeholder="定原理 → 析材料 → 升华……"></textarea></div>' +
          '</div></div>';
      }).join('');
      box.onclick = function (e) {
        var b = e.target.closest('[data-act="toggle"]');
        if (!b) return;
        var slot = b.closest('.paper-slot');
        slot.classList.toggle('open');
        b.textContent = slot.classList.contains('open') ? '收起' : '展开';
      };
      box.addEventListener('input', function (e) {
        var t = e.target;
        if (!t.dataset || !t.dataset.f) return;
        var i = +t.dataset.i, f = t.dataset.f;
        S.paper.items[i][f] = t.value;
        updatePaperCount(i);
        savePaperItemsDebounced();
      });
    }
    S.paper.items.forEach(function (it, i) {
      var q = box.querySelector('textarea[data-f="question"][data-i="' + i + '"]');
      var m = box.querySelector('textarea[data-f="material"][data-i="' + i + '"]');
      var a = box.querySelector('textarea[data-f="answer"][data-i="' + i + '"]');
      if (q && q.value !== it.question) q.value = it.question || '';
      if (m && m.value !== it.material) m.value = it.material || '';
      if (a && a.value !== it.answer) a.value = it.answer || '';
      updatePaperCount(i);
    });
    paperTimerTick();
    var b = $('paper-timer-toggle');
    if (b) b.textContent = S.paper.running ? '暂停计时' : (S.paper.elapsed > 0 ? '继续计时' : '开始计时');
    if (S.paper.result) renderPaperResult(S.paper.result);
  }
  function updatePaperCount(i) {
    var el = document.querySelector('[data-count="' + i + '"]');
    if (!el) return;
    var chk = PROMPTS.localCheck(S.paper.items[i].answer, S.paper.items[i].question + '\n' + S.paper.items[i].material);
    el.textContent = chk.chars + ' 字';
    el.className = 'ps-count ' + (chk.chars >= 180 ? 'ok' : (chk.chars > 0 ? 'warn' : ''));
  }
  var savePaperItemsDebounced = debounce(savePaperItems, 400);

  function renderPaperMsg(msg) {
    var box = $('paper-result');
    if (!box) return;
    box.innerHTML = '<div class="card"><div class="warn-box">' + esc(msg) + '</div></div>';
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function paperGradeOf(t) {
    if (t >= 45) return '一类卷 · 稳过线';
    if (t >= 40) return '二类卷 · 有竞争力';
    if (t >= 32) return '三类卷 · 中游';
    if (t >= 25) return '四类卷 · 危险';
    return '五类卷 · 不及格';
  }

  function gradePaper() {
    if (S.paper.busy) return;
    var s = settings();
    var targets = [];
    S.paper.items.forEach(function (it, i) {
      var cx = {
        subjectId: it.subjectId,
        subjectName: subjectOf(it.subjectId).code + ' ' + subjectOf(it.subjectId).name,
        question: (it.question || '').trim(),
        material: (it.material || '').trim(),
        answer: (it.answer || '').trim(),
        strictness: s.strictness
      };
      if (cx.question && cx.answer) targets.push({ index: i, ctx: cx });
    });
    if (!targets.length) { toast('至少写一道完整题（设问＋答案）再交卷', 'err'); return; }
    if (s.demo) { toast('演示模式不支持整卷批改，请填好 API Key 再交卷', 'err'); return; }
    if (!s.key) { renderPaperMsg('整卷批改需要 API Key：到「设置」填好后再回来交卷。'); return; }

    S.paper.busy = true;
    if (S.paper.running) paperTimerToggle();
    var usageTotal = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
    function addUsage(u) {
      if (!u) return;
      usageTotal.prompt_tokens += u.prompt_tokens || 0;
      usageTotal.completion_tokens += u.completion_tokens || 0;
      usageTotal.total_tokens += u.total_tokens || ((u.prompt_tokens || 0) + (u.completion_tokens || 0));
    }
    var results = [];
    var bar = $('paper-progress-bar'), prog = $('paper-progress');
    setLoading(true, '整卷批改：共 ' + targets.length + ' 题，逐题批改中…');

    function finish() {
      results.sort(function (a, b) { return a.index - b.index; });
      var total = results.reduce(function (a, r) { return a + r.res.total; }, 0);
      var paper = {
        ts: Date.now(),
        items: JSON.parse(JSON.stringify(S.paper.items)),
        results: results,
        total: Math.round(total * 10) / 10,
        max: 50,
        grade: paperGradeOf(total),
        meta: { model: s.model, usage: usageTotal, cost: costOf(usageTotal, s.model), strictness: s.strictness },
        elapsed: paperSec()
      };
      if (prog) prog.textContent = '正在写卷面总评…';
      API.chatOnce(PROMPTS.buildPaperSummaryMessages(paper), s).then(function (out) {
        paper.summary = (out.content || '').trim();
        addUsage(out.usage);
        paper.meta.cost = costOf(usageTotal, s.model);
        done();
      }).catch(function () {
        paper.summary = '（卷面总评生成失败，但各题成绩有效。）';
        done();
      });
      function done() {
        setLoading(false);
        S.paper.busy = false;
        if (prog) prog.textContent = '已完成 · 用时 ' + fmtClock(paper.elapsed);
        S.paper.result = paper;
        renderPaperResult(paper);
        savePaperHistory(paper);
        toast('整卷完成：' + paper.total + ' / 50 · ' + paper.grade, total >= 40 ? 'ok' : '');
      }
    }

    (function step(k) {
      if (k >= targets.length) { finish(); return; }
      var t = targets[k];
      if (prog) prog.textContent = '正在批改 ' + t.ctx.subjectName + '（' + (k + 1) + ' / ' + targets.length + '）';
      if (bar) bar.style.width = Math.round(k / targets.length * 100) + '%';
      var inj = pickKnowledge(t.ctx.subjectId, t.ctx.question + '\n' + t.ctx.material);
      gradeOne(t.ctx, s, inj, {}).then(function (out) {
        addUsage(out.usage);
        results.push({ index: t.index, subjectId: t.ctx.subjectId, subjectName: t.ctx.subjectName, question: t.ctx.question, res: out.res, ms: out.ms });
        if (bar) bar.style.width = Math.round((k + 1) / targets.length * 100) + '%';
        step(k + 1);
      }).catch(function (e) {
        setLoading(false);
        S.paper.busy = false;
        renderPaperMsg('第 ' + (k + 1) + ' 题批改失败：' + ((e && e.message) || '调用失败') + '。已完成的题目可以重新交卷。');
        toast('整卷批改中断', 'err');
      });
    })(0);
  }

  function paperWeakPoints(paper) {
    var agg = {};
    paper.results.forEach(function (r) {
      (r.res.missing || []).forEach(function (m) {
        var k = m.point || m.detail;
        if (!k) return;
        if (!agg[k]) agg[k] = { n: 0, detail: m.detail || '' };
        agg[k].n++;
      });
    });
    return Object.keys(agg).map(function (k) { return { point: k, n: agg[k].n, detail: agg[k].detail }; })
      .sort(function (a, b) { return b.n - a.n; }).slice(0, 8);
  }

  function renderPaperResult(paper) {
    var box = $('paper-result');
    if (!box) return;
    var rows = SUBJ.map(function (s, i) {
      var r = null;
      paper.results.forEach(function (x) { if (x.index === i) r = x; });
      if (!r) {
        return '<div class="pq-row miss"><span class="pq-no">' + s.code + '</span><b>' + s.name + '</b>' +
          '<span class="pq-sc">未答</span><span class="pq-one">空着交直接 0 分——考场上不会的题也要写学科总论捡 1—2 分。</span></div>';
      }
      var pct = Math.round(r.res.total / 10 * 100);
      return '<div class="pq-row"><span class="pq-no">' + s.code + '</span><b>' + s.name + '</b>' +
        '<span class="pq-sc">' + r.res.total + ' <s>/ 10</s></span>' +
        '<div class="pq-bar"><i class="' + (r.res.total >= 7.5 ? '' : r.res.total >= 5 ? 'warn' : 'bad') + '" style="width:' + pct + '%"></i></div>' +
        '<span class="pq-one">' + esc(r.res.oneLine) + '</span></div>';
    }).join('');

    var weak = paperWeakPoints(paper);
    var weakHtml = weak.length ? '<div class="block"><div class="block-h">整卷失分点 TOP<span class="side">按出现次数排序，优先补前三个</span></div>' +
      weak.map(function (w, i) {
        return '<div class="missing-item"><span class="k">' + (i + 1) + '</span><span class="v"><b>' + esc(w.point) + '</b>' +
          (w.n > 1 ? ' <span class="chip red">' + w.n + ' 题</span>' : '') +
          (w.detail ? '<div style="color:#7a7161;font-size:12.5px">' + esc(w.detail) + '</div>' : '') + '</span></div>';
      }).join('') + '</div>' : '';

    box.innerHTML =
      '<div class="card">' +
      '<div class="score-hero">' +
      '<div class="score-num">' + (paper.total % 1 === 0 ? paper.total : paper.total.toFixed(1)) + '<small> / 50</small></div>' +
      '<div class="score-meta"><div class="grade">' + esc(paper.grade) + '</div>' +
      '<div class="ol">用时 ' + fmtClock(paper.elapsed || 0) + ' · 已答 ' + paper.results.length + ' / 5 题' +
      (paper.meta && paper.meta.usage ? ' · ' + (paper.meta.usage.total_tokens || 0) + ' tokens · 约 ' + fmtCost(paper.meta.cost) : '') + '</div></div>' +
      '<div class="seal">卷</div></div>' +
      '<div class="pq-list">' + rows + '</div>' +
      (paper.summary ? '<div class="block"><div class="block-h">卷面总评</div><div class="rewrite" style="font-size:14px">' + esc(paper.summary) + '</div></div>' : '') +
      weakHtml +
      '<div class="actions-row">' +
      '<button class="btn" data-act="copy-paper">复制卷面总评</button>' +
      '<button class="btn" data-act="export-paper">导出整卷批改单</button>' +
      '<button class="btn btn-ghost" data-act="close-paper">收起</button>' +
      '</div></div>';
    box.onclick = function (e) {
      var b = e.target.closest('[data-act]');
      if (!b) return;
      var act = b.dataset.act;
      if (act === 'copy-paper') copy((paper.summary || '') + '\n\n' + paper.results.map(function (r) { return r.subjectName + '：' + r.res.total + '/10 ' + r.res.oneLine; }).join('\n'));
      else if (act === 'export-paper') exportPaper(paper);
      else if (act === 'close-paper') box.innerHTML = '';
    };
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function savePaperHistory(paper) {
    STORE.addHistory({
      id: 'p' + Date.now().toString(36),
      type: 'paper',
      ts: paper.ts,
      subjectId: null,
      subjectName: '整卷模拟',
      question: '34—38 题整卷（已答 ' + paper.results.length + ' 题）',
      total: paper.total,
      max: 50,
      grade: paper.grade,
      paper: paper,
      deductions: [],
      meta: paper.meta
    });
    updateBadges();
  }

  function exportPaper(paper) {
    var md = ['# 整卷模拟批改单（满分 50）', '', '- 得分：**' + paper.total + ' / 50**（' + paper.grade + '）', '- 用时：' + fmtClock(paper.elapsed || 0), ''];
    SUBJ.forEach(function (s, i) {
      var r = null;
      paper.results.forEach(function (x) { if (x.index === i) r = x; });
      md.push('## ' + s.code + ' ' + s.name);
      if (!r) { md.push('未作答', ''); return; }
      md.push('- 得分：' + r.res.total + ' / 10（' + r.res.grade + '）');
      md.push('- 评语：' + r.res.oneLine);
      md.push('- 缺：' + (r.res.missing || []).map(function (m) { return m.point; }).join('；'));
      md.push('');
    });
    md.push('## 卷面总评', '', paper.summary || '（无）', '');
    md.push('## 整卷失分点 TOP', '');
    paperWeakPoints(paper).forEach(function (w) { md.push('- ' + w.point + (w.n > 1 ? '（' + w.n + ' 题）' : '')); });
    download('整卷批改_' + new Date().toISOString().slice(0, 10) + '_' + paper.total + '分.md', md.join('\n'), 'text/markdown');
    toast('已导出整卷批改单', 'ok');
  }

  function bindPaper() {
    $('btn-paper-grade').onclick = gradePaper;
    $('paper-timer-toggle').onclick = paperTimerToggle;
    $('paper-timer-reset').onclick = paperTimerReset;
    $('btn-paper-expand').onclick = function () {
      var slots = $$('#paper-slots .paper-slot');
      var anyClosed = slots.some(function (s) { return !s.classList.contains('open'); });
      slots.forEach(function (s) {
        s.classList.toggle('open', anyClosed);
        var b = s.querySelector('[data-act="toggle"]');
        if (b) b.textContent = anyClosed ? '收起' : '展开';
      });
      this.textContent = anyClosed ? '全部收起' : '全部展开';
    };
    $('btn-paper-clear').onclick = function () {
      if (!confirm('清空整卷（5 题的设问/材料/答案和计时）？')) return;
      S.paper.items = paperDefaultItems();
      S.paper.result = null;
      paperTimerReset();
      savePaperItems();
      $('paper-slots').dataset.built = '';
      $('paper-slots').innerHTML = '';
      $('paper-result').innerHTML = '';
      $('paper-progress').textContent = '';
      $('paper-progress-bar').style.width = '0%';
      renderPaper();
      toast('已清空整卷');
    };
  }

  /* ================= 绑定与初始化 ================= */
  function bindGrade() {
    ['in-question', 'in-material'].forEach(function (id) {
      $(id).addEventListener('input', debounce(function () { refreshInject(); saveDraft(); }, 350));
    });
    $('in-answer').addEventListener('input', debounce(function () { answerStats(); saveDraft(); }, 200));
    $('in-answer').addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); doGrade(); }
    });
    $('btn-grade').onclick = doGrade;
    $('btn-save-draft').onclick = function () { saveDraft(); toast('草稿已保存', 'ok'); };
    $('btn-demo').onclick = function () { renderDemo(demoCtx()); };
    $('btn-clear-q').onclick = function () {
      $('in-question').value = ''; $('in-material').value = '';
      refreshInject(); answerStats(); saveDraft();
    };
    $('btn-ai-q').onclick = aiQuestion;
    $('btn-pick-topic').onclick = function () { switchView('topics'); toast('挑一个方向，点「就用这题开练」'); };
  }

  function saveDraft() {
    STORE.saveDraft({
      subjectId: S.subjectId,
      question: $('in-question').value,
      material: $('in-material').value,
      answer: $('in-answer').value,
      ts: Date.now()
    });
  }
  function loadDraft() {
    var d = STORE.getDraft();
    if (!d) return;
    S.subjectId = d.subjectId || 'mayuan';
    $('in-question').value = d.question || '';
    $('in-material').value = d.material || '';
    $('in-answer').value = d.answer || '';
  }

  function aiQuestion() {
    var s = settings();
    if (!s.key && !s.demo) { toast('AI 押题需要 API Key，先去设置里填', 'err'); switchView('settings'); return; }
    var subj = subjectOf(S.subjectId);
    $('btn-ai-q').disabled = true;
    $('btn-ai-q').textContent = '命题中…';
    var settings2 = Object.assign({}, s, { demo: false });
    API.chatOnce(PROMPTS.buildQuestionMessages({ subjectId: S.subjectId, topicTitle: '' }), settings2).then(function (out) {
      var j = API.parseJsonLoose(out.content || '');
      $('in-material').value = j.material || '';
      $('in-question').value = j.question || '';
      refreshInject(); answerStats(); saveDraft();
      toast('已押一题：' + (j.note || subj.name), 'ok');
    }).catch(function (e) {
      toast('押题失败：' + e.message, 'err');
    }).finally(function () {
      $('btn-ai-q').disabled = false;
      $('btn-ai-q').textContent = 'AI 押一题';
    });
  }

  function init() {
    bindNav();
    renderSubjectSeg();
    loadDraft();
    bindGrade();
    bindPaper();
    renderGoldFilters();
    renderPrinciplesFilter();
    renderTopicsFilter();
    renderGuide();
    renderSources();
    bindSettings();
    fillSettings();
    answerStats();
    refreshInject();
    updateBadges();
    updateStatus();
    renderChatLog();
    // 初始视图（支持 #gold / #history 深链）
    var ALL_VIEWS = ['grade', 'paper', 'gold', 'principles', 'topics', 'templates', 'history', 'sources', 'settings'];
    S.paper = { items: loadPaperItems(), elapsed: 0, running: false, t0: 0, result: null, busy: false, timer: null };
    var h = (location.hash || '').slice(1);
    switchView(ALL_VIEWS.indexOf(h) >= 0 ? h : 'grade');
    window.addEventListener('hashchange', function () {
      var x = (location.hash || '').slice(1);
      if (ALL_VIEWS.indexOf(x) >= 0 && x !== S.view) switchView(x);
    });
    // resize 重画图
    var rz = debounce(function () { if (S.view === 'history') drawChart(STORE.getHistory().slice(0, 12).reverse()); }, 200);
    window.addEventListener('resize', rz);
    // 首次提示
    if (!settings().key) {
      setTimeout(function () { toast('还没配置 DeepSeek Key：可以先点「演示批改」看效果', 'warn'); }, 900);
    }
    // 自检钩子（?selftest=1 时直接渲染一份演示批改，方便排查渲染问题）
    if (/[?&]selftest/.test(location.search)) {
      renderDemo(demoCtx());
    }
    // 手机端：注册离线缓存（PWA），加到桌面后像 App 一样打开
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(function () { });
    }
    // 断网提示
    window.addEventListener('offline', function () {
      updateStatus();
      toast('已断网：金句/原理/押题还能看，批改需要联网', 'warn');
    });
    window.addEventListener('online', function () {
      updateStatus();
      toast('网络恢复了', 'ok');
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
