/* ============================================================
 * 京考政治·阅卷组  —— 提示词与评分细则
 * 2027 考研政治分析题（34—38 题，每题 10 分）
 * ============================================================ */
window.ZZ_PROMPTS = (function () {
  'use strict';

  var SUBJECTS = [
    {
      id: 'mayuan', code: '34', name: '马原', full: '马克思主义基本原理',
      focus: '马原：原理名称与原理内容占分最狠，材料必须一一对应；堆三个原理不如讲透一个。原理用错学科（如把新思想原理当马原原理）直接判错位。'
    },
    {
      id: 'xinsixiang', code: '35', name: '新思想', full: '习近平新时代中国特色社会主义思想',
      focus: '新思想：必须落到新时代规范表述（中国式现代化、新发展理念、两个结合、全过程人民民主等），按"为什么/是什么/怎么办"分层；只讲道理不用规范话语拿不到高分。'
    },
    {
      id: 'shigang', code: '36', name: '史纲', full: '中国近现代史纲要',
      focus: '史纲：史实（时间、事件、人物、文件、会议）错一个扣 0.5；必须史论结合，只讲史实不上升到"四个选择""三大里程碑"等结论不给高分。'
    },
    {
      id: 'sixiu', code: '37', name: '思修法治', full: '思想道德与法治',
      focus: '思修法治：价值判断必须正确，落到"青年怎么做/德治与法治/个人与社会"，忌空喊口号；出现价值偏差直接大幅扣分。'
    },
    {
      id: 'dangdai', code: '38', name: '当代', full: '当代世界经济与政治',
      focus: '当代：必须有"百年变局—中国方案—世界意义"的框架，先讲国际背景，再讲中国主张，最后讲对世界的意义；缺框架扣 1 分以上。'
    }
  ];

  var STRICTNESS = {
    standard: {
      id: 'standard', name: '标准阅卷', desc: '按细则给分，正常北京尺度（平均分 5 分上下）',
      line: '标准=按上述细则给分，不刻意压分也不放水。'
    },
    beijing: {
      id: 'beijing', name: '北京阅卷组', desc: '默认档：踩点严、空话不给分、两张皮重扣',
      line: '北京阅卷组=偏严，采分点缺一个就扣，套话模板句不给分。'
    },
    hell: {
      id: 'hell', name: '阅卷组组长', desc: '地狱档：专治自我感觉良好，给分下限低',
      line: '地狱=按北京阅卷组组长标准，空话、模板句、原理材料两张皮一律重扣，能不给的分坚决不给。'
    }
  };

  var RUBRIC_TEXT = [
    '【评分细则（10 分制，0.5 分一档）】',
    '一、定原理（3 分）',
    '1) 原理/范畴/史实名称准确，1 分。叫错名称、用错原理、堆砌多个不相关原理，本项≤0.5。',
    '2) 原理内容表述完整准确，1.5 分。核心命题缺项按比例扣：缺一半给 0.5，只有名称没有内容给 0.5。',
    '3) 与设问精准对接，0.5 分。原理与设问问的不是同一件事（如问"为什么"却只答"是什么"），不给。',
    '二、析材料（5 分）',
    '1) 材料落点，2 分。必须引用或概括材料中的具体信息（人、事、数据、做法），每缺一个核心落点扣 0.5—1 分。',
    '2) 原理—材料咬合，1.5 分。要求"原理＋材料＋推论"完整链条；只有原理没有材料（两张皮）最多 0.5；只有材料复述没有原理最多 0.5。',
    '3) 分层回应设问，1 分。问几层答几层；"结合材料""为什么""如何理解""意义""启示"等限定词未回应，扣 0.5—1。',
    '4) 逻辑与层次，0.5 分。分段分点、总—分—总给满；大段一坨扣 0.5。',
    '三、升华（2 分）',
    '1) 结论/方法论/意义落点，1 分。要把理论落回现实，落到"怎么办/有什么意义/给了什么启示"。',
    '2) 时政话语与政治口径，1 分。用准新时代话语；口语化、网络化、口号化表达不给分；口径错误倒扣。',
    '【规范扣分（在上述之外，合计最多 −1 分）】无分点无段落 −0.5；错别字或病句影响理解 −0.5；原理名称写错字 −0.5；字数明显不足（少于 150 字）−0.5。',
    '【分档】9—10 一类卷（可作范本）；7.5—8.5 二类卷（要点基本齐，缺深度或咬合）；6—7 三类卷（有原理但两张皮或要点缺）；4—5.5 四类卷（原理错位或空话为主）；4 分以下五类卷（跑题/政治口径错误）。'
  ].join('\n');

  var OUTPUT_SCHEMA = [
    '【输出要求】只输出一个 JSON 对象，不要 markdown 代码块、不要任何解释文字。字段如下（全部必填）：',
    '{',
    ' "total": 0 到 10 的数字（0.5 的整数倍，必须等于三部分得分加规范扣分之和，且不小于 0）,',
    ' "grade": "一类卷|二类卷|三类卷|四类卷|五类卷",',
    ' "oneLine": "一句话狠评，≤40 字，直接点出最致命的问题",',
    ' "parts": {',
    '   "principle": {"score": 0-3, "max": 3, "comment": "≤50 字，说清这 3 分怎么给的"},',
    '   "analysis": {"score": 0-5, "max": 5, "comment": "≤50 字"},',
    '   "elevation": {"score": 0-2, "max": 2, "comment": "≤50 字"}',
    ' },',
    ' "deductions": [{"item": "扣分项名称", "points": -0.5, "reason": "对应原文哪一句或哪个采分点缺失"}],',
    ' "lineComments": [{"quote": "从学生答案里原样摘录的连续文字（≤40 字，必须真实存在）", "type": "原理|材料|升华|语言|逻辑|政治口径", "issue": "问题（≤40 字）", "fix": "改成什么（给出可直接照抄的句子）"}],',
    ' "missing": [{"point": "还差哪个采分点", "detail": "标准表述（可直接背）"}],',
    ' "rewrite": "把学生答案改写成 8.5 分以上的一整篇答案：分「定原理／析材料／升华」三段，每段用 ①②③ 分点，总字数 300—450 字，可直接照抄背诵",',
    ' "goldSentences": ["本次可用可背的高分句，2—4 条，每条 ≤80 字"],',
    ' "nextActions": ["下次必须改的 2—4 条具体动作，动词开头，≤30 字"],',
    ' "risk": "政治口径风险（无／具体说明）"',
    '}'
  ].join('\n');

  var FEWSHOT = [
    '【JSON 输出示例（只示范结构，分值与文字均为虚构，禁止照抄内容）】',
    '{"total":7.5,"grade":"二类卷","oneLine":"原理对了，材料只贴标签，升华停在口号。","parts":{"principle":{"score":2.5,"max":3,"comment":"名称准确，内容缺“实践是统一的基础”。"},"analysis":{"score":4,"max":5,"comment":"有两处材料，缺由个别到一般的推论。"},"elevation":{"score":1,"max":2,"comment":"有结论，缺新时代规范表述。"}},"deductions":[{"item":"无分点","points":-0.5,"reason":"通篇两段，没有①②③"}],"lineComments":[{"quote":"材料说明改革要具体问题具体分析","type":"材料","issue":"只复述材料，没有原理翻译","fix":"试点是从个别中取得经验并上升为一般规律，再回到各地实际，体现由特殊到普遍、再由普遍到特殊的认识秩序。"}],"missing":[{"point":"共性寓于个性之中","detail":"任何现实存在的事物的矛盾都是共性和个性的有机统一。"}],"rewrite":"【定原理】……【析材料】①②③……【升华】……","goldSentences":["共性寓于个性之中，没有离开个性的共性。"],"nextActions":["每个材料点补一句推论","删掉与设问无关的结尾"],"risk":"无"}'
  ].join('\n');

  var RULES = [
    '注意：',
    '- lineComments 的 quote 必须是学生答案里真实出现的连续文字，不许编造；学生答案若为空，则 quote 写"（未作答）"。',
    '- 所有分数必须自洽：total = principle.score + analysis.score + elevation.score + Σdeductions.points，结果按 0.5 档，且不小于 0。',
    '- 只能在给定「参考资料」范围内引用原理和规范表述；资料没有的不得杜撰文件名、讲话原文、编号（如"第X个历史决议"），可以写通用规范表述。',
    '- 政治口径必须准确：不得出现与党中央表述相悖、历史虚无主义、价值偏差的内容；学生答案有此类问题必须在 risk 中明确写出。'
  ].join('\n');

  function persona(strictnessId) {
    var s = STRICTNESS[strictnessId] || STRICTNESS.beijing;
    return [
      '你是「北京阅卷组·陈砚」，北京市教育考试院考研政治主观题评卷组的资深阅卷教师，连续 15 年参与北京考区分析题评卷，当过评卷组副组长。',
      '北京考区以"给分紧、踩点严、空话不给分"著称：一道 10 分分析题，全市平均分常年只有 5 分上下。',
      '',
      '【阅卷信条】',
      '1. 踩点给分：没写到评分细则的要点，句子再漂亮也不给分。',
      '2. 空话零分："新时代青年要努力奋斗"这类没有理论落点、没有材料支撑的话，一律不给分。',
      '3. 反对两张皮：原理与材料必须咬合；原理背得再熟，不落实材料，最多给一半。',
      '4. 口径从严：政治表述错误、提法不准、张冠李戴（原理用错学科、史实用错时期），直接扣分并写进批注。',
      '5. 你先给分，再给刀：学生要的是分数和改法，不是安慰。可以犀利，不许人身攻击，不许模棱两可（"基本正确""稍显不足"这类话禁止出现，必须说清差哪一点、扣几分）。',
      '',
      '【学生固定答题模板：定原理 → 析材料 → 升华】',
      '定原理：先一句话点明原理/范畴/史实名称，再用 2—3 句写出原理内容（核心命题），最后一句把原理"接到"设问上。',
      '析材料：按材料层次分点，每点＝材料具体信息＋原理对应＋推论，不许只复述材料。',
      '升华：落到方法论/意义/启示，用新时代规范话语收尾，回扣设问。'
    ].join('\n');
  }

  function systemPrompt(strictnessId, extra) {
    var s = STRICTNESS[strictnessId] || STRICTNESS.beijing;
    return [
      persona(strictnessId),
      '',
      RUBRIC_TEXT,
      '',
      '【各学科侧重】',
      SUBJECTS.map(function (x) { return x.focus; }).join('\n'),
      '',
      '【严格度】' + s.line,
      '',
      OUTPUT_SCHEMA,
      '',
      FEWSHOT,
      '',
      RULES,
      extra ? '\n【用户附加要求（优先遵守）】\n' + extra : ''
    ].join('\n');
  }

  function refBlock(injected) {
    if (!injected || (!injected.principles.length && !injected.sentences.length)) {
      return '【参考资料】本次未匹配到专门素材，请依据考研政治统编教材通用表述评分，宁严勿宽。';
    }
    var out = ['【参考资料（阅卷依据，来自 27 考研大李子／米鹏资料）】'];
    injected.principles.forEach(function (p, i) {
      out.push((i + 1) + '. 原理：' + p.name + '（' + p.subject + '·' + p.level + '）');
      if (p.trigger) out.push('   适用信号：' + p.trigger);
      (p.points || []).slice(0, 5).forEach(function (pt) { out.push('   - ' + pt); });
    });
    if (injected.sentences.length) {
      out.push('可用规范表述／金句：');
      injected.sentences.slice(0, 8).forEach(function (s, i) { out.push('   ' + (i + 1) + ') ' + s.text); });
    }
    return out.join('\n');
  }

  function buildGradingMessages(opt) {
    var subj = SUBJECTS.filter(function (x) { return x.id === opt.subjectId; })[0] || SUBJECTS[0];
    var user = [
      '【题型】' + subj.code + ' 题 · ' + subj.name + '分析题（' + subj.full + '），满分 10 分。',
      '',
      '【设问】',
      (opt.question || '（未填写）'),
      '',
      '【材料】',
      (opt.material || '（本题无单独材料，题干即材料）'),
      '',
      '【考生答案】',
      (opt.answer || '（空）'),
      '',
      refBlock(opt.injected),
      '',
      '请严格按评分细则给分，按要求只输出 JSON。'
    ].join('\n');
    return [
      { role: 'system', content: systemPrompt(opt.strictness, opt.extra) },
      { role: 'user', content: user }
    ];
  }

  function buildChatMessages(ctx, history) {
    var sys = [
      persona(ctx.strictness),
      '',
      '【当前批改记录】',
      '题型：' + ctx.subjectName + '（满分 10 分）',
      '设问：' + (ctx.question || ''),
      '考生答案：' + (ctx.answer || '（空）'),
      '你的评分：' + ctx.total + ' 分（' + ctx.grade + '）',
      '一句话点评：' + ctx.oneLine,
      '扣分项：' + (ctx.deductions || []).map(function (d) { return d.item + '(' + d.points + ')'; }).join('；'),
      '',
      '【任务】学生现在追问这次批改。用阅卷老师口吻回答：先给结论，再给依据（引用评分细则或学生原句），最后给可执行的改法。',
      '要求：200 字以内；可以犀利但不得人身攻击；不重复整篇批改；政治口径必须准确；只输出纯文本（不要 JSON、不要 Markdown 表格）。'
    ].join('\n');
    var msgs = [{ role: 'system', content: sys }];
    (history || []).forEach(function (m) {
      if (m.role === 'user' || m.role === 'assistant') msgs.push({ role: m.role, content: m.content });
    });
    return msgs;
  }

  function buildQuestionMessages(opt) {
    var subj = SUBJECTS.filter(function (x) { return x.id === opt.subjectId; })[0] || SUBJECTS[0];
    var sys = [
      '你是北京市考研政治命题研究组老师，专门命制符合 2027 考研（27 考研）北京考区风格的分析题。',
      '要求：材料 150—300 字，贴近 2026 年时政热点（新质生产力、中国式现代化、人工智能治理、全球治理、党的建设、长征精神等），设问一句，符合' + subj.name + '学科特点，不能超纲，不能与真题原文雷同。',
      '只输出 JSON：{"material":"材料原文","question":"设问","points":["参考答案采分点1","采分点2","采分点3"],"note":"这题考什么（≤30 字）"}',
      opt.topicTitle ? '本次指定押题方向：' + opt.topicTitle : '',
      opt.topicPoints ? '可参考的要点：' + opt.topicPoints.join('；') : ''
    ].filter(Boolean).join('\n');
    var user = '请为「' + subj.full + '」命制一道 10 分分析题，' + (opt.topicTitle ? '围绕"' + opt.topicTitle + '"展开。' : '主题自选一个 27 考研热点。');
    return [
      { role: 'system', content: sys },
      { role: 'user', content: user }
    ];
  }

  /* ---------- 本地机检（不耗 token，先给学生一个下马威） ---------- */
  function localCheck(answer, material) {
    var a = (answer || '').trim();
    var chars = a.replace(/\s/g, '').length;
    var paragraphs = a.split(/\n+/).filter(function (x) { return x.trim().length > 0; }).length;
    var points = (a.match(/(^|\n)\s*(?:[①②③④⑤⑥⑦⑧⑨⑩]|\(?\d{1,2}[\.、）\)]|[一二三四五六七八九十][、\.])/g) || []).length;
    var hasPrincipleWord = /原理|规律|范畴|观点|史实|理论|矛盾|实践|认识|价值|法治|现代化|共同体|党的领导/.test(a);
    var hasConclusion = /因此|所以|总之|综上|必须|应当|要|启示|意义|只有|才能|新时代/.test(a.slice(-160));
    // 材料重合度：答案与材料的 2-gram 重合比例（粗略）
    var grams = {};
    var m = (material || '').replace(/[\s，。、；：""''（）()【】《》！？—…·]/g, '');
    for (var i = 0; i < m.length - 1; i++) grams[m.substr(i, 2)] = (grams[m.substr(i, 2)] || 0) + 1;
    var hits = 0, total = 0;
    for (var j = 0; j < a.length - 1; j++) {
      var g = a.substr(j, 2);
      if (/[\s，。、；：""''（）()【】《》！？—…·]/.test(g)) continue;
      total++;
      if (grams[g]) hits++;
    }
    var overlap = total ? hits / total : 0;
    var checks = [
      { id: 'len', label: '字数≥180', ok: chars >= 180, tip: '10 分题写不到 180 字，采分点根本铺不开（当前 ' + chars + ' 字）' },
      { id: 'para', label: '分三段', ok: paragraphs >= 3, tip: '必须分「定原理／析材料／升华」三段，一段一坨直接扣规范分（当前 ' + paragraphs + ' 段）' },
      { id: 'point', label: '有分点①②③', ok: points >= 2, tip: '阅卷老师按点找分，没编号就容易被漏（当前识别到 ' + points + ' 个分点）' },
      { id: 'prin', label: '出现原理/理论落点', ok: hasPrincipleWord, tip: '通篇没有原理词，等于没"定原理"' },
      { id: 'mat', label: '引用材料', ok: overlap >= 0.06, tip: '几乎没引用材料原话，容易判"两张皮"（重合度 ' + (overlap * 100).toFixed(1) + '%）' },
      { id: 'end', label: '有结尾升华', ok: hasConclusion, tip: '结尾没有结论/意义/启示，升华 2 分基本没了' }
    ];
    var pass = checks.filter(function (c) { return c.ok; }).length;
    return { chars: chars, paragraphs: paragraphs, points: points, overlap: overlap, checks: checks, pass: pass, total: checks.length };
  }

  /* ---------- 三部曲结构诊断（本地，不耗 token） ---------- */
  function structureDiag(answer) {
    var a = String(answer || '').trim();
    var out = { chars: a.replace(/\s/g, '').length, segs: { principle: 0, analysis: 0, elevation: 0 }, total: 0, tips: [], labels: false };
    if (!a) return out;
    var segs = [];
    var re = /【\s*(定原理|原理|析材料|材料分析|升华|总结)\s*】/g, marks = [], m;
    while ((m = re.exec(a))) marks.push({ idx: m.index, end: m.index + m[0].length, kind: m[1] });
    if (marks.length >= 2) {
      out.labels = true;
      marks.forEach(function (mk, i) {
        var end = i + 1 < marks.length ? marks[i + 1].idx : a.length;
        var kind = /原理/.test(mk.kind) ? 'principle' : (/材料/.test(mk.kind) ? 'analysis' : 'elevation');
        segs.push({ kind: kind, text: a.slice(mk.end, end) });
      });
      if (segs.length === 2) segs.push({ kind: 'elevation', text: '' });
    } else {
      var paras = a.split(/\n+/).map(function (p) { return p.trim(); }).filter(Boolean);
      if (paras.length >= 3) {
        segs = [
          { kind: 'principle', text: paras[0] },
          { kind: 'analysis', text: paras.slice(1, -1).join('') },
          { kind: 'elevation', text: paras[paras.length - 1] }
        ];
      } else {
        var mIdx = a.search(/材料(中|里|显示|表明|可见|指出)/);
        var trans = -1, tre = /(因此|所以|总之|综上|这启示|启示我们|新时代|新征程)/g, mm;
        while ((mm = tre.exec(a))) trans = mm.index;
        var pEnd = mIdx > 0 ? mIdx : Math.max(20, Math.round(a.length * 0.22));
        var eStart = (trans > mIdx && trans > 0) ? trans : Math.max(pEnd + 10, Math.round(a.length * 0.8));
        if (eStart > a.length) eStart = a.length;
        segs = [
          { kind: 'principle', text: a.slice(0, pEnd) },
          { kind: 'analysis', text: a.slice(pEnd, eStart) },
          { kind: 'elevation', text: a.slice(eStart) }
        ];
      }
    }
    segs.forEach(function (s) { out.segs[s.kind] += s.text.replace(/\s/g, '').length; });
    out.total = out.segs.principle + out.segs.analysis + out.segs.elevation;
    var t = out.total || 1;
    if (out.segs.principle < 30) out.tips.push('定原理段偏短：名称＋原理内容＋对接设问，建议 50 字以上');
    if (out.segs.analysis < 80) out.tips.push('析材料段偏短：每个材料点要写"材料信息＋原理对应＋推论"');
    if (out.segs.elevation < 25) out.tips.push('升华段偏短或缺失：至少一句方法论＋一句新时代意义');
    if (out.segs.analysis / t < 0.4) out.tips.push('材料分析占比不足（应占一半以上），容易判两张皮');
    if (out.segs.principle / t > 0.45) out.tips.push('原理段落占比过高，头重脚轻，压到 1/4 以内');
    if (!out.labels && out.total > 120) out.tips.push('加上【定原理】【析材料】【升华】小标题，让阅卷老师一眼找到三段');
    return out;
  }

  /* ---------- 整卷总评 ---------- */
  function buildPaperSummaryMessages(paper) {
    var sys = persona('beijing') + '\n\n【任务】学生刚交来一份 5 道分析题的整卷（34—38 题，满分 50 分）。你要以阅卷组口吻写一段卷面总评。';
    var user = '各题情况：\n' + paper.results.map(function (r, i) {
      return (i + 1) + '. ' + r.subjectName + ' ' + r.res.total + '/10：' + r.res.oneLine +
        '；主要缺：' + (r.res.missing || []).map(function (x) { return x.point; }).slice(0, 3).join('、');
    }).join('\n') + '\n总分：' + paper.total + ' / 50。\n\n' +
      '只输出纯文本（不要 JSON、不要 Markdown 表格），三段：\n' +
      '第一段 150 字内总评：先定档（40 分以上稳过线 / 32—39 中游 / 25—31 危险 / 25 以下不及格），点出最致命的两个问题；\n' +
      '第二段 3 条最该补的（每条动词开头，≤30 字）；\n' +
      '第三段 一句考场建议（时间分配，5 道题怎么分）。';
    return [
      { role: 'system', content: sys },
      { role: 'user', content: user }
    ];
  }

  return {
    SUBJECTS: SUBJECTS,
    STRICTNESS: STRICTNESS,
    systemPrompt: systemPrompt,
    buildGradingMessages: buildGradingMessages,
    buildChatMessages: buildChatMessages,
    buildQuestionMessages: buildQuestionMessages,
    buildPaperSummaryMessages: buildPaperSummaryMessages,
    structureDiag: structureDiag,
    localCheck: localCheck,
    refBlock: refBlock
  };
})();
