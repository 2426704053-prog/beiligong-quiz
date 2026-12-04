/* ============================================================
 * DeepSeek API 客户端：流式 + 非流式 + 连接测试 + JSON 宽松解析
 * 默认走本地代理 /api/chat（解决浏览器 CORS，Key 只在本地转发）
 * ============================================================ */
window.ZZ_API = (function () {
  'use strict';

  /* 连接方式自动判定：
   * - 本机（127.0.0.1 / localhost / file://）走 server.py 代理，解决 CORS
   * - 部署到 GitHub Pages 等线上环境时自动走浏览器直连（DeepSeek 接口支持 CORS）
   */
  function isLocalHost() {
    if (location.protocol === 'file:') return true;
    return /^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname);
  }
  function effectiveMode(settings) {
    var m = (settings && settings.mode) || 'auto';
    if (m === 'direct') return 'direct';
    if (m === 'proxy') return isLocalHost() ? 'proxy' : 'direct';
    return isLocalHost() ? 'proxy' : 'direct';   // auto
  }

  function endpoint(settings) {
    if (effectiveMode(settings) === 'direct') {
      return String(settings.baseUrl || '').replace(/\/+$/, '') + '/chat/completions';
    }
    return '/api/chat';
  }

  function headers(settings, stream) {
    var h = { 'Content-Type': 'application/json' };
    if (effectiveMode(settings) === 'direct') {
      h['Authorization'] = 'Bearer ' + settings.key;
    } else {
      h['x-api-key'] = settings.key || '';
      h['x-base-url'] = String(settings.baseUrl || '').replace(/\/+$/, '');
      if (stream) h['Accept'] = 'text/event-stream';
    }
    return h;
  }

  function payload(settings, messages, stream) {
    var p = {
      model: settings.model || 'deepseek-chat',
      messages: messages,
      temperature: typeof settings.temperature === 'number' ? settings.temperature : 0.3,
      max_tokens: settings.maxTokens || 4096,
      stream: !!stream
    };
    if (stream) p.stream_options = { include_usage: true };
    return p;
  }

  /* ---------- 流式 ---------- */
  function chatStream(messages, settings, handlers) {
    handlers = handlers || {};
    var ctrl = new AbortController();
    var timedOut = false;
    var timer = setTimeout(function () { timedOut = true; ctrl.abort(); }, 180000);
    var full = '', reasoning = '';
    var usage = null;
    var started = Date.now();

    return fetch(endpoint(settings), {
      method: 'POST',
      headers: headers(settings, true),
      body: JSON.stringify(payload(settings, messages, true)),
      signal: ctrl.signal
    }).then(function (res) {
      if (!res.ok) {
        return res.text().then(function (t) {
          throw new Error(httpError(res.status, t));
        });
      }
      if (!res.body || !res.body.getReader) {
        return res.json().then(function (j) {
          var msg = j.choices && j.choices[0] && j.choices[0].message || {};
          full = msg.content || '';
          reasoning = msg.reasoning_content || '';
          if (handlers.onDelta && full) handlers.onDelta(full);
          if (handlers.onDone) handlers.onDone({ content: full, reasoning: reasoning, usage: j.usage || null, ms: Date.now() - started });
        });
      }
      var reader = res.body.getReader();
      var decoder = new TextDecoder('utf-8');
      var buf = '';
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) {
            if (handlers.onDone) handlers.onDone({ content: full, reasoning: reasoning, usage: usage, ms: Date.now() - started });
            return;
          }
          buf += decoder.decode(r.value, { stream: true });
          var parts = buf.split('\n');
          buf = parts.pop();
          parts.forEach(function (line) {
            line = line.trim();
            if (!line || line.indexOf('data:') !== 0) return;
            var data = line.slice(5).trim();
            if (!data || data === '[DONE]') return;
            try {
              var j = JSON.parse(data);
              if (j.usage) { usage = j.usage; if (handlers.onUsage) handlers.onUsage(j.usage); }
              var ch = j.choices && j.choices[0];
              if (!ch) return;
              var d = ch.delta || {};
              if (d.reasoning_content) {
                reasoning += d.reasoning_content;
                if (handlers.onReasoning) handlers.onReasoning(d.reasoning_content, reasoning);
              }
              if (d.content) {
                full += d.content;
                if (handlers.onDelta) handlers.onDelta(d.content, full);
              }
            } catch (e) { /* 忽略半包 */ }
          });
          return pump();
        });
      }
      return pump();
    }).catch(function (err) {
      clearTimeout(timer);
      if (err && err.name === 'AbortError') {
        if (handlers.onError) handlers.onError(new Error(timedOut ? '请求超时（180 秒），可改用 deepseek-chat 或减少素材注入' : '请求已中止'));
      } else if (err && /Failed to fetch|NetworkError|Load failed|network/i.test(err.message || '')) {
        if (handlers.onError) handlers.onError(new Error(
          '网络请求失败：连不上 AI 接口。\n' +
          '· 线上/手机：确认手机网络能访问 api.deepseek.com，设置里的 Base URL 为 https://api.deepseek.com；\n' +
          '· 本机：请双击「启动.bat」，从黑窗口打开的网址使用（本机代理模式）。'
        ));
      } else if (handlers.onError) handlers.onError(err);
    }).finally(function () { clearTimeout(timer); });
  }

  function chatOnce(messages, settings) {
    var p = payload(settings, messages, false);
    var url = endpoint(settings);
    return fetch(url, {
      method: 'POST',
      headers: headers(settings, false),
      body: JSON.stringify(p),
      signal: AbortSignal.timeout ? AbortSignal.timeout(180000) : undefined
    }).then(function (res) {
      if (!res.ok) return res.text().then(function (t) { throw new Error(httpError(res.status, t)); });
      return res.json().then(function (j) {
        var msg = (j.choices && j.choices[0] && j.choices[0].message) || {};
        return { content: msg.content || '', reasoning: msg.reasoning_content || '', usage: j.usage };
      });
    });
  }

  function testConnection(settings) {
    if (!settings.key) return Promise.resolve({ ok: false, msg: '还没有填写 API Key' });
    if (effectiveMode(settings) === 'direct') {
      return fetch(String(settings.baseUrl).replace(/\/+$/, '') + '/models', {
        headers: { 'Authorization': 'Bearer ' + settings.key }
      }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function (j) {
        var names = (j.data || []).map(function (m) { return m.id; });
        return { ok: true, msg: '直连成功（线上模式），可用模型：' + (names.join('、') || '（未返回列表）') };
      }).catch(function (e) {
        return { ok: false, msg: '直连失败：' + e.message + '。请检查网络能否访问 api.deepseek.com，或改用本地代理模式。' };
      });
    }
    return fetch('/api/ping', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': settings.key, 'x-base-url': String(settings.baseUrl).replace(/\/+$/, '') },
      body: '{}'
    }).then(function (r) { return r.json(); })
      .then(function (j) {
        if (j.ok) return { ok: true, msg: '代理连接成功，可用模型：' + (j.models || []).join('、') };
        return { ok: false, msg: '代理连接失败：' + (j.error || '未知错误') };
      }).catch(function (e) {
        return { ok: false, msg: '本地代理未启动：先运行「启动.bat」，或到设置里切换为直连模式（' + e.message + '）' };
      });
  }

  function httpError(status, text) {
    var detail = '';
    try {
      var j = JSON.parse(text);
      detail = (j.error && (j.error.message || j.error)) || j.message || '';
    } catch (e) { detail = String(text || '').slice(0, 240); }
    if (status === 401) return 'API Key 无效或已过期（401）。请到设置里重新填入 DeepSeek Key。';
    if (status === 402) return '账户余额不足（402），请充值后再用。';
    if (status === 429) return '请求太频繁（429），等几秒再试。';
    return '接口返回 HTTP ' + status + '：' + detail;
  }

  /* ---------- 宽松 JSON 解析（模型偶尔夹带说明） ---------- */
  function parseJsonLoose(text) {
    if (!text) throw new Error('模型没有返回内容');
    var s = String(text).trim();
    s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
    var a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) throw new Error('返回内容不是 JSON：' + s.slice(0, 120));
    var body = s.slice(a, b + 1);
    try { return JSON.parse(body); } catch (e) { }
    var fixed = body
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/[\u2018\u2019]/g, "'");
    try { return JSON.parse(fixed); } catch (e) {
      throw new Error('JSON 解析失败：' + e.message + '｜原文片段：' + body.slice(0, 160));
    }
  }

  /* ---------- 批改结果归一化（保护 UI 不被模型格式带崩） ---------- */
  function normalizeResult(raw, maxScore) {
    maxScore = maxScore || 10;
    var r = raw && typeof raw === 'object' ? raw : {};
    function num(v, def) { var n = Number(v); return isFinite(n) ? n : def; }
    function half(n) { return Math.round(n * 2) / 2; }
    function str(v) { return typeof v === 'string' ? v : (v == null ? '' : String(v)); }
    var parts = r.parts || {};
    var pr = parts.principle || {}, an = parts.analysis || {}, el = parts.elevation || {};
    var out = {
      total: num(r.total, 0),
      grade: str(r.grade) || '三类卷',
      oneLine: str(r.oneLine) || '（模型未给出评语）',
      parts: {
        principle: { score: num(pr.score, 0), max: 3, comment: str(pr.comment) },
        analysis: { score: num(an.score, 0), max: 5, comment: str(an.comment) },
        elevation: { score: num(el.score, 0), max: 2, comment: str(el.comment) }
      },
      deductions: Array.isArray(r.deductions) ? r.deductions.map(function (d) {
        return { item: str(d && d.item), points: num(d && d.points, 0), reason: str(d && d.reason) };
      }).filter(function (d) { return d.item; }) : [],
      lineComments: Array.isArray(r.lineComments) ? r.lineComments.map(function (d) {
        return { quote: str(d && d.quote), type: str(d && d.type) || '逻辑', issue: str(d && d.issue), fix: str(d && d.fix) };
      }).filter(function (d) { return d.issue || d.fix; }) : [],
      missing: Array.isArray(r.missing) ? r.missing.map(function (d) {
        return { point: str(d && d.point), detail: str(d && d.detail) };
      }).filter(function (d) { return d.point || d.detail; }) : [],
      rewrite: str(r.rewrite),
      goldSentences: Array.isArray(r.goldSentences) ? r.goldSentences.map(str).filter(Boolean) : [],
      nextActions: Array.isArray(r.nextActions) ? r.nextActions.map(str).filter(Boolean) : [],
      risk: str(r.risk)
    };
    // 三部分夹紧到满分
    ['principle', 'analysis', 'elevation'].forEach(function (k) {
      var p = out.parts[k];
      p.score = Math.max(0, Math.min(p.max, half(p.score)));
    });
    // 扣分为负，夹紧到 -0.5 步长
    out.deductions.forEach(function (d) {
      var v = half(d.points);
      d.points = v > 0 ? -v : v;
      if (d.points < -1) d.points = -1;
    });
    var sum = out.parts.principle.score + out.parts.analysis.score + out.parts.elevation.score +
      out.deductions.reduce(function (a, d) { return a + d.points; }, 0);
    sum = Math.max(0, Math.min(maxScore, half(sum)));
    // 模型 total 与分项严重不符时，以分项为准（阅卷规则自洽优先）
    if (Math.abs(sum - out.total) > 0.51) {
      out.totalMismatch = { model: out.total, parts: sum };
      out.total = sum;
    } else {
      out.total = half(out.total);
    }
    out.total = Math.max(0, Math.min(maxScore, out.total));
    if (!/卷/.test(out.grade)) out.grade = gradeOf(out.total);
    return out;
  }

  function gradeOf(t) {
    if (t >= 9) return '一类卷';
    if (t >= 7.5) return '二类卷';
    if (t >= 6) return '三类卷';
    if (t >= 4) return '四类卷';
    return '五类卷';
  }

  return {
    effectiveMode: effectiveMode,
    isLocalHost: isLocalHost,
    chatStream: chatStream,
    chatOnce: chatOnce,
    testConnection: testConnection,
    parseJsonLoose: parseJsonLoose,
    normalizeResult: normalizeResult,
    gradeOf: gradeOf
  };
})();
