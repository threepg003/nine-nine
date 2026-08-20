/* ============================================================
   九九乘法记忆小站 —— 交互逻辑
   纯原生 JS，无框架、无外部资源，file:// 与 GitHub Pages 均可用
   ============================================================ */

/* ---------------- 基础数据 ---------------- */

const CN_DIGIT = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九"];

// 将数字转为中文读数（用于积：1-81）
// 口诀读法特殊：10 读"一十"（如 2×5=10 → 二五一十），其余按常规读数
function cnNumber(n) {
  if (n === 10) return "一十";
  if (n < 10) return CN_DIGIT[n];
  if (n < 20) return "十" + (n % 10 === 0 ? "" : CN_DIGIT[n % 10]);
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  return CN_DIGIT[tens] + "十" + (ones === 0 ? "" : CN_DIGIT[ones]);
}

// 生成 45 条口诀
function buildVerses() {
  const verses = [];
  for (let a = 1; a <= 9; a++) {
    for (let b = a; b <= 9; b++) {
      const result = a * b;
      const cn = CN_DIGIT[a] + CN_DIGIT[b] + (result < 10 ? "得" + CN_DIGIT[result] : cnNumber(result));
      verses.push({ a, b, result, cn, formula: a + " × " + b + " = " + result });
    }
  }
  return verses;
}

const VERSES = buildVerses();

/* ---------------- 状态与持久化 ---------------- */

const DEFAULT_SETTINGS = {
  sound: true,       // 音效
  voice: true,       // 语音朗读
  ranges: [1, 2, 3, 4, 5, 6, 7, 8, 9], // 出题范围
  perRound: 10,      // 每轮题数
};

const DEFAULT_STATS = { correct: 0, total: 0, stars: 0 };

const MISTAKE_LIMIT = 50;   // 错题本上限

let settings = load("nineNineSettings", DEFAULT_SETTINGS);
let stats = load("nineNineStats", DEFAULT_STATS);
let mistakes = loadMistakes();

function save(key, obj) {
  try { localStorage.setItem(key, JSON.stringify(obj)); } catch (e) { /* 忽略 */ }
}

function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? Object.assign({}, fallback, JSON.parse(raw)) : Object.assign({}, fallback);
  } catch (e) {
    return Object.assign({}, fallback);
  }
}

function loadMistakes() {
  try {
    const raw = localStorage.getItem("mistakes");
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
}

function saveMistakes() {
  save("mistakes", mistakes);
}

// 超过上限时，保留"错误次数多 + 最近答错"的条目
function trimMistakes() {
  if (mistakes.length <= MISTAKE_LIMIT) return;
  mistakes.sort(function (p, q) {
    if (q.wrongCount !== p.wrongCount) return q.wrongCount - p.wrongCount;
    return q.lastWrongAt - p.lastWrongAt;
  });
  mistakes = mistakes.slice(0, MISTAKE_LIMIT);
}

// 记录一道错题（以"被乘数×乘数"去重，内部规范化保证唯一）
function recordMistake(a, b, ans) {
  const x = Math.min(a, b);
  const y = Math.max(a, b);
  const key = x + "x" + y;
  const now = Date.now();
  const idx = mistakes.findIndex(function (m) { return m.key === key; });
  if (idx >= 0) {
    mistakes[idx].wrongCount++;
    mistakes[idx].lastWrongAt = now;
  } else {
    mistakes.push({
      key: key, a: x, b: y, expression: x + " × " + y, answer: x * y,
      wrongCount: 1, firstWrongAt: now, lastWrongAt: now
    });
    trimMistakes();
  }
  saveMistakes();
  renderMistakeBadge();
}

function renderMistakeBadge() {
  const badge = $("mistakeBadge");
  if (!badge) return;
  if (mistakes.length > 0) {
    badge.textContent = mistakes.length > 99 ? "99+" : String(mistakes.length);
    badge.classList.remove("hidden");
  } else {
    badge.classList.add("hidden");
  }
}

/* ---------------- 语音朗读 ---------------- */

// 缓存语音列表：安卓上 getVoices() 是异步加载的，首次可能为空
let cachedVoices = [];

function loadVoices() {
  if (!("speechSynthesis" in window)) return;
  cachedVoices = speechSynthesis.getVoices();
}

function speak(text) {
  if (!settings.voice || !("speechSynthesis" in window)) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "zh-CN";
    u.rate = 1.7;
    // 有可用的中文语音才显式指定，避免指定不兼容 voice 导致无声
    const zhVoice = cachedVoices.find(function (v) {
      return /^zh(-|_)/i.test(v.lang);
    });
    if (zhVoice) u.voice = zhVoice;
    // 安卓上 cancel() 后立即 speak() 可能被吞，加短延时再朗读
    setTimeout(function () {
      try {
        speechSynthesis.resume();
        speechSynthesis.speak(u);
      } catch (e) { /* 忽略朗读异常 */ }
    }, 60);
  } catch (e) { /* 忽略朗读异常 */ }
}

if ("speechSynthesis" in window) {
  loadVoices();
  speechSynthesis.onvoiceschanged = loadVoices;
  // 部分机型语音列表加载很慢，多等几次
  setTimeout(loadVoices, 300);
  setTimeout(loadVoices, 1000);
}

/* ---------------- 音效（Web Audio 生成，无外部文件） ---------------- */

let audioCtx = null;

function getAudioCtx() {
  try {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
    }
    if (audioCtx.state === "suspended") audioCtx.resume();
    return audioCtx;
  } catch (e) {
    return null;
  }
}

function tone(freq, start, dur, vol) {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "triangle";
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(vol, ctx.currentTime + start);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + dur);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + start);
  osc.stop(ctx.currentTime + start + dur + 0.02);
}

function playCorrect() {
  if (!settings.sound) return;
  tone(523.25, 0, 0.18, 0.25);
  tone(659.25, 0.16, 0.18, 0.25);
  tone(783.99, 0.32, 0.28, 0.25);
}

function playWrong() {
  if (!settings.sound) return;
  tone(220, 0, 0.22, 0.2);
  tone(165, 0.2, 0.3, 0.18);
}

function playClick() {
  if (!settings.sound) return;
  tone(600, 0, 0.08, 0.15);
}

/* ---------------- DOM 引用 ---------------- */

const $ = function (id) { return document.getElementById(id); };

const tabs = $("tabs");
const cardGrid = $("cardGrid");
const filterRow = $("filterRow");
const starTotalEl = $("starTotal");

const quizStart = $("quizStart");
const quizPlay = $("quizPlay");
const quizEnd = $("quizEnd");
const quizIndexEl = $("quizIndex");
const quizScoreEl = $("quizScore");
const quizQuestionEl = $("quizQuestion");
const quizOptionsEl = $("quizOptions");
const quizFeedbackEl = $("quizFeedback");
const quizNextWrap = $("quizNextWrap");
const startBtn = $("startBtn");
const nextBtn = $("nextBtn");
const againBtn = $("againBtn");
const endEmojiEl = $("endEmoji");
const endTitleEl = $("endTitle");
const endStarsEl = $("endStars");
const endDetailEl = $("endDetail");
const endPraiseEl = $("endPraise");

const soundToggle = $("soundToggle");
const voiceToggle = $("voiceToggle");
const rangeRow = $("rangeRow");
const numRow = $("numRow");
const statsBox = $("statsBox");
const resetBtn = $("resetBtn");

const mistakeStart = $("mistakeStart");
const mistakeHint = $("mistakeHint");
const mistakeStartBtn = $("mistakeStartBtn");
const clearMistakesBtn = $("clearMistakesBtn");
const mistakePlay = $("mistakePlay");
const mistakeIndexEl = $("mistakeIndex");
const mistakeScoreEl = $("mistakeScore");
const mistakeQuestionEl = $("mistakeQuestion");
const mistakeOptionsEl = $("mistakeOptions");
const mistakeFeedbackEl = $("mistakeFeedback");
const mistakeNextWrap = $("mistakeNextWrap");
const mistakeNextBtn = $("mistakeNextBtn");
const mistakeEnd = $("mistakeEnd");
const mistakeEndEmojiEl = $("mistakeEndEmoji");
const mistakeEndTitleEl = $("mistakeEndTitle");
const mistakeEndStarsEl = $("mistakeEndStars");
const mistakeEndDetailEl = $("mistakeEndDetail");
const mistakeAgainBtn = $("mistakeAgainBtn");

/* ---------------- Tab 切换 ---------------- */

tabs.addEventListener("click", function (e) {
  const btn = e.target.closest(".tab-btn");
  if (!btn) return;
  playClick();
  document.querySelectorAll(".tab-btn").forEach(function (b) {
    b.classList.toggle("active", b === btn);
  });
  document.querySelectorAll(".panel").forEach(function (p) {
    p.classList.remove("active");
  });
  $("panel-" + btn.dataset.tab).classList.add("active");
  if (btn.dataset.tab === "mistakes") renderMistakeStart();
});

/* ---------------- 学习模式 ---------------- */

function numClass(n) {
  return "num-" + n;
}

function renderVerses(filterNum) {
  cardGrid.innerHTML = "";
  VERSES.forEach(function (v) {
    if (filterNum && v.a !== filterNum) return;
    const card = document.createElement("div");
    card.className = "verse-card " + numClass(v.a);
    card.innerHTML =
      '<div class="formula">' + v.formula + "</div>" +
      '<div class="cn">' + v.cn + "</div>";
    card.addEventListener("click", function () {
      playClick();
      speak(v.cn + "。" + v.formula);
    });
    cardGrid.appendChild(card);
  });
}

function renderFilters() {
  filterRow.innerHTML = "";
  const allBtn = document.createElement("button");
  allBtn.className = "filter-btn active";
  allBtn.dataset.num = "all";
  allBtn.textContent = "全部";
  filterRow.appendChild(allBtn);

  for (let n = 1; n <= 9; n++) {
    const btn = document.createElement("button");
    btn.className = "filter-btn";
    btn.dataset.num = String(n);
    btn.textContent = n;
    filterRow.appendChild(btn);
  }

  filterRow.addEventListener("click", function (e) {
    const btn = e.target.closest(".filter-btn");
    if (!btn) return;
    playClick();
    filterRow.querySelectorAll(".filter-btn").forEach(function (b) {
      b.classList.toggle("active", b === btn);
    });
    const num = btn.dataset.num === "all" ? 0 : parseInt(btn.dataset.num, 10);
    renderVerses(num);
  });
}

/* ---------------- 练习模式 ---------------- */

let questions = [];     // [{a,b,ans,options:[...]}]
let quizIndex = 0;      // 当前第几题（0 起）
let quizCorrect = 0;    // 答对数
let answered = false;   // 当前题是否已作答

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
  return arr;
}

function makeWrongAnswers(ans, a, b) {
  const set = new Set();
  const candidates = [
    ans + 1, ans - 1,
    ans + a, ans - a,
    ans + b, ans - b,
    a * (b + 1), a * (b - 1),
    (a + 1) * b, (a - 1) * b,
  ];
  candidates.forEach(function (c) {
    if (c !== ans && c > 0 && c <= 81) set.add(c);
  });
  // 不足则补随机数
  while (set.size < 3) {
    const r = 1 + Math.floor(Math.random() * 81);
    if (r !== ans) set.add(r);
  }
  return shuffle(Array.from(set)).slice(0, 3);
}

function buildQuestions() {
  const list = [];
  const range = settings.ranges.slice();
  for (let i = 0; i < settings.perRound; i++) {
    const a = range[Math.floor(Math.random() * range.length)];
    const b = range[Math.floor(Math.random() * range.length)];
    const x = Math.min(a, b);
    const y = Math.max(a, b);
    const ans = x * y;
    const wrong = makeWrongAnswers(ans, x, y);
    const options = shuffle([ans].concat(wrong));
    list.push({ a: x, b: y, ans: ans, options: options });
  }
  return list;
}

function startQuiz() {
  quizStart.classList.add("hidden");
  quizEnd.classList.add("hidden");
  quizPlay.classList.remove("hidden");
  questions = buildQuestions();
  quizIndex = 0;
  quizCorrect = 0;
  renderQuestion();
}

function renderQuestion() {
  answered = false;
  const q = questions[quizIndex];
  quizIndexEl.textContent = "第 " + (quizIndex + 1) + " / " + questions.length + " 题";
  quizScoreEl.textContent = "⭐ " + quizCorrect;
  quizQuestionEl.textContent = q.a + " × " + q.b + " = ？";
  quizFeedbackEl.className = "quiz-feedback hidden";
  quizFeedbackEl.textContent = "";
  quizNextWrap.classList.add("hidden");
  quizOptionsEl.innerHTML = "";

  q.options.forEach(function (val) {
    const btn = document.createElement("button");
    btn.className = "option-btn";
    btn.textContent = String(val);
    btn.addEventListener("click", function () {
      onAnswer(btn, val, q);
    });
    quizOptionsEl.appendChild(btn);
  });
}

function onAnswer(btn, val, q) {
  if (answered) return;
  answered = true;

  const buttons = quizOptionsEl.querySelectorAll(".option-btn");
  buttons.forEach(function (b) {
    b.classList.add("disabled");
    const n = parseInt(b.textContent, 10);
    if (n === q.ans) b.classList.add("correct");
  });

  const verse = VERSES.find(function (v) {
    return (v.a === q.a && v.b === q.b && v.result === q.ans);
  });

  if (val === q.ans) {
    quizCorrect++;
    playCorrect();
    quizFeedbackEl.textContent = "✅ 答对啦！真棒！";
    quizFeedbackEl.className = "quiz-feedback good";
    speak(q.a + " 乘 " + q.b + " 等于 " + q.ans + "。");
  } else {
    playWrong();
    btn.classList.add("wrong");
    recordMistake(q.a, q.b, q.ans);
    quizFeedbackEl.textContent = "❌ 没关系，" + q.a + " × " + q.b + " = " + q.ans + "（" + verse.cn + "）";
    quizFeedbackEl.className = "quiz-feedback bad";
    speak(q.a + " 乘 " + q.b + " 等于 " + q.ans + "，口诀是 " + verse.cn + "。");
  }

  nextBtn.textContent = quizIndex + 1 >= questions.length ? "🏁 看成绩" : "下一题 ➡️";
  quizNextWrap.classList.remove("hidden");
}

function showEnd() {
  quizPlay.classList.add("hidden");
  quizEnd.classList.remove("hidden");

  const rate = quizCorrect / questions.length;
  const stars = rate >= 0.9 ? 3 : rate >= 0.7 ? 2 : rate >= 0.5 ? 1 : 0;

  stats.stars += stars;
  stats.correct += quizCorrect;
  stats.total += questions.length;
  save("nineNineStats", stats);
  renderStarCount();
  renderStats();

  endPraiseEl.classList.add("hidden");
  if (stars === 3) {
    endEmojiEl.textContent = "🏆";
    endTitleEl.textContent = "太棒了！全对！";
    endPraiseEl.classList.remove("hidden");
  } else if (stars === 2) {
    endEmojiEl.textContent = "🌟";
    endTitleEl.textContent = "真不错，继续加油！";
  } else if (stars === 1) {
    endEmojiEl.textContent = "💪";
    endTitleEl.textContent = "有进步，再练练！";
  } else {
    endEmojiEl.textContent = "🍀";
    endTitleEl.textContent = "别灰心，再来一次！";
  }

  endStarsEl.textContent = "⭐".repeat(stars) + "☆".repeat(3 - stars);
  endDetailEl.textContent = questions.length + " 题答对 " + quizCorrect + " 题";
}

nextBtn.addEventListener("click", function () {
  playClick();
  quizIndex++;
  if (quizIndex < questions.length) {
    renderQuestion();
  } else {
    showEnd();
  }
});

startBtn.addEventListener("click", function () {
  playClick();
  if (settings.ranges.length === 0) {
    alert("请先在设置里勾选出题范围哦！");
    return;
  }
  startQuiz();
});

againBtn.addEventListener("click", function () {
  playClick();
  startQuiz();
});

/* ---------------- 设置面板 ---------------- */

function renderSettingsUI() {
  soundToggle.checked = settings.sound;
  voiceToggle.checked = settings.voice;

  // 出题范围
  rangeRow.innerHTML = "";
  for (let n = 1; n <= 9; n++) {
    const label = document.createElement("label");
    label.className = "range-label" + (settings.ranges.indexOf(n) >= 0 ? " checked" : "");
    label.innerHTML = '<input type="checkbox" value="' + n + '">' + n;
    rangeRow.appendChild(label);
  }

  // 每轮题数
  numRow.innerHTML = "";
  [5, 10, 15, 20].forEach(function (n) {
    const label = document.createElement("label");
    label.className = "num-label" + (settings.perRound === n ? " checked" : "");
    label.innerHTML = '<input type="radio" name="perRound" value="' + n + '">' + n + " 题";
    numRow.appendChild(label);
  });
}

soundToggle.addEventListener("change", function () {
  settings.sound = this.checked;
  save("nineNineSettings", settings);
});

voiceToggle.addEventListener("change", function () {
  settings.voice = this.checked;
  save("nineNineSettings", settings);
  if (this.checked) speak("声音开啦！");
});

rangeRow.addEventListener("change", function (e) {
  if (e.target.tagName !== "INPUT") return;
  const n = parseInt(e.target.value, 10);
  if (e.target.checked) {
    if (settings.ranges.indexOf(n) < 0) settings.ranges.push(n);
  } else {
    if (settings.ranges.length <= 1) {
      alert("至少要选一个数字哦！");
      e.target.checked = true;
      return;
    }
    settings.ranges = settings.ranges.filter(function (x) { return x !== n; });
  }
  settings.ranges.sort(function (x, y) { return x - y; });
  save("nineNineSettings", settings);
  renderSettingsUI();
});

numRow.addEventListener("change", function (e) {
  if (e.target.tagName !== "INPUT") return;
  settings.perRound = parseInt(e.target.value, 10);
  save("nineNineSettings", settings);
  renderSettingsUI();
});

function renderStats() {
  const total = stats.total;
  if (total === 0) {
    statsBox.textContent = "还没有练习记录，快去闯关吧！🎉";
    return;
  }
  const rate = Math.round((stats.correct / total) * 100);
  statsBox.textContent =
    "🏆 累计星星：" + stats.stars + "\n" +
    "✅ 答对题目：" + stats.correct + " 题\n" +
    "📝 答题总数：" + total + " 题\n" +
    "📈 正确率：" + rate + "%";
}

function renderStarCount() {
  starTotalEl.textContent = String(stats.stars);
}

resetBtn.addEventListener("click", function () {
  if (!confirm("确定要清空所有练习记录吗？")) return;
  stats = Object.assign({}, DEFAULT_STATS);
  save("nineNineStats", stats);
  renderStarCount();
  renderStats();
  playClick();
});

/* ---------------- 错题练习 ---------------- */

let mQuestions = [];   // [{a,b,ans,key,options:[...]}]
let mIndex = 0;        // 当前第几题（0 起）
let mCorrect = 0;      // 答对数
let mAnswered = false; // 当前题是否已作答

function renderMistakeStart() {
  mistakePlay.classList.add("hidden");
  mistakeEnd.classList.add("hidden");
  mistakeStart.classList.remove("hidden");
  const n = mistakes.length;
  if (n === 0) {
    mistakeHint.textContent = "没有错题，继续去闯关吧！";
    mistakeStartBtn.classList.add("hidden");
    clearMistakesBtn.classList.add("hidden");
  } else {
    mistakeHint.textContent = "共有 " + n + " 道错题，来消灭它们吧！";
    mistakeStartBtn.classList.remove("hidden");
    clearMistakesBtn.classList.remove("hidden");
  }
}

// 按错误次数加权随机抽取题目，每道错题每轮至多出现一次
function buildMistakeQuestions() {
  const pool = [];
  mistakes.forEach(function (m) {
    for (let i = 0; i < m.wrongCount; i++) pool.push(m);
  });
  const count = Math.min(10, mistakes.length);
  const used = new Set();
  const list = [];
  while (list.length < count) {
    const m = pool[Math.floor(Math.random() * pool.length)];
    if (used.has(m.key)) continue;
    used.add(m.key);
    const wrong = makeWrongAnswers(m.answer, m.a, m.b);
    list.push({ a: m.a, b: m.b, ans: m.answer, key: m.key, options: shuffle([m.answer].concat(wrong)) });
  }
  return list;
}

function startMistakeQuiz() {
  mistakeStart.classList.add("hidden");
  mistakeEnd.classList.add("hidden");
  mistakePlay.classList.remove("hidden");
  mQuestions = buildMistakeQuestions();
  mIndex = 0;
  mCorrect = 0;
  renderMistakeQuestion();
}

function renderMistakeQuestion() {
  mAnswered = false;
  const q = mQuestions[mIndex];
  mistakeIndexEl.textContent = "第 " + (mIndex + 1) + " / " + mQuestions.length + " 题";
  mistakeScoreEl.textContent = "⭐ " + mCorrect;
  mistakeQuestionEl.textContent = q.a + " × " + q.b + " = ？";
  mistakeFeedbackEl.className = "quiz-feedback hidden";
  mistakeFeedbackEl.textContent = "";
  mistakeNextWrap.classList.add("hidden");
  mistakeOptionsEl.innerHTML = "";

  q.options.forEach(function (val) {
    const btn = document.createElement("button");
    btn.className = "option-btn";
    btn.textContent = String(val);
    btn.addEventListener("click", function () {
      onMistakeAnswer(btn, val, q);
    });
    mistakeOptionsEl.appendChild(btn);
  });
}

function onMistakeAnswer(btn, val, q) {
  if (mAnswered) return;
  mAnswered = true;

  const buttons = mistakeOptionsEl.querySelectorAll(".option-btn");
  buttons.forEach(function (b) {
    b.classList.add("disabled");
    const n = parseInt(b.textContent, 10);
    if (n === q.ans) b.classList.add("correct");
  });

  const verse = VERSES.find(function (v) {
    return (v.a === q.a && v.b === q.b && v.result === q.ans);
  });

  if (val === q.ans) {
    mCorrect++;
    playCorrect();
    mistakeFeedbackEl.textContent = "✅ 答对啦！这道错题消灭了！";
    mistakeFeedbackEl.className = "quiz-feedback good";
    speak(q.a + " 乘 " + q.b + " 等于 " + q.ans + "。");
    // 答对：从错题本移除
    mistakes = mistakes.filter(function (m) { return m.key !== q.key; });
    saveMistakes();
    renderMistakeBadge();
  } else {
    playWrong();
    btn.classList.add("wrong");
    mistakeFeedbackEl.textContent = "❌ 没关系，" + q.a + " × " + q.b + " = " + q.ans + "（" + verse.cn + "）";
    mistakeFeedbackEl.className = "quiz-feedback bad";
    speak(q.a + " 乘 " + q.b + " 等于 " + q.ans + "，口诀是 " + verse.cn + "。");
    // 答错：次数 +1，保留且后续出现概率更高
    const idx = mistakes.findIndex(function (m) { return m.key === q.key; });
    if (idx >= 0) {
      mistakes[idx].wrongCount++;
      mistakes[idx].lastWrongAt = Date.now();
    }
    saveMistakes();
    renderMistakeBadge();
  }

  mistakeNextBtn.textContent = mIndex + 1 >= mQuestions.length ? "🏁 看成绩" : "下一题 ➡️";
  mistakeNextWrap.classList.remove("hidden");
}

function showMistakeEnd() {
  mistakePlay.classList.add("hidden");
  mistakeEnd.classList.remove("hidden");
  const total = mQuestions.length;
  const remaining = mistakes.length;
  const stars = total === 0 ? 0 : Math.round((mCorrect / total) * 3);

  if (remaining === 0) {
    mistakeEndEmojiEl.textContent = "🎉";
    mistakeEndTitleEl.textContent = "错题全部消灭！";
  } else if (mCorrect === total) {
    mistakeEndEmojiEl.textContent = "🌟";
    mistakeEndTitleEl.textContent = "真棒，全答对了！";
  } else {
    mistakeEndEmojiEl.textContent = "💪";
    mistakeEndTitleEl.textContent = "继续加油！";
  }
  mistakeEndStarsEl.textContent = "⭐".repeat(stars) + "☆".repeat(3 - stars);
  mistakeEndDetailEl.textContent = total + " 题答对 " + mCorrect + " 题，还剩 " + remaining + " 道错题";
}

mistakeStartBtn.addEventListener("click", function () {
  playClick();
  if (mistakes.length === 0) return;
  startMistakeQuiz();
});

mistakeNextBtn.addEventListener("click", function () {
  playClick();
  mIndex++;
  if (mIndex < mQuestions.length) {
    renderMistakeQuestion();
  } else {
    showMistakeEnd();
  }
});

mistakeAgainBtn.addEventListener("click", function () {
  playClick();
  if (mistakes.length === 0) {
    renderMistakeStart();
  } else {
    startMistakeQuiz();
  }
});

clearMistakesBtn.addEventListener("click", function () {
  if (!confirm("确定要清空所有错题吗？")) return;
  mistakes = [];
  saveMistakes();
  renderMistakeBadge();
  renderMistakeStart();
  playClick();
});

/* ---------------- 初始化 ---------------- */

function init() {
  renderFilters();
  renderVerses(0);
  renderSettingsUI();
  renderStarCount();
  renderStats();
  renderMistakeBadge();
}

init();
