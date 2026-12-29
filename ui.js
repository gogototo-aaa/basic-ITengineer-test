/* ===== ui層: 描画とイベント処理のみ(判断は Logic、保存は Storage に任せる) ===== */
(() => {
  const content = window.APP_CONTENT || JSON.parse(document.getElementById('content').textContent);
  const $app = document.getElementById('app');
  const TEST = /[?&]test=1/.test(location.search);
  const clock = { offsetDays: 0, now() { return new Date(Date.now() + this.offsetDays * 86400000); } };
  const cardById = {}; content.cards.forEach(c => { cardById[c.id] = c; });
  const lessonOf = id => content.lessons.find(l => l.id === id);
  const courseOf = id => content.courses.find(c => c.id === id);

  let state = null;
  let saveOk = true;
  let loadNotice = '';
  let ui = { screen: 'home', courseId: null, modal: null, panel: null, exportText: '', msg: null };
  let S = null; // セッション

  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const today = () => Logic.dateStr(clock.now());
  const dow = ['日', '月', '火', '水', '木', '金', '土'];
  // コースの色とアイコン(content.json の color / icon。未指定・不明な名前は既定値)
  const COLORS = ['indigo', 'teal', 'violet', 'amber', 'pink', 'blue', 'olive', 'rust', 'brown'];
  const ICONS = {
    book: 'M4 5a3 3 0 013-2h13v15H7a3 3 0 00-3 3zM4 21V5',
    sigma: 'M17 5H7l6 7-6 7h10',
    chip: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4',
    db: 'M5 6c0-4 14-4 14 0s-14 4-14 0v12c0 4 14 4 14 0V6M5 12c0 4 14 4 14 0',
    code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 5l-4 14',
    flag: 'M5 21V4M5 4h13l-3 4 3 4H5',
    headset: 'M4 14v-2a8 8 0 0116 0v2M4 14h3v5H4zM17 14h3v5h-3z',
    compass: 'M12 3a9 9 0 100 18 9 9 0 000-18zM15.5 8.5l-2 5-5 2 2-5z',
    chart: 'M4 20h16M5 16l5-5 3 3 6-7M14 7h5v5',
    scale: 'M12 4v16M7 20h10M5 7h14M5 7l-3 6h6zM19 7l-3 6h6z',
    settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5a2 2 0 100 4 2 2 0 000-4zM8 15a2 2 0 100 4 2 2 0 000-4z'
  };
  const colorClass = co => 'co-' + (co && COLORS.includes(co.color) ? co.color : 'indigo');
  const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${Object.prototype.hasOwnProperty.call(ICONS, name) ? ICONS[name] : ICONS.book}"/></svg>`;
  const courseOfLesson = id => { const l = id && lessonOf(id); return l ? courseOf(l.courseId) : null; };

  function persist() {
    return Storage.setState(state).then(r => { const was = saveOk; saveOk = r.ok; if (was !== saveOk && ui.screen !== 'session') render(); });
  }
  function applyTheme() {
    const t = state.user.settings.theme;
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
    else document.documentElement.removeAttribute('data-theme');
  }
  const answerText = c => c.type === 'choice' || c.type === 'read' ? c.choices[c.answer] : c.type === 'fill' ? c.answer.join(' / ') : c.answer.join(' → ');

  // iPhone/iPadのSafariで、ホーム画面に追加せず開いているときだけ案内を出す
  function needInstallHint() {
    try {
      const ua = navigator.userAgent || '';
      const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      const standalone = window.navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
      return ios && !standalone && location.protocol.startsWith('http');
    } catch (e) { return false; }
  }

  /* ---------- ホーム ---------- */
  function renderHome() {
    const td = today();
    const due = Logic.dueCount(state, content, td);
    const next = Logic.pickNextLesson(state, content, null);
    const streak = Logic.currentStreak(state, td);
    const hasProgress = Object.keys(state.progress).length > 0;
    const le = state.user.lastExportAt;
    const needBackup = hasProgress && (!le || Logic.daysBetween(le.slice(0, 10), td) >= 7);
    const d = clock.now();
    const dueShown = Math.min(due, state.user.settings.reviewLimit || Logic.PARAMS.reviewLimit);
    let label = '学習を始める', line = '', disabled = false;
    if (due && next) line = `復習 <b>${dueShown}問</b> → 新しいレッスン`;
    else if (due) { label = '復習を始める'; line = `復習 <b>${dueShown}問</b>`; }
    else if (next) line = '新しいレッスン';
    else { label = '今日の学習は完了です'; disabled = true; line = '新しいレッスンも、復習もありません'; }

    const ov = Logic.courseOverview(state, content);
    const bar = x => `<span class="bar" role="progressbar" aria-valuenow="${x.pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(x.course.title)}の進捗"><i style="width:${x.pct}%"></i></span>`;

    const week = Logic.lastSevenDays(state, td).map(x => {
      const isToday = x.date === td;
      const name = isToday ? '今日' : dow[new Date(x.date + 'T00:00:00Z').getUTCDay()];
      return `<li class="${x.studied ? 'on' : ''}${isToday ? ' today' : ''}" aria-label="${name} ${x.studied ? '学習した' : isToday ? 'まだ' : '記録なし'}"><span aria-hidden="true">${name}</span><i aria-hidden="true">${x.studied ? '✓' : ''}</i></li>`;
    }).join('');
    const weekCard = `<div class="card week"><div class="weekhead"><span>直近7日</span>${state.user.settings.showStreak ? `<span class="streak">連続 ${streak}日</span>` : ''}</div>
        <ul>${week}</ul><div class="legend">✓ 学習した日　点線 記録なし</div></div>`;

    const nc = next ? courseOf(next.courseId) : null;
    const todayCard = `<div class="card today ${colorClass(nc)}">
        <div class="kicker">今日の学習</div>
        ${next ? `<div class="nextrow"><span class="tile big-tile">${icon(nc.icon)}</span><span><span class="k">${esc(nc.title)} ・ 次のレッスン</span><span class="v">${next.order}. ${esc(next.title)}</span></span></div>` : ''}
        <div class="plan">${line}</div>
        <button class="btn btn-primary" data-action="start-full" ${disabled ? 'disabled' : ''}>${label}</button>
        ${due && next ? `<button class="textlink" data-action="start-review">復習だけ(${dueShown}問)</button>` : ''}
      </div>`;

    const rows = ov.list.map(x => `<button class="mini ${colorClass(x.course)}" data-action="course" data-id="${x.id}" aria-label="${esc(x.course.title)}を開く ${x.pct}%${x.status === 'done' ? ' 完了' : ''}">
        <span class="tile">${icon(x.course.icon)}</span>
        <span class="mbody"><span class="mhead"><span class="mt">${esc(x.course.title)}</span><span class="pct">${x.status === 'done' ? '✓ ' : ''}${x.pct}%</span></span>${bar(x)}</span></button>`).join('');

    return `<div class="screen">
      <div class="top"><h1>基本情報スキマ学習<span class="sub">${d.getMonth() + 1}月${d.getDate()}日(${dow[d.getDay()]})</span></h1>
        <button class="iconbtn" data-action="settings" aria-label="設定">${icon('settings')}</button></div>
      <div class="scroll">
        ${!saveOk ? `<div class="banner"><b>この環境では保存できていません。</b>閉じると進捗が消えます。設定の「書き出し」で保管してください。</div>` : ''}
        ${loadNotice ? `<div class="banner">${esc(loadNotice)}</div>` : ''}
        ${needInstallHint() ? `<div class="banner"><b>ホーム画面に追加して使ってください。</b>Safariの共有ボタン →「ホーム画面に追加」。追加せずに使うと、7日間開かなかったときに進捗が消えることがあります。</div>` : ''}
        ${needBackup && saveOk ? `<div class="banner"><b>進捗のバックアップがありません。</b>${le ? '最後の書き出しは7日以上前です。' : 'まだ書き出していません。'}設定から書き出せます。</div>` : ''}
        ${ui.msg ? `<div class="msg ${ui.msg.kind}">${esc(ui.msg.text)}</div>` : ''}
        ${weekCard}
        ${todayCard}
        <div class="sect">コース</div>
        ${rows}
      </div>
    </div>`;
  }

  /* ---------- コース詳細 ---------- */
  function renderCourse() {
    const c = courseOf(ui.courseId);
    const p = Logic.courseProgress(state, content, c.id);
    let curMarked = false;
    const rows = Logic.courseLessons(content, c.id).map(l => {
      const done = Logic.isLessonDone(state, l);
      const unlocked = Logic.isUnlocked(state, l);
      const rec = state.lessonRecords[l.id];
      const started = l.cardIds.some(id => state.progress[id]);
      let chip, act = '', note;
      if (done) { chip = '<span class="chip done">✓ 完了</span>'; note = `初回正解 ${rec.firstTryCorrect}/${rec.total}`; }
      else if (!unlocked) {
        const pre = lessonOf(l.unlockCondition.lessonId);
        chip = '<span class="chip">ロック中</span>'; note = `「${esc(pre.title)}」を終えると開きます`;
      } else {
        chip = '<span class="chip next">進める</span>'; note = `${l.cardIds.length}問`;
        act = `<button class="btn btn-sm btn-primary" data-action="start-lesson" data-id="${l.id}">${started ? '続ける' : '始める'}</button>`;
      }
      return `<div class="lesson ${unlocked ? '' : 'locked'} ${done ? 'isdone' : ''} ${(unlocked && !done && !curMarked && (curMarked = true)) ? 'cur' : ''}"><span class="no">${l.order}</span>
        <div class="body"><div class="t">${esc(l.title)}</div><div class="meta">${chip} ${note}</div></div>${act}</div>`;
    }).join('');
    return `<div class="screen ${colorClass(c)}">
      <div class="top"><button class="iconbtn" data-action="home" aria-label="ホームへ戻る">‹</button><span class="tile">${icon(c.icon)}</span><h1>${esc(c.title)}<span class="sub">${p.answered}/${p.total}問 ・ ${p.pct}%</span></h1></div>
      <div class="scroll"><p class="note">${esc(c.desc)}。レッスンは上から順に開きます。</p>${rows}</div>
    </div>`;
  }

  /* ---------- セッション ---------- */
  function startSession(opts) {
    const plan = Logic.buildSession(state, content, clock.now(), Math.random, opts);
    if (plan.empty) { ui.msg = { kind: 'ng', text: '今は進められる問題がありません。' }; render(); return; }
    S = {
      plan, items: plan.items.slice(), pos: 0, results: [], startedAt: Date.now(), Q: null,
      planned: { review: plan.reviewIds.length, lesson: plan.lessonCardIds.length }, firstDone: { review: 0, lesson: 0 }, summary: null
    };
    ui.screen = 'session'; ui.msg = null; prepareItem(); render();
  }
  const cur = () => S.items[S.pos];
  function prepareItem() {
    const it = cur();
    if (it.kind !== 'q') { S.Q = null; return; }
    const card = cardById[it.cardId];
    S.Q = { card, disp: Logic.prepareDisplay(card, Math.random), picked: null, slots: card.type === 'fill' ? card.answer.map(() => null) : [], seq: [], graded: null };
  }
  function submit(response, extra) {
    const it = cur(), Q = S.Q;
    if (Q.graded) return;
    const correct = Logic.gradeCard(Q.card, response);
    Q.graded = Object.assign({ correct, response, fresh: true }, extra || {});
    it.result = correct;   // 進捗バーの区切り用(画面の中だけで使い、保存しない)
    const now = clock.now();
    state = Logic.applyAnswer(state, content, Q.card.id, correct, now, { retry: it.retry });
    if (!it.retry) {
      S.results.push({ cardId: Q.card.id, part: it.part, correct });
      S.firstDone[it.part]++;
      Q.graded.willRetry = !correct;
      if (!correct) S.items.push({ kind: 'q', cardId: Q.card.id, part: it.part, retry: true });
      if (S.firstDone[it.part] === S.planned[it.part]) state = Logic.markStudyDay(state, now);
    }
    persist(); render();
  }
  function advance() {
    S.pos++;
    if (S.pos >= S.items.length) return finishSession();
    prepareItem(); render();
  }
  function finishSession() {
    const part = p => { const r = S.results.filter(x => x.part === p); return { correct: r.filter(x => x.correct).length, total: r.length }; };
    const rv = part('review'), ls = part('lesson');
    const summary = {
      startedAt: new Date(S.startedAt).toISOString(), durationSec: Math.round((Date.now() - S.startedAt) / 1000),
      review: rv, lesson: Object.assign({ lessonId: S.plan.lessonId }, ls), correct: rv.correct + ls.correct, total: rv.total + ls.total
    };
    state = Logic.recordSession(state, summary, clock.now());
    persist();
    S.summary = summary; ui.screen = 'result'; render();
  }

  function renderSession() {
    const it = cur();
    const qItems = S.items.filter(x => x.kind === 'q');
    const doneQ = qItems.filter(x => x.result !== undefined).length;
    const okQ = qItems.filter(x => x.result === true).length;
    const segs = qItems.map(x => x.result === undefined ? '<li></li>' : x.result ? '<li class="ok">✓</li>' : '<li class="ng">✗</li>').join('');
    const head = `<div class="sesshead"><button class="iconbtn" data-action="quit" aria-label="中断する">✕</button>
      <ol class="segs${qItems.length > 12 ? ' many' : ''}" role="img" aria-label="全${qItems.length}問中${doneQ}問回答。正解${okQ}、不正解${doneQ - okQ}">${segs}</ol>
      <span class="cnt">${doneQ}/${qItems.length}</span></div>`;
    const cur_l = lessonOf(it.kind === 'explain' ? it.lessonId : cardById[it.cardId].lessonId);
    const cc = colorClass(courseOf(cur_l.courseId));
    if (it.kind === 'explain') {
      const l = lessonOf(it.lessonId), n = l.summary.length;
      const pg = l.summary[it.idx];
      const page = typeof pg === 'string' ? { body: [pg] } : pg;
      const tb = page.table;
      const table = tb && Array.isArray(tb.head) && Array.isArray(tb.rows) ? `<table class="cmp"><thead><tr>${tb.head.map(h => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead>
        <tbody>${tb.rows.map(r => `<tr>${r.map((v, i) => i ? `<td>${esc(v)}</td>` : `<th scope="row">${esc(v)}</th>`).join('')}</tr>`).join('')}</tbody></table>` : '';
      return `<div class="screen ${cc}">${head}<div class="scroll">
        <span class="part lesson">新しいレッスン ・ ${esc(l.title)}</span>
        <div class="pageno">解説 ${it.idx + 1} / ${n}</div>
        ${page.title ? `<h2 class="pagehead">${esc(page.title)}</h2>` : ''}
        ${page.point ? `<div class="point"><span class="k">要点</span><p>${esc(page.point)}</p></div>` : ''}
        <div class="explain">${page.body.map(p => `<p>${esc(p)}</p>`).join('')}</div>
        ${table}
        ${page.code ? `<pre class="code" aria-label="コード例">${esc(page.code)}</pre>` : ''}
        <div class="dots" aria-hidden="true">${l.summary.map((_, i) => `<i class="${i <= it.idx ? 'on' : ''}"></i>`).join('')}</div></div>
        <div class="dock"><button class="btn btn-primary" data-action="next">${it.idx + 1 < n ? '次のページ' : '問題へ進む'}</button></div></div>`;
    }
    const Q = S.Q, c = Q.card, g = Q.graded;
    const partLabel = it.retry ? '<span class="part retry">もう一度</span>' : it.part === 'review' ? '<span class="part review">復習</span>' : '<span class="part lesson">新しいレッスン</span>';
    let body = '';
    const monoCls = c.mono ? ' mono' : '';
    if (c.type === 'choice' || c.type === 'read') {
      if (c.type === 'read') body += `<pre class="code" aria-label="コード">${esc(c.code)}</pre>`;
      body += '<div class="opts">' + Q.disp.choiceOrder.map((orig, pos) => {
        let cls = 'opt' + monoCls, mk = '';
        if (g) { if (orig === c.answer) { cls += ' ok'; mk = '✓ 正解'; } else if (Q.picked === pos) { cls += ' ng'; mk = '✗ あなたの回答'; } }
        return `<button class="${cls}" data-action="pick" data-pos="${pos}" ${g ? 'disabled' : ''}><span>${esc(c.choices[orig])}</span><span class="mk">${mk}</span></button>`;
      }).join('') + '</div>';
    } else if (c.type === 'fill') {
      let k = -1;
      const tpl = esc(c.template).replace(/\[\[(\d+)\]\]/g, (_, i) => {
        i = +i; const t = Q.slots[i];
        const ok = g ? (t !== null && c.choices[t] === c.answer[i]) : null;
        const cls = 'slot' + (t !== null ? ' filled' : '') + (g ? (ok ? ' ok' : ' ng') : '');
        return `<button class="${cls}" data-action="slot" data-i="${i}" ${g ? 'disabled' : ''} aria-label="空欄${i + 1}">${t !== null ? esc(c.choices[t]) : '&nbsp;'}${g ? (ok ? ' ✓' : ' ✗') : ''}</button>`;
      });
      body += `<pre class="code fillcode">${tpl}</pre><div class="pool">` + Q.disp.tokenOrder.map(orig => {
        const used = Q.slots.includes(orig);
        return `<button class="tok${used ? ' used' : ''}" data-action="tok" data-orig="${orig}" ${used || g ? 'disabled' : ''}>${esc(c.choices[orig])}</button>`;
      }).join('') + '</div>';
    } else {
      const seqCls = g ? (g.correct ? ' ok' : ' ng') : '';
      body += `<ol class="seq${seqCls}" aria-label="あなたの並び">` + (Q.seq.length ? Q.seq.map((orig, i) =>
        `<li><button class="opt${monoCls}" data-action="unseq" data-i="${i}" ${g ? 'disabled' : ''}><span class="n">${i + 1}</span><span>${esc(c.answer[orig])}</span></button></li>`).join('')
        : '<li class="empty">タップした順に、ここへ入ります</li>') + '</ol>';
      body += '<div class="opts">' + Q.disp.itemOrder.map(orig => {
        const used = Q.seq.includes(orig);
        return used ? '' : `<button class="opt${monoCls}" data-action="seq" data-orig="${orig}" ${g ? 'disabled' : ''}>${esc(c.answer[orig])}</button>`;
      }).join('') + '</div>';
    }
    let dock = '';
    if (g) {
      const last = S.pos + 1 >= S.items.length;
      dock = `<div class="fb ${g.correct ? 'ok' : 'ng'}" role="status"><div class="head">${g.correct ? '✓ 正解です' : '✗ 不正解です'}</div>
        ${g.correct ? '' : `<div>正解: <b class="${c.mono || c.type === 'fill' ? 'mono' : ''}">${esc(answerText(c))}</b></div>`}
        <div>${esc(c.explanation)}</div>
        ${g.willRetry ? '<div class="note">このセッションの最後に、もう一度出ます。</div>' : ''}</div>
        <button class="btn btn-primary" data-action="next">${last ? '結果を見る' : '次へ'}</button>`;
    } else if (c.type === 'fill') {
      dock = `<button class="btn btn-primary" data-action="check" ${Q.slots.every(x => x !== null) ? '' : 'disabled'}>確認する</button>`;
    } else if (c.type === 'order') {
      dock = `<button class="btn btn-primary" data-action="check" ${Q.seq.length === c.answer.length ? '' : 'disabled'}>確認する</button>`;
    }
    const pop = g && g.correct && g.fresh ? ' pop' : '';
    if (g) g.fresh = false;   // 動きは採点した直後の1回だけ
    return `<div class="screen ${cc}${pop}">${head}<div class="scroll">${partLabel}<h2 class="prompt">${esc(c.prompt)}</h2>${body}</div>${dock ? `<div class="dock">${dock}</div>` : ''}</div>`;
  }

  /* ---------- 結果 ---------- */
  function renderResult() {
    const sm = S.summary, td = today();
    const wrong = S.results.filter(r => !r.correct).map(r => cardById[r.cardId]);
    const tomorrow = Logic.dueCount(state, content, Logic.addDays(td, 1));
    const lesson = S.plan.lessonId ? lessonOf(S.plan.lessonId) : null;
    const lessonDone = lesson && Logic.isLessonDone(state, lesson);
    const next = Logic.pickNextLesson(state, content, null);
    const line = (name, p) => p.total ? `<div class="meta">${name}: ${p.correct}/${p.total}問 正解</div>` : '';
    const rate = sm.total ? Math.round(sm.correct / sm.total * 100) : 0;
    const C = 2 * Math.PI * 50;
    const donut = `<svg class="donut" role="img" aria-label="正答率${rate}%" viewBox="0 0 120 120">
        <circle class="d-ng" cx="60" cy="60" r="50"/>${sm.correct ? `<circle class="d-ok" cx="60" cy="60" r="50" stroke-dasharray="${(C * sm.correct / sm.total).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 60 60)"/>` : ''}
        <text x="60" y="68" text-anchor="middle">${rate}%</text></svg>
        <div class="tally"><span class="t-ok">✓ 正解 ${sm.correct}問</span><span class="t-ng">✗ 不正解 ${sm.total - sm.correct}問</span></div>`;
    return `<div class="screen ${colorClass(courseOfLesson(S.plan.lessonId) || courseOfLesson(S.results[0] && cardById[S.results[0].cardId].lessonId))}"><div class="top"><h1>おつかれさま<span class="sub">結果は初回の回答で数えています</span></h1></div>
      <div class="scroll">
        <div class="card score">${donut}
          ${line('復習', sm.review)}${line('新しいレッスン', sm.lesson)}
          ${lessonDone ? `<div class="chip done" style="align-self:flex-start">✓ 「${esc(lesson.title)}」を完了</div>` : ''}</div>
        <div class="card"><div class="sect" style="padding:0">次の復習</div>
          <div>${tomorrow ? `明日までに <b>${tomorrow}問</b> が復習の対象になります。` : '明日までの復習はありません。'}</div></div>
        ${wrong.length ? `<div class="sect">まちがえた問題</div>` + wrong.map(c => `<div class="card"><div class="wrong"><div>${esc(c.prompt)}</div><div class="a">✓ 正解: ${esc(answerText(c))}</div><div class="note">${esc(c.explanation)}</div></div></div>`).join('') : '<div class="card">全問正解でした。</div>'}
      </div>
      <div class="dock">${next ? '<button class="btn btn-primary" data-action="start-lesson-only">続けて次のレッスン</button>' : ''}
        <button class="btn ${next ? 'btn-ghost' : 'btn-primary'}" data-action="home">ホームへ</button></div></div>`;
  }

  /* ---------- 設定 ---------- */
  function renderSettings() {
    const st = state.user.settings;
    const le = state.user.lastExportAt;
    let panel = '';
    if (ui.panel === 'export') {
      panel = `<div class="card"><div class="sect" style="padding:0">書き出し(JSON)</div>
        <textarea id="exp" readonly aria-label="書き出しデータ">${esc(ui.exportText)}</textarea>
        <div class="row"><button class="btn btn-sm" data-action="exp-copy" style="flex:1">コピー</button>
        <button class="btn btn-sm" data-action="exp-save" style="flex:1">ファイルに保存</button></div>
        <p class="note">コピーした文章をメモなどに貼って保管しても構いません。取り込みでは、貼り付けでもファイル選択でも読み込めます。</p></div>`;
    } else if (ui.panel === 'import') {
      panel = `<div class="card"><div class="sect" style="padding:0">取り込み(JSON)</div>
        <input id="impfile" type="file" accept=".json,application/json" aria-label="JSONファイルを選ぶ">
        <textarea id="imp" placeholder="書き出したJSONをここに貼り付け" aria-label="取り込むJSON"></textarea>
        <button class="btn btn-sm" data-action="imp-go">内容を確認して取り込む</button>
        <p class="note">壊れたデータや別のアプリのデータは取り込まれず、今の進捗はそのまま残ります。</p></div>`;
    }
    return `<div class="screen"><div class="top"><button class="iconbtn" data-action="home" aria-label="ホームへ戻る">‹</button><h1>設定</h1></div>
      <div class="scroll">
        ${!saveOk ? `<div class="banner"><b>この環境では保存できていません。</b>書き出しで進捗を保管してください。</div>` : ''}
        ${ui.msg ? `<div class="msg ${ui.msg.kind}" role="status">${esc(ui.msg.text)}</div>` : ''}
        <div class="card"><div class="sect" style="padding:0">表示</div>
          <div class="seg" role="group" aria-label="テーマ">${[['auto', '自動'], ['light', 'ライト'], ['dark', 'ダーク']].map(([v, t]) => `<button data-action="theme" data-v="${v}" aria-pressed="${st.theme === v}">${t}</button>`).join('')}</div>
          <div class="field"><span>連続日数を表示する</span><button class="switch" data-action="toggle-streak" aria-pressed="${st.showStreak}" aria-label="連続日数を表示する"></button></div></div>
        <div class="card"><div class="sect" style="padding:0">データ</div>
          <div class="meta">最後の書き出し: ${le ? esc(le.slice(0, 10)) : 'まだありません'}</div>
          <div class="row"><button class="btn btn-sm" data-action="open-export" style="flex:1">書き出し</button><button class="btn btn-sm" data-action="open-import" style="flex:1">取り込み</button></div></div>
        ${panel}
        <div class="card"><div class="sect" style="padding:0">進捗のリセット</div>
          <p class="note">学習記録をすべて消して最初からにします。先に書き出しておくと戻せます。</p>
          <button class="btn btn-sm btn-danger" data-action="reset">進捗をリセット</button></div>
        <p class="note">コンテンツ版 ${esc(content.contentVersion)} ・ データ形式 v${Logic.SCHEMA_VERSION}</p>
      </div></div>`;
  }

  /* ---------- モーダル ---------- */
  function openModal(title, body, actions) { ui.modal = { title, body, actions }; render(); }
  function renderModal() {
    const m = ui.modal; if (!m) return '';
    return `<div class="overlay" role="dialog" aria-modal="true" aria-label="${esc(m.title)}"><div class="modal"><h2>${esc(m.title)}</h2><p>${esc(m.body)}</p>
      ${m.actions.map((a, i) => `<button class="btn ${a.kind || ''}" data-modal="${i}">${esc(a.label)}</button>`).join('')}</div></div>`;
  }

  /* ---------- 描画 ---------- */
  function render() {
    const screens = { home: renderHome, course: renderCourse, session: renderSession, result: renderResult, settings: renderSettings };
    const keep = document.activeElement && document.activeElement.id;
    const scrolls = $app.querySelector('.scroll');
    const st = scrolls ? scrolls.scrollTop : 0;
    const imp = document.getElementById('imp') ? document.getElementById('imp').value : null;
    $app.innerHTML = (TEST ? devbar() : '') + screens[ui.screen]() + renderModal();
    const ns = $app.querySelector('.scroll');
    if (ns && ui._keepScroll) ns.scrollTop = st;
    ui._keepScroll = false;
    if (ui.screen === 'course' && !st) { const cl = $app.querySelector('.lesson.cur'); if (cl && cl.scrollIntoView) { try { cl.scrollIntoView({ block: 'center' }); } catch (e) {} } }
    if (imp !== null && document.getElementById('imp')) document.getElementById('imp').value = imp;
    const ex = document.getElementById('exp'); if (ex && ui.panel === 'export') ex.value = ui.exportText;
    void keep;
  }
  function devbar() {
    return `<div class="devbar"><span>TEST ${esc(today())}</span><button data-action="dev-plus">+1日</button><button data-action="dev-minus">−1日</button><button data-action="dev-test">自己テスト</button></div>`;
  }
  function go(screen, extra) { ui = Object.assign(ui, { screen, modal: null, panel: null, msg: null }, extra || {}); render(); const sc = $app.querySelector('.scroll'); if (sc) sc.scrollTop = 0; }

  /* ---------- 書き出し・取り込み ---------- */
  async function doSave() {
    const name = 'fe-sukima-' + today() + '.json';
    try {
      const dl = window.claude && window.claude.use ? await window.claude.use('downloads') : null;
      if (dl) { await dl.save({ filename: name, data: ui.exportText }); return true; }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([ui.exportText], { type: 'application/json' }));
      a.download = name; document.body.appendChild(a); a.click(); a.remove();
      return true;
    } catch (e) { return false; }
  }
  function markExported() { state.user.lastExportAt = clock.now().toISOString(); persist(); }
  function tryImport(text) {
    let obj;
    try { obj = Storage.importState(text); } catch (e) { return { ok: false, error: 'JSONとして読めませんでした。内容が途中で切れていないか確認してください。' }; }
    return Logic.validateImport(obj);
  }

  /* ---------- イベント ---------- */
  document.addEventListener('click', async ev => {
    const mEl = ev.target.closest('[data-modal]');
    if (mEl && ui.modal) { const a = ui.modal.actions[+mEl.dataset.modal]; ui.modal = null; if (a && a.fn) a.fn(); else render(); return; }
    const el = ev.target.closest('[data-action]'); if (!el) return;
    const d = el.dataset;
    switch (d.action) {
      case 'home': return go('home');
      case 'settings': return go('settings');
      case 'course': return go('course', { courseId: d.id });
      case 'start-full': return startSession({ mode: 'full' });
      case 'start-review': return startSession({ mode: 'review' });
      case 'start-course': return startSession({ mode: 'full', courseId: d.id });
      case 'start-lesson': return startSession({ mode: 'full', lessonId: d.id });
      case 'start-lesson-only': return startSession({ mode: 'lesson' });
      case 'quit':
        return openModal('途中でやめますか?', '答えた分の記録は保存されています。', [
          { label: 'やめてホームへ', kind: 'btn-danger', fn: () => go('home') }, { label: '続ける', kind: 'btn-primary' }]);
      case 'next': return advance();
      case 'pick': { const Q = S.Q; if (Q.graded) return; Q.picked = +d.pos; return submit(Q.disp.choiceOrder[Q.picked]); }
      case 'tok': { const Q = S.Q; if (Q.graded) return; const i = Q.slots.indexOf(null); if (i < 0) return; Q.slots[i] = +d.orig; return render(); }
      case 'slot': { const Q = S.Q; if (Q.graded) return; Q.slots[+d.i] = null; return render(); }
      case 'seq': { const Q = S.Q; if (Q.graded) return; Q.seq.push(+d.orig); return render(); }
      case 'unseq': { const Q = S.Q; if (Q.graded) return; Q.seq.splice(+d.i, 1); return render(); }
      case 'check': {
        const Q = S.Q, c = Q.card;
        return c.type === 'fill' ? submit(Q.slots.map(t => c.choices[t])) : submit(Q.seq.map(o => c.answer[o]));
      }
      case 'theme': state.user.settings.theme = d.v; applyTheme(); persist(); ui._keepScroll = true; return render();
      case 'toggle-streak': state.user.settings.showStreak = !state.user.settings.showStreak; persist(); ui._keepScroll = true; return render();
      case 'open-export': ui.panel = 'export'; ui.exportText = Storage.exportState(state); ui.msg = null; return render();
      case 'open-import': ui.panel = 'import'; ui.msg = null; return render();
      case 'exp-copy': {
        try { await navigator.clipboard.writeText(ui.exportText); markExported(); ui.msg = { kind: 'ok', text: 'コピーしました。メモなどに貼って保管してください。' }; }
        catch (e) { const t = document.getElementById('exp'); if (t) { t.select(); } ui.msg = { kind: 'ng', text: 'コピーできませんでした。選択した文章を長押しでコピーしてください。' }; }
        ui._keepScroll = true; render(); { const t = document.getElementById('exp'); if (t && ui.msg.kind === 'ng') t.select(); } return;
      }
      case 'exp-save': {
        const ok = await doSave();
        if (ok) markExported();
        ui.msg = ok ? { kind: 'ok', text: '保存を依頼しました。保存先で確認してください。' } : { kind: 'ng', text: 'ファイルに保存できませんでした。「コピー」を使ってください。' };
        ui._keepScroll = true; return render();
      }
      case 'imp-go': {
        const text = (document.getElementById('imp').value || '').trim();
        if (!text) { ui.msg = { kind: 'ng', text: '取り込むJSONが空です。貼り付けるか、ファイルを選んでください。' }; ui._keepScroll = true; return render(); }
        const r = tryImport(text);
        if (!r.ok) { ui.msg = { kind: 'ng', text: '取り込めませんでした: ' + r.error + '(今の進捗はそのままです)' }; ui._keepScroll = true; return render(); }
        const n = Object.keys(r.state.progress).length;
        return openModal('今の進捗を上書きしますか?', `取り込む内容: 学習済み ${n}問、連続 ${r.state.user.streak.count}日。今の進捗は置き換わります。`, [
          { label: '上書きして取り込む', kind: 'btn-primary', fn: () => { state = r.state; applyTheme(); persist(); ui.panel = null; ui.msg = { kind: 'ok', text: '取り込みました。' }; render(); } },
          { label: 'やめる' }]);
      }
      case 'reset':
        return openModal('進捗をリセットしますか?', 'すべての学習記録が消えます。元に戻せません(先に書き出しておけば戻せます)。', [
          { label: 'リセットする', kind: 'btn-danger', fn: () => { state = Logic.defaultState(content); applyTheme(); persist(); ui.msg = { kind: 'ok', text: 'リセットしました。' }; render(); } },
          { label: 'やめる', kind: 'btn-primary' }]);
      case 'dev-plus': clock.offsetDays++; return render();
      case 'dev-minus': clock.offsetDays--; return render();
      case 'dev-test': { const r = Logic.selfTests(content); window.__selftest = r; r.forEach(x => console.log((x.ok ? 'PASS ' : 'FAIL ') + x.name + (x.err ? ' ' + x.err : ''))); console.log('selftest ' + r.filter(x => x.ok).length + '/' + r.length); return; }
    }
  });
  document.addEventListener('change', ev => {
    if (ev.target.id !== 'impfile' || !ev.target.files[0]) return;
    const fr = new FileReader();
    fr.onload = () => { const t = document.getElementById('imp'); if (t) t.value = String(fr.result); };
    fr.readAsText(ev.target.files[0]);
  });

  /* ---------- 起動 ---------- */
  async function boot() {
    const r = await Storage.getState();
    saveOk = r.ok;
    if (r.state) {
      const v = Logic.validateState(r.state);
      if (v.ok) state = r.state;
      else { state = Logic.defaultState(content); loadNotice = '保存データを読み込めなかったため、最初から始めます(' + v.error + ')。'; }
    } else state = Logic.defaultState(content);
    state.contentVersion = content.contentVersion;
    applyTheme();
    if (TEST) {
      window.__app = { Logic, Storage, content, clock, get state() { return state; }, set state(v) { state = v; }, get S() { return S; }, get ui() { return ui; }, render, persist };
      const r2 = Logic.selfTests(content); window.__selftest = r2;
      console.log('selftest ' + r2.filter(x => x.ok).length + '/' + r2.length);
    }
    render();
  }
  boot();
})();
