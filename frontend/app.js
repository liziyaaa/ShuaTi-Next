import { types, readFile, parseRow, labels, key } from "./import.js";
import {
  openDB,
  persist,
  read,
  change,
  revision,
  importPlan,
  legacySource,
  correct,
  content,
  stats,
  batch,
  materialize,
  call,
  validateBackup,
} from "./data.js";
import { icon as i } from "./icons.js";
import { accountName } from "./account.js";
const $ = (s) => document.querySelector(s),
  scroller = $("#page-scroll"),
  main = $("main"),
  dlg = $("dialog");
// On phones keep the glass bar outside the scroll layer, including in standalone mode.
const compact = matchMedia("(max-width: 900px)");
function placeNav() {
  const bar = $("nav");
  if (compact.matches) scroller.after(bar);
  else $("#identity").before(bar);
}
compact.addEventListener("change", placeNav);
placeNav();

const e = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const btn = (a, label, cls = "soft", name = "", id = "") =>
  `<button type="button" data-go="${a}" data-id="${e(id)}" class="${cls}">${name ? i(name) : ""}${e(label)}</button>`;
const ico = (a, name, title, id = "") =>
  `<button type="button" aria-label="${title}" title="${title}" class="ico" data-go="${a}" data-id="${e(id)}">${i(name)}</button>`;
const field = (label, name, value = "", attrs = "") =>
  `<label>${label}<input name="${name}" value="${e(value)}" ${attrs}></label>`;
const heading = (title, right = "") =>
  `<div class="row heading"><h1>${e(title)}</h1>${right}</div>`;
const hint = (t) => `<p class="muted">${e(t)}</p>`;
const duck = (name, size = 144) =>
  `<img class="duck" src="/duck-${name}.webp" width="${size}" height="${size}" alt="">`;
const empty = (text, art = "empty", action = "") =>
  `<section class="empty">${duck(art)}<h2>${e(text)}</h2>${action}</section>`;
function segmented(items, value) {
  return `<div class="segmented-strong seg">${items
    .map(
      ([id, label, action, aria]) =>
        `<button type="button" class="button ${id === value ? "button-active" : ""}" aria-pressed="${id === value}" data-go="${action}" data-id="${id}" ${aria ? `aria-label="${aria}"` : ""}>${label}</button>`,
    )
    .join(
      "",
    )}<span class="segmented-highlight" aria-hidden="true"></span></div>`;
}
const submit = (t) =>
  `<button class="primary full" type="submit">${t}</button>`;
const time = (t) =>
  new Date(t).toLocaleString("zh-CN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
let timer;
function toast(msg) {
  const el = $("#toast");
  (dlg.open ? dlg : document.body).append(el);
  el.hidden = false;
  el.textContent = msg;
  clearTimeout(timer);
  timer = setTimeout(() => (el.hidden = true), 3200);
}
function error(ex) {
  console.warn(ex);
  toast(
    ex.message === "Failed to fetch"
      ? "网络不可用，已保存的数据仍可练习"
      : ex.message || "操作失败",
  );
}
function modal(title, text, handler, kind = "") {
  dlg.className = kind;
  document.body.append($("#toast"));
  dlg.innerHTML = `<div class="row"><h2 id="dialogtitle" tabindex="-1" autofocus>${e(title)}</h2>${ico("close", "x", "关闭")}</div><form>${text}</form>`;
  dlg.querySelector("form").onsubmit = async (ev) => {
    ev.preventDefault();
    const form = ev.currentTarget;
    if (form.dataset.busy) return;
    form.dataset.busy = "1";
    try {
      await handler?.(Object.fromEntries(new FormData(form)), form);
    } catch (ex) {
      error(ex);
    } finally {
      delete form.dataset.busy;
    }
  };
  if (!dlg.open) dlg.showModal();
  else $("#dialogtitle").focus({ preventScroll: true });
  dlg.scrollTop = 0;
}
dlg.onclose = () => {
  const el = dlg.querySelector("#toast");
  if (el) document.body.append(el);
};
const close = () => dlg.close();
const ask = (title, body, action, fn, art = "") =>
  modal(
    title,
    (art ? duck(art, 120) : "") + hint(body) + submit(action),
    async () => {
      await fn();
      close();
    },
  );
const nav = [
  ["home", "题库", "library-big"],
  ["train", "刷题", "book-open"],
  ["discover", "发现", "compass"],
  ["review", "错题", "book-marked"],
  ["me", "我的", "user-round"],
];
let page = "home",
  user = localStorage.getItem("account") || "",
  profile = {},
  state,
  banks = [],
  trash = [],
  history = [],
  status = "",
  onlineReady = false;
let group = "wrong",
  catalog = null,
  archives = false,
  search = "",
  current = "",
  lastRun,
  reviewAt = 0;
const get = (id) => banks.find((b) => b.id === id);
const active = () => banks.filter((b) => !b.archive);
const pending = () =>
  state.local.filter((x) => state.sync.includes(x.bank)).length;
function rebuild() {
  ({ banks, history, trash } = materialize([...state.past, ...state.local]));
}
let writing = Promise.resolve();
function save(edit) {
  const who = user;
  const task = writing.then(async () => {
    if (who !== user || who !== (localStorage.getItem("account") || ""))
      throw Error("当前账号已变化，请刷新");
    const next = { ...state };
    edit(next);
    await persist(who, next, state.rev);
    state = next;
    rebuild();
    if (user && pending() && !syncing) later();
  });
  writing = task.catch(() => {});
  return task;
}
async function append(events, run = undefined) {
  await save((s) => {
    s.local = s.local.concat(events);
    if (run !== undefined) s.run = run;
  });
}
function go(next) {
  close();
  page = next;
  search = "";
  archives = false;
  clearTimeout(catalogTimer);
  catalog = null;
  render();
  scroller.scrollTop = 0;
  if (page === "discover") listCatalog();
}
function header() {
  document.body.dataset.page = page;
  const bar = $("nav");
  if (!bar.childElementCount) {
    bar.innerHTML =
      '<span class="tab-link-highlight" aria-hidden="true"></span>' +
      nav.map(([a, t, n]) => btn(a, t, "", n)).join("");
    const handle = bar.firstElementChild;
    bar.onpointerdown = () =>
      handle.classList.add("tab-link-highlight-pressed");
    bar.onpointerup =
      bar.onpointercancel =
      bar.onpointerleave =
        () => handle.classList.remove("tab-link-highlight-pressed");
  }
  const tab = ["run", "result"].includes(page) ? "train" : page;
  bar.querySelectorAll("button").forEach((b, k) => {
    const selected = b.dataset.go === tab;
    b.classList.toggle("active", selected);
    if (selected) {
      b.setAttribute("aria-current", "page");
      bar.style.setProperty("--index", k);
    } else b.removeAttribute("aria-current");
  });
  $("#identity").innerHTML = user
    ? `<button type="button" class="ico avatar-top" data-go="me" aria-label="我的账号">${avatarMarkup()}</button>`
    : btn("login", "登录", "account", "user-round");
  paintAvatar($("#identity"), currentProfile().avatar);
}
function render() {
  header();
  main.innerHTML = { home, train, review, discover, me, run: practice, result }[
    page
  ]();
  const controls = $(".controls");
  controls.hidden = page !== "run";
  controls.innerHTML = controls.hidden ? "" : practiceControls(state.run);
  if (page === "run") restoreFill();
  if (page === "me") paintAvatar(main, currentProfile().avatar);
}
const progress = (percent) =>
  `<div class="track"><span style="width:${percent}%"></span></div>`;
function resumeCard() {
  const r = state.run;
  if (!r || !get(r.bank)) return "";
  const detail = [
    r.data.chapter,
    `${r.index + 1} / ${r.data.questions.length} 题`,
  ]
    .filter(Boolean)
    .join(" · ");
  return `<button class="resume sky" data-go="resume" aria-label="继续作答">
    <span class="resume-copy"><small>${r.exam ? "上次考到这里" : "上次练到这里"}</small>
    <strong>${e(r.data.course)}</strong><span>${e(detail)}</span>
    <span class="primary">${r.exam ? "继续考试" : "继续练习"} ${i("arrow-right", 18)}</span></span>
    ${duck("focus", 176)}</button>`;
}
const templateLink =
  '<a class="template" href="/template.xlsx" download="捞我-导入模板.xlsx">' +
  i("file-spreadsheet", 18) +
  "下载 Excel 模板</a>";
function welcome(title = "我的题库") {
  return (
    heading(title) +
    `<section class="welcome">
    ${duck("empty", 198)}
    <h2>题库还空着呢</h2>
    <div class="welcome-actions">${btn("pick", "导入题库", "primary", "plus")}${btn("code", "输入题库码", "soft", "layout-grid")}</div>
    ${templateLink}
  </section>`
  );
}
function progressRing(done, total) {
  if (!done || !total) return "";
  const pct = (100 * done) / total;
  const label =
    pct < 1 ? "<1%" : pct > 99 && done < total ? ">99%" : Math.round(pct) + "%";
  return `<span class="ring" title="已练 ${done} / ${total} 题" style="--pct:${pct}%">${e(label)}</span>`;
}
function bankCard(b) {
  const st = stats(b);
  return `<article class="bank"><button data-go="${b.archive ? "archive" : "choose"}" data-id="${b.id}">
     <span class="book-icon">${i("book-text", 22)}</span>
     <span class="bank-title"><strong>${e(b.chapter || b.course)}</strong>
     <small>${st.done ? "已练 " + st.done + " / " : ""}${st.total} 题</small></span>
     ${progressRing(st.done, st.total)}
     ${b.archive ? "取消归档" : i("chevron-right", 18)}</button>
     ${ico("menu", "ellipsis", "管理题库", b.id)}</article>`;
}
function orderOf(b) {
  const name = b.chapter || "";
  if (/^(导论|序言|绪论|前言)/.test(name)) return 0;
  const n = name.match(
    /^第?([一二三四五六七八九十零〇百\d]+)(?:[章节单讲篇]|$)/,
  )?.[1];
  if (!n) return Infinity;
  if (/^\d+$/.test(n)) return Number(n);
  let value = 0,
    digit = 0;
  for (const ch of n) {
    if (ch === "十" || ch === "百") {
      value += (digit || 1) * (ch === "十" ? 10 : 100);
      digit = 0;
    } else digit = Math.max(0, "零一二三四五六七八九".indexOf(ch));
  }
  return value + digit;
}
function courseList(list, term = "") {
  const courses = new Map();
  for (const b of list) {
    if (
      ![b.course, b.chapter, ...b.tags].join(" ").toLowerCase().includes(term)
    )
      continue;
    if (!courses.has(b.course)) courses.set(b.course, []);
    courses.get(b.course).push(b);
  }
  if (!courses.size)
    return term
      ? empty("没有匹配的题库", "search", btn("clearFilter", "清除搜索"))
      : empty("暂无题库");
  return [...courses]
    .map(([title, items], k) => {
      const counts = items.map(stats);
      const done = counts.reduce((a, x) => a + x.done, 0);
      const total = counts.reduce((a, x) => a + x.total, 0);
      return `<details class="course c${k % 4}" ${term || courses.size === 1 ? "open" : ""}>
      <summary>
        <span class="book">${i(["wave", "book-open", "layout-grid", "book-marked"][k % 4], 24)}</span>
        <span class="bank-title"><strong>${e(title)}</strong>
        <small>${items.length} 个章节 · ${total} 题</small></span>
        ${progressRing(done, total)}
        ${i("chevron-right", 19)}
      </summary>
      <div><div class="course-actions">
        ${btn("manageCourse", "管理课程", "", "pencil", items[0].id)}
        ${archives ? "" : btn("shareCourse", "分享整门课", "", "share-2", items[0].id)}
      </div>${items
        .sort((a, b) => orderOf(a) - orderOf(b))
        .map(bankCard)
        .join("")}</div>
    </details>`;
    })
    .join("");
}
function collection(list) {
  return `<div class="collection"><div class="row"><h2>${page === "train" ? "按章节练习" : archives ? "归档课程" : "我的课程"}</h2>
     ${page === "home" && !archives ? btn("code", "输入题库码", "text") : ""}</div>
     <div class="search">${i("search", 18)}<input id="filter" type="search" placeholder="搜索课程、章节或标签" aria-label="搜索题库"></div>
     </div><div id="cards">${courseList(list)}</div>`;
}
function home() {
  if (!banks.length && !state.run) return welcome();
  const list = banks.filter((b) => !!b.archive === archives);
  return (
    heading(
      archives ? "已归档" : "我的题库",
      `<div class="actions">${archives ? btn("archives", "返回", "soft", "chevron-left") : ico("more", "ellipsis", "题库操作") + btn("pick", "导入", state.run ? "soft accent" : "primary", "plus")}</div>`,
    ) +
    (archives ? "" : resumeCard()) +
    collection(list)
  );
}
function more() {
  modal(
    "题库操作",
    btn("code", "输入题库码", "line", "layout-grid") +
      btn("courses", "分享课程", "line", "share-2") +
      (user ? btn("mine", "我的分享", "line", "book-open") : "") +
      btn("archives", "已归档", "line", "folder-archive") +
      templateLink,
  );
}
function choices(name, label, items, selected) {
  return `<fieldset><legend>${label}</legend><div class="choices ${name}">
  ${items.map(([value, text]) => `<label><input type="radio" name="${name}" value="${value}" ${selected === value ? "checked" : ""}><span>${text}</span></label>`).join("")}
  </div></fieldset>`;
}
function choose(b, mode = "顺序", exam = false) {
  if (!b) return toast("请先选择题库");
  current = b.id;
  const modes = ["顺序", "随机", "未做", "错题", "收藏"];
  modal(
    "练习设置",
    `<h3>${e(b.course)}</h3>${hint([b.chapter, b.questions.length + " 题"].filter(Boolean).join(" · "))}
 ${choices(
   "mode",
   "练习范围",
   modes.map((m) => [m, m]),
   mode,
 )}
 ${choices(
   "method",
   "答题方式",
   [
     ["instant", "即时反馈"],
     ["submit", "手动提交"],
     ["exam", "模拟考试"],
   ],
   exam ? "exam" : "instant",
 )}
  ${field("题量上限", "limit", b.questions.length, 'type="number" min="1" max="' + b.questions.length + '" required')}
 ${state.run ? '<label class="inline"><input type="checkbox" required>替换未完成的练习（已提交的记录保留）</label>' : ""}${submit("开始作答")}`,
    (d) => start(b, d),
  );
}
async function start(
  b,
  { mode = "顺序", method = "instant", limit = 5000 } = {},
) {
  let questions = b.questions.filter((q) => {
    const p = b.progress[q.id] || {};
    if (method === "exam" && q.type === "self") return false;
    return mode === "未做"
      ? !p.tries
      : mode === "错题"
        ? p.wrong && !p.master
        : mode === "收藏"
          ? p.star
          : true;
  });
  if (mode === "随机")
    for (let n = questions.length - 1; n > 0; n--) {
      let j = Math.floor(Math.random() * (n + 1));
      [questions[n], questions[j]] = [questions[j], questions[n]];
    }
  questions = questions.slice(0, +limit);
  if (!questions.length) throw Error("此范围暂无可练习题目，自评题不计入考试");
  const r = {
    bank: b.id,
    data: { ...content(b), questions },
    index: 0,
    picks: questions.map(() => []),
    sent: questions.map(() => false),
    mode,
    method,
    exam: method === "exam",
    start: Date.now(),
  };
  await append([], r);
  go("run");
}
function train() {
  if (!active().length && !state.run && !history.length) return welcome("刷题");
  return (
    heading("刷题", btn("exams", "考试记录", "soft accent", "history")) +
    resumeCard() +
    `<div class="tools">${btn("train", "模拟考试", "soft examlink", "timer")}${btn("review", "错题重练", "soft", "rotate-ccw")}</div>` +
    (active().length
      ? collection(active())
      : btn("pick", "导入题库", "primary", "plus"))
  );
}
function review() {
  const list = banks
    .map((b) => ({
      ...b,
      questions: b.questions.filter((q) => {
        let p = b.progress[q.id];
        return group === "star"
          ? p?.star
          : group === "master"
            ? p?.master
            : p?.wrong && !p.master;
      }),
    }))
    .filter((b) => b.questions.length);
  return (
    heading("错题本") +
    segmented(
      [
        ["wrong", "错题", "group"],
        ["star", "收藏", "group"],
        ["master", "已掌握", "group"],
      ],
      group,
    ) +
    (list
      .map(
        (b) =>
          `<section class="card"><div class="row"><h3>${e(b.course + " " + b.chapter)} · ${b.questions.length} 题</h3>${group === "master" ? "" : btn("retry", "重练", "soft", "rotate-ccw", b.id)}</div>${b.questions.map((q) => `<div class="line"><p>${e(q.stem)}</p>${btn(group === "star" ? "unstar" : "master", group === "star" ? "取消收藏" : group === "master" ? "撤销" : "已掌握", "text", "", b.id + ":" + q.id)}</div>`).join("")}</section>`,
      )
      .join("") ||
      empty(
        "暂时没有" +
          { star: "收藏题", wrong: "错题", master: "已掌握的题目" }[group],
        "empty",
        btn("train", "去刷题", "primary"),
      ))
  );
}
function explain(q, pick) {
  const good = correct(q, pick),
    self = q.type === "self";
  const format = (a) =>
    a.map((x) => (q.type === "judge" ? q.options[x] : x)).join("、") ||
    "未作答";
  return `<div role="status" class="feedback ${self ? "" : good ? "good" : "bad"}">${good ? "" : duck("review", 64)}<b>${i(good || self ? "circle-check" : "circle-alert", 19)}${self ? "请对照参考答案自评" : good ? "回答正确" : "回答错误"}</b><p>你的答案　${e(format(pick))}</p><p>参考答案　${e(format(q.answer))}</p>${q.analysis ? "<hr>解析　" + e(q.analysis) : ""}</div>`;
}
function practice() {
  const r = state.run,
    n = r.index,
    q = r.data.questions[n],
    sent = !r.exam && r.sent[n],
    pick = r.picks[n],
    len = r.data.questions.length;
  let star = get(r.bank)?.progress[q.id]?.star;
  return `<div class="reader"><div class="row reader-top">${ico("home", "chevron-left", "暂存退出")}<b>${r.exam ? "模拟考试" : e(r.mode) + "练习"}</b>${btn("picker", n + 1 + " / " + len, "soft", "layout-grid")}</div>${progress((100 * (n + 1)) / len)}
 <section class="card question"><div class="row"><small class="tag">${types[q.type]}题</small>${btn("star", star ? "已收藏" : "收藏", star ? "gold" : "text", "star")}</div>
 <h2>${e(q.stem.replace(/^【(?:单选|多选|判断)题】/, ""))}</h2>
 ${
   ["self", "fill"].includes(q.type)
     ? q.answer
         .map(
           (_, j) =>
             `<input class="fill" data-n="${j}" value="${e(pick[j])}" maxlength="4000" placeholder="请填写${q.answer.length === 1 ? "答案" : "第 " + (j + 1) + " 空"}" ${sent ? "disabled" : ""}>`,
         )
         .join("")
     : Object.entries(q.options)
         .map(
           ([k, t]) =>
             `<button class="option ${pick.includes(k) ? "picked" : ""} ${sent && q.answer.includes(k) ? "right" : ""}" data-go="opt" aria-pressed="${pick.includes(k)}" data-id="${k}" ${sent ? "disabled" : ""}><b>${k}</b><span>${e(t)}</span>${sent ? (q.answer.includes(k) ? i("check") : pick.includes(k) ? i("x") : "") : pick.includes(k) ? i("check") : ""}</button>`,
         )
         .join("")
 }
 </section>${sent ? explain(q, pick) : r.exam ? `<p class="exam-note">${i("timer")}交卷后统一评分</p>` : ""}
 </div>`;
}
function practiceControls(r) {
  const n = r.index,
    sent = !r.exam && r.sent[n],
    len = r.data.questions.length;
  return `${n ? btn("prev", "上一题", "soft", "chevron-left") : btn("picker", "答题卡", "soft", "layout-grid")}${!sent && !r.exam ? btn("submit", "提交答案", "primary") : n + 1 === len ? btn("finish", r.exam ? "交卷" : "完成练习", "primary") : btn("next", "下一题", "primary", "chevron-right")}`;
}
let draft;
function restoreFill() {
  draft = structuredClone(state.run);
}
async function record(action, value) {
  const r = structuredClone(draft),
    n = r.index,
    q = r.data.questions[n],
    p = r.picks[n];
  let events = [];
  if (action === "opt" && !r.sent[n]) {
    r.picks[n] =
      q.type === "multiple"
        ? p.includes(value)
          ? p.filter((x) => x !== value)
          : [...p, value].sort()
        : [value];
    if (q.type !== "multiple" && !r.exam && r.method === "instant")
      action = "submit";
  }
  if (action === "submit" && !r.exam && !r.sent[n]) {
    if (
      !r.picks[n].length ||
      (q.type === "fill" && q.answer.some((_, j) => !r.picks[n][j]?.trim()))
    )
      throw Error("请完成本题");
    r.sent[n] = true;
    if (q.type !== "self")
      events.push(
        change("answer", r.bank, { qid: q.id, value: correct(q, r.picks[n]) }),
      );
  }
  if (action === "star")
    events.push(
      change("star", r.bank, {
        qid: q.id,
        value: !get(r.bank)?.progress[q.id]?.star,
      }),
    );
  if (action === "jump") r.index = +value;
  if (action === "next") r.index++;
  if (action === "prev") r.index--;
  if (action === "finish") {
    const missing = r.picks.filter((_, j) => !answered(r, j)).length;
    return ask(
      r.exam ? "交卷确认" : "结束练习",
      missing
        ? `还有 ${missing} 题未完成。` +
            (r.exam ? "未作答将计为错误。" : "将保留已提交的答题记录。")
        : "已完成全部题目。",
      r.exam ? "确认交卷" : "查看结果",
      async () => {
        if (r.exam) {
          events = r.data.questions.map((q, j) =>
            change("answer", r.bank, {
              qid: q.id,
              value: correct(q, r.picks[j]),
            }),
          );
          events.push(change("exam", r.bank, { data: r.data, picks: r.picks }));
        }
        await append(events, null);
        lastRun = r;
        reviewAt = 0;
        page = "result";
        render();
        scroller.scrollTop = 0;
      },
      missing ? "search" : "",
    );
  }
  await append(events, r);
  close();
  render();
  if (n !== r.index) scroller.scrollTop = 0;
}
function answered(r, j) {
  return r.exam ? r.picks[j].some((x) => x.trim()) : r.sent[j];
}
function picker() {
  const r = state.run;
  modal(
    "答题卡",
    `<div class="row picker-summary"><h3>作答进度</h3><span>已答 ${r.picks.filter((_, j) => answered(r, j)).length} / ${r.picks.length} 题</span></div>
    <div class="picker">${r.data.questions
      .map(
        (_, j) =>
          `<button type="button" data-go="jump" data-id="${j}" class="${answered(r, j) ? "answered" : ""}" ${r.index === j ? 'aria-current="step"' : ""} aria-label="第 ${j + 1} 题，${answered(r, j) ? "已答" : "未答"}">${j + 1}</button>`,
      )
      .join("")}</div>` +
      (r.exam ? btn("finish", "提前交卷", "primary full") : ""),
  );
}
function score(r) {
  const auto = r.data.questions.filter(
    (q, j) => q.type !== "self" && (r.exam || r.sent[j]),
  ).length;
  const right = r.data.questions.filter(
    (q, j) => (r.exam || r.sent[j]) && correct(q, r.picks[j]),
  ).length;
  return [right, auto, auto ? Math.round((100 * right) / auto) : 0];
}
function result() {
  const r = lastRun,
    [right, total, pct] = score(r),
    q = r.data.questions[reviewAt];
  const missing = r.picks.filter((_, j) => !answered(r, j)).length;
  const art =
    total && pct >= 60 && missing * 4 < r.picks.length ? "finish" : "review";
  const context = [r.data.course, r.data.chapter].filter(Boolean).join(" · ");
  return `<div class="reader">${heading(r.exam ? "考试结果" : "练习结果", btn("home", "返回题库", "text"))}
  <section class="card score">${duck(art, 156)}<h2>${r.exam ? "已交卷" : missing ? "练习已结束" : "这组刷完啦！"}</h2>
  ${hint(context)}<strong>${total ? pct + "%" : "—"}</strong>
  ${hint("答对 " + right + " / " + total + " 道计分题" + (missing ? " · " + missing + " 题未" + (r.exam ? "作答" : "提交") : ""))}${progress(pct)}</section>
 <div class="row">${ico("backq", "chevron-left", "上一题")}<b>回顾第 ${reviewAt + 1} / ${r.data.questions.length} 题</b>${ico("forthq", "chevron-right", "下一题")}</div><section class="card"><h3>${e(q.stem)}</h3>${Object.entries(
   q.options,
 )
   .map(([k, v]) => `<p>${k}. ${e(v)}</p>`)
   .join(
     "",
   )}${!r.exam && !r.sent[reviewAt] ? hint("本题未提交") : explain(q, r.picks[reviewAt])}</section></div>`;
}
const tags = (s) =>
  s
    .split(/[,，、]/)
    .map((t) => t.trim())
    .filter(Boolean);
const metadata = (b, pre = "") =>
  field("课程", pre + "course", b.course, 'required maxlength="120"') +
  field("章节", pre + "chapter", b.chapter, 'maxlength="120"') +
  field("标签", pre + "tags", b.tags.join("，"), 'placeholder="用逗号分隔"');
const meta = (d, pre = "") => ({
  course: d[pre + "course"].trim(),
  chapter: d[pre + "chapter"].trim(),
  tags: tags(d[pre + "tags"]),
});
async function preview(file) {
  const groups = await readFile(file, banks);
  if (!groups.length) throw Error("没有工作表或题库");
  const count = (what) =>
    groups.flatMap((g) => g.rows).filter((r) => r[what]).length;
  const valid = count("q"),
    duplicates = count("duplicate"),
    invalid = count("error");
  const summary = [
    `识别 ${valid} 题`,
    invalid ? `异常 ${invalid} 行` : "",
    duplicates ? `重复 ${duplicates} 题` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const preserve = groups[0].legacy && !banks.length;
  modal(
    "导入预览",
    `<div class="preview-scroll"><div class="import-summary">${i("file-text", 24)}<div><strong>${e(file.name)}</strong>${hint(summary)}</div></div>` +
      (!user ? hint("访客题库仅保存在本机") : "") +
      (duplicates
        ? `<label class="inline"><input type="checkbox" name="dup" ${preserve ? "checked" : ""}>保留重复题</label>`
        : "") +
      (user
        ? '<label class="inline"><input type="checkbox" name="upload" checked>云备份到当前账号</label>'
        : "") +
      (groups.length > 1
        ? '<label class="inline"><input type="checkbox" id="select-all" checked>全选</label>'
        : "") +
      groups
        .map((g, k) => {
          const qs = g.rows.filter((r) => r.q);
          if (!qs.length && !g.rows.some((r) => r.error)) return "";
          return `<section class="sheet">
      <label class="inline"><input type="checkbox" data-group name="g${k}" ${qs.length ? "checked" : "disabled"}>${e(g.title)}<span>${qs.length} 题</span></label>
      ${g.rows
        .filter((r) => r.error)
        .map(
          (r) =>
            `<p class="warn">第 ${r.line} 行 · ${e(r.error)} · ${e(r.cells[0])}</p>`,
        )
        .join("")}
      ${
        qs.length
          ? `<details ${groups.length === 1 ? "open" : ""}><summary>设置</summary>
      ${metadata({ ...g, chapter: g.chapter || (!g.legacy && groups.length > 1 ? g.title : "") }, k)}
      <details data-preview="${k}"><summary>查看题目</summary></details></details>`
          : ""
      }</section>`;
        })
        .join("") +
      "</div>" +
      (valid
        ? '<div class="confirm">' + submit("确认导入") + "</div>"
        : hint("没有可导入的题目")),
    async (d) => {
      const seen = new Set(banks.flatMap((b) => b.questions.map(key)));
      const changes = [];
      let total = 0;
      for (const [k, g] of groups.entries()) {
        if (!d["g" + k]) continue;
        let questions = [];
        for (let { q } of g.rows) {
          if (!q || (!d.dup && seen.has(key(q)))) continue;
          seen.add(key(q));
          questions.push(q);
        }
        if (!questions.length) continue;
        total += questions.length;
        changes.push(revision({ ...meta(d, k), questions }));
      }
      if (!changes.length) throw Error("未选中有效新题，可勾选保留重复题");
      await save((s) => {
        s.local = s.local.concat(changes);
        if (user && d.upload)
          s.sync = s.sync.concat(changes.map((x) => x.bank));
      });
      go("home");
      toast(`已导入 ${changes.length} 份题库，共 ${total} 题`);
    },
  );
  for (const detail of dlg.querySelectorAll("[data-preview]")) {
    detail.ontoggle = () => {
      if (!detail.open || detail.childElementCount > 1) return;
      detail.insertAdjacentHTML(
        "beforeend",
        groups[+detail.dataset.preview].rows
          .filter((r) => r.q)
          .map(
            ({ q, duplicate }, j) =>
              `<p>${j + 1}. ${e(q.stem)} · ${types[q.type]} ${e(q.answer.join("、"))}${duplicate ? " · 重复" : ""}</p>`,
          )
          .join(""),
      );
    };
  }
  const all = dlg.querySelector("#select-all");
  const checks = [...dlg.querySelectorAll("[data-group]:not(:disabled)")];
  bindSelection(all, checks);
}
function bindSelection(all, checks) {
  if (all) {
    all.onchange = () => {
      for (const box of checks) box.checked = all.checked;
    };
    for (const box of checks)
      box.onchange = () => {
        all.checked = checks.every((el) => el.checked);
        all.indeterminate = !all.checked && checks.some((el) => el.checked);
      };
  }
}
function menu(b) {
  current = b.id;
  modal(
    b.course,
    hint(b.chapter + " · " + b.questions.length + " 题") +
      `<div class="menu">${[
        ["edit", "编辑章节", "pencil"],
        ["moveChapter", "移动章节", "folder"],
        ["questions", "查看与修改题目", "book-text"],
        ["share", "分享本章", "share-2"],
        ...(b.source ? [["updateBank", "检查共享更新", "download"]] : []),
        [
          "enable",
          state.sync.includes(b.id) ? "立即同步" : "开启云同步",
          "cloud-check",
        ],
        ["archive", b.archive ? "取消归档" : "归档", "folder-archive"],
        ["remove", "删除题库", "trash-2"],
      ]
        .map(([a, t, n]) => btn(a, t, "line", n, b.id))
        .join("")}</div>`,
  );
}
// Save all chapters in one local transaction. Never use the filtered DOM as membership.
const membersOf = (course) => banks.filter((b) => b.course === course);
async function saveDetails(parts, changes, whole = false) {
  const course = changes.course ?? parts[0].course;
  await save((s) => {
    if (
      parts.some((b) => get(b.id)?.head !== b.head) ||
      (whole && membersOf(parts[0].course).length !== parts.length)
    )
      throw Error("课程已变化，请重新打开");
    s.local = s.local.concat(
      parts.map((b) => revision({ ...content(b), ...changes }, b)),
    );
    if (s.run && parts.some((b) => b.id === s.run.bank))
      s.run = { ...s.run, data: { ...s.run.data, ...changes } };
  });
  close();
  render();
  const target = [...document.querySelectorAll(".course")].find(
    (el) => el.querySelector("summary strong").textContent === course,
  );
  if (target) {
    target.open = true;
    target.querySelector("summary").scrollIntoView({ block: "nearest" });
  }
}
function removeBanks(b, whole) {
  const parts = whole ? membersOf(b.course) : [b];
  const ids = new Set(parts.map((x) => x.id));
  const name = whole ? b.course : b.chapter || b.course;
  ask(
    whole ? "删除整门课程" : "删除题库",
    `《${name}》共 ${courseDetails(parts)}${parts.some((x) => x.archive) ? "，含归档章节" : ""}。${ids.has(state.run?.bank) ? "未完成的作答将结束。" : ""}可在「我的 → 回收站」恢复。已发布的分享不受影响。`,
    "确认删除",
    async () => {
      await save((s) => {
        if (
          parts.some((x) => get(x.id)?.head !== x.head) ||
          (whole && membersOf(b.course).length !== parts.length)
        )
          throw Error("课程已变化，请重新打开");
        s.local = s.local.concat(
          parts.map((x) => change("trash", x.id, { value: true })),
        );
        if (ids.has(s.run?.bank)) s.run = null;
      });
      go("home");
      toast("已移入回收站");
    },
  );
}
function recycle() {
  const groups = groupCourses(trash);
  modal(
    "回收站",
    groups
      .map(
        ([name, parts], k) =>
          `<label class="inline"><input type="checkbox" name="group" value="${k}">${e(name)}（${parts.length} 章）</label>`,
      )
      .join("") + submit("恢复所选课程"),
    async (_, form) => {
      const parts = new FormData(form)
        .getAll("group")
        .flatMap((k) => groups[k][1]);
      if (!parts.length) throw Error("请选择课程");
      await append(parts.map((x) => change("trash", x.id, { value: false })));
      go("home");
      toast("已恢复，原归档章节仍在归档中");
    },
  );
}
function manageCourse(b) {
  const parts = membersOf(b.course);
  const archived = parts.filter((x) => x.archive).length;
  modal(
    "管理课程",
    hint(courseDetails(parts) + (archived ? ` · 含 ${archived} 章归档` : "")) +
      field("课程名称", "course", b.course, 'required maxlength="120"') +
      submit("保存名称") +
      btn("deleteCourse", "删除整门课程", "text full warn", "trash-2", b.id) +
      (parts.length < banks.length
        ? btn("mergeCourse", "合并到其他课程", "text full", "folder", b.id)
        : ""),
    ({ course }) => renameCourse(parts, course.trim()),
  );
}
function renameCourse(parts, course) {
  if (!course) throw Error("请输入课程名称");
  if (course === parts[0].course) return close();
  const target = membersOf(course);
  const apply = () => saveDetails(parts, { course }, true);
  if (!target.length) return apply();
  modal(
    "合并课程",
    courseSummary([...parts, ...target]) +
      hint(
        `合并后保留《${course}》和全部 ${parts.length + target.length} 章，同名章节各自保留。`,
      ) +
      submit("确认合并"),
    apply,
  );
}
function moveToCourse(b, whole) {
  const parts = whole ? membersOf(b.course) : [b];
  const destinations = groupCourses(banks).filter(
    ([name]) => name !== b.course,
  );
  modal(
    whole ? "合并课程" : "移动章节",
    (whole ? courseSummary(parts) : hint(b.chapter || b.course)) +
      '<label>目标课程<select name="target" required>' +
      destinations
        .map(
          ([name, list], k) =>
            `<option value="${k}">${e(name)}（${list.length} 章）</option>`,
        )
        .join("") +
      (whole ? "" : '<option value="new">新建课程</option>') +
      "</select></label>" +
      (whole
        ? ""
        : field("新课程名称", "course", "", 'maxlength="120" required')) +
      submit(whole ? "下一步" : "确认移动"),
    (d) => {
      const course =
        d.target === "new" ? d.course.trim() : destinations[+d.target][0];
      if (whole) return renameCourse(parts, course);
      if (!course) throw Error("请输入课程名称");
      if (d.target === "new" && membersOf(course).length)
        throw Error("课程已存在，请直接选择");
      return saveDetails(parts, { course });
    },
  );
  if (!whole) {
    const { target, course } = dlg.querySelector("form").elements;
    target.onchange = () => {
      course.parentElement.hidden = course.disabled = target.value !== "new";
    };
    target.onchange();
  }
}
function edit(b) {
  modal(
    "编辑章节",
    field("章节名称", "chapter", b.chapter, 'maxlength="120"') +
      field("标签", "tags", b.tags.join("，"), 'placeholder="用逗号分隔"') +
      submit("保存修改"),
    (d) => saveDetails([b], { chapter: d.chapter.trim(), tags: tags(d.tags) }),
  );
}
function questions(b) {
  modal(
    "题目管理",
    btn("newq", "添加题目", "soft", "plus") +
      b.questions
        .map((q, k) =>
          btn("editq", k + 1 + ". " + q.stem, "line", "pen-line", k),
        )
        .join(""),
  );
}
function editq(b, j) {
  const q = b.questions[j];
  modal(
    q ? "修改题目" : "添加题目",
    field("题干", "stem", q?.stem, 'required maxlength="8000"') +
      field(
        "答案",
        "answer",
        q?.type === "judge"
          ? q.options[q.answer[0]]
          : q?.answer.join(q.type === "fill" ? "|" : ""),
        "required",
      ) +
      hint(
        "选择题用字母，判断题用对或错，填空题用 ____ 标记，多个答案用 | 分隔。",
      ) +
      field("解析", "analysis", q?.analysis) +
      [...labels]
        .map((k) =>
          field("选项 " + k, k, q?.type === "judge" ? "" : q?.options[k]),
        )
        .join("") +
      submit("保存题目"),
    async (d) => {
      const out = parseRow([
        d.stem,
        d.answer,
        d.analysis,
        ...[...labels].map((k) => d[k]),
      ]);
      if (!out.q) throw Error(out.error || "题目格式有误");
      const qs = b.questions.slice();
      if (q) qs[j] = { ...out.q, id: q.id };
      else qs.push(out.q);
      await append([revision({ ...b, questions: qs }, b)]);
      go("home");
    },
  );
}
function discover() {
  return (
    heading("发现", btn("code", "题库码", "soft accent", "layout-grid")) +
    `<div class="search">${i("search", 18)}<input type="search" id="catalog" aria-label="搜索公开课程" placeholder="搜索课程、章节或公开码" value="${e(search)}"></div>
 <h2>题库广场</h2><div id="shared" aria-live="polite">${catalogList()}</div>`
  );
}
function catalogList() {
  if (catalog === null) return empty("正在加载题库…", "hello");
  if (catalog === false)
    return empty(
      "暂时无法连接",
      "search",
      btn("home", "继续本机练习", "primary") +
        btn("discover", "重新连接", "text"),
    );
  if (!catalog.length)
    return search
      ? empty("没找到这门课", "search", btn("discover", "清除搜索", "primary"))
      : empty("暂无公开题库", "search", btn("code", "输入题库码", "primary"));
  return catalog
    .map(
      (x, j) =>
        `<div class="card shared-item c${j % 3}">
    <button data-go="fetch" data-id="${e(x.code)}">
    <span class="book">${i(["wave", "book-open", "layout-grid"][j % 3], 24)}</span>
    <span class="bank-title"><strong>${e(x.course)}</strong><small>${x.chapters} 章 · ${e(x.code)}</small><small class="byline"><span>${e(x.uploader)}</span>${e(x.date)}</small></span>
    ${x.mine && user ? "" : i("chevron-right", 18)}</button>
    ${x.mine && user ? btn("manageShare", "管理", "text", "", x.shareId) : ""}</div>`,
    )
    .join("");
}
let catalogTimer,
  catalogRequest = 0;
async function listCatalog() {
  const term = search,
    request = ++catalogRequest;
  const results = await call("share?search=" + encodeURIComponent(term)).catch(
    () => false,
  );
  if (request === catalogRequest && page === "discover" && term === search) {
    catalog = results;
    $("#shared").innerHTML = catalogList();
  }
}
const shareOrigin = ["localhost", "127.0.0.1", "[::1]"].includes(
  location.hostname,
)
  ? location.origin
  : "https://laowo.online";
const url = (code) => shareOrigin + "/#share=" + code;
function code() {
  modal(
    "输入题库码",
    duck("search", 116) +
      field(
        "题库码或分享链接",
        "code",
        "",
        'placeholder="6 位短码、12 位题库码或链接" required autocapitalize="characters"',
      ) +
      submit("预览题库"),
    (d) => download(d.code.trim().split("#share=").pop().toUpperCase()),
  );
}
function groupCourses(list) {
  const grouped = new Map();
  for (const b of list) {
    if (!grouped.has(b.course)) grouped.set(b.course, []);
    grouped.get(b.course).push(b);
  }
  return [...grouped];
}
const courseDetails = (list) =>
  `${list.length} 章 · ${list.reduce((n, b) => n + b.questions.length, 0)} 题`;
function courseSummary(list) {
  return groupCourses(list)
    .map(
      ([course, items]) =>
        `<div class="share-row"><strong>${e(course)}</strong><small>${courseDetails(items)}</small></div>`,
    )
    .join("");
}
async function download(code) {
  code = code.trim().toUpperCase();
  if (!/^(?:[A-Z0-9]{6}|[A-Z0-9]{12})$/.test(code))
    throw Error("请输入 6 位短码、12 位题库码或完整链接");
  if (!profile.csrf) await identify();
  const who = user;
  const result = await call("share", { op: "fetch", code });
  const original = await legacySource(banks, result.shareId);
  if (who !== user) return;
  const { changes, changedAnswers, updates, added, parts } = importPlan(
    banks,
    result,
    original,
  );
  const group = parts.length > 1;
  const title = group ? "题库预览" : parts[0].course;
  const label = updates
    ? "更新本机副本"
    : added
      ? "保存到本机"
      : "更新本机题库码";
  modal(
    title,
    (group ? courseSummary(parts) : duck("hello", 112)) +
      hint(
        [
          group
            ? courseDetails(parts)
            : [parts[0].chapter, parts[0].questions.length + " 题"]
                .filter(Boolean)
                .join(" · "),
          result.uploader,
          result.date,
        ].join(" · "),
      ) +
      (updates
        ? hint(
            `新增或更改答案 ${changedAnswers} 题。更新会覆盖本机题目编辑，当前考试保持原版本。`,
          )
        : !added
          ? hint("当前已是最新版本")
          : "") +
      (user && added
        ? '<label class="inline"><input name="upload" type="checkbox" checked>云备份到当前账号</label>'
        : "") +
      (changes.length ? submit(label) : btn("close", "知道了")),
    async (d) => {
      if (!changes.length || user !== who) return;
      if (changes.some((ev) => (get(ev.bank)?.head ?? null) !== ev.base))
        throw Error("本机题库已变化，请重新预览");
      await save((s) => {
        s.local = s.local.concat(changes);
        if (user && d.upload)
          s.sync = [
            ...new Set([
              ...s.sync,
              ...changes.filter((ev) => !ev.base).map((ev) => ev.bank),
            ]),
          ];
      });
      go("home");
      toast("已保存到本机");
    },
  );
}

const visibility = {
  code: "仅凭码",
  private: "私有",
  pending: "审核中",
  public: "已公开",
  rejected: "未通过",
};
let selectedShare;
function selectCourses() {
  if (!user) return auth();
  const groups = groupCourses(active());
  if (!groups.length) return toast("请先导入题库");
  modal(
    "分享课程",
    groups
      .map(
        ([course, items], index) =>
          `<label class="inline sheet"><input type="checkbox" name="course" value="${index}">${e(course)}<span>${courseDetails(items)}</span></label>`,
      )
      .join("") + submit("下一步"),
    (_, form) => {
      const parts = new FormData(form)
        .getAll("course")
        .flatMap((index) => groups[index][1]);
      if (!parts.length) throw Error("请选择要分享的课程");
      return share(parts);
    },
  );
}
async function myShares(id) {
  if (!user) return auth();
  const who = user;
  const items = await call("share", { op: "mine", user });
  if (who !== user) return;
  if (id) {
    const item = items.find((x) => x.shareId === id);
    if (!item) throw Error("分享已失效");
    return manageShare(item);
  }
  modal(
    "我的分享",
    (items.length
      ? items
          .map(
            (item) =>
              `<button type="button" class="line" data-go="manageShare" data-id="${e(item.shareId)}">
      <span class="bank-title"><strong>${e(item.course)}</strong><small>${item.chapters} 章 · ${e(item.date)} · ${visibility[item.status]}</small></span>${i("chevron-right", 18)}</button>`,
          )
          .join("")
      : hint("暂无分享")) + btn("courses", "分享课程", "primary full", "plus"),
  );
}
async function share(parts) {
  if (!user) return auth();
  const who = user;
  const list = await call("share", { op: "mine", user });
  if (user !== who) return;
  const ids = new Set(parts.map((b) => b.id));
  const item = list.find(
    (x) =>
      x.members.length === ids.size && x.members.every((id) => ids.has(id)),
  );
  if (item) return manageShare(item);
  modal(
    "分享题库",
    courseSummary(parts) +
      (parts.length === 1 ? hint(parts[0].chapter) : "") +
      hint("仅凭码访问，不含个人进度。请确认有权分享。") +
      submit("生成题库码"),
    () => publishParts(parts),
  );
}
function shareRef(item) {
  return (
    item && {
      shareId: item.shareId,
      version: item.version,
      updated: item.updated,
    }
  );
}
async function publishParts(parts, item) {
  const who = user;
  if (parts.some((b) => !b || get(b.id)?.head !== b.head))
    throw Error("题库已变化，请重新打开");
  const body = {
    op: "publish",
    user,
    ...shareRef(item),
    banks: parts.map((b) => ({ bank: b.id, data: content(b) })),
  };
  if (new Blob([JSON.stringify(body)]).size > 5000000)
    throw Error("分享内容过大，请分开分享");
  const result = await call("share", body);
  if (who === user) {
    manageShare(result);
    if (page === "discover") listCatalog();
  }
}
function manageShare(item) {
  selectedShare = item;
  const parts = item.members.map(get);
  const complete = parts.every(Boolean);
  const code = item.shortCode || item.code;
  const status = item.status;
  const canApply =
    status === "code" || (status === "rejected" && profile.publish);
  const heading = item.course;
  modal(
    "分享题库",
    `<div class="share-row"><strong>${e(heading)}</strong><small>${item.chapters} 章 · ${visibility[status]}<br>${e(item.date)}</small></div>` +
      (code
        ? `<div class="share-code"><div><small>${item.shortCode ? "公开短码" : "访问码"}</small><b>${e(code)}</b></div>${ico("copyCode", "copy", "复制题库码")}</div>
      <input aria-label="分享链接" name="url" value="${e(url(code))}" readonly>
      <div class="share-actions">${btn("copy", "复制链接", "soft", "copy")}${btn("qr", "二维码", "soft", "layout-grid")}</div>`
        : "") +
      (canApply
        ? btn(
            "access",
            profile.publish ? "公开到题库广场" : "申请公开",
            "line",
            "compass",
            "public",
          )
        : "") +
      (status !== "code"
        ? btn(
            "access",
            status === "pending"
              ? "撤回申请"
              : status === "public"
                ? "改为仅凭码"
                : "开启凭码分享",
            "line",
            "share-2",
            "code",
          )
        : "") +
      (code
        ? btn("access", "设为私有", "line", "lock", "private") +
          btn("rotate", "更换题库码", "line", "refresh-cw")
        : "") +
      (complete
        ? submit("发布新版本")
        : hint("请在有完整原题库的设备发布新版")) +
      btn("revoke", "删除分享", "text full warn", "trash-2"),
    async () => {
      if (!complete) return;
      if (status === "public" && !profile.publish)
        return modal(
          "提交新版审核",
          hint("审核期间暂停广场展示和短码访问。原 12 位码可获取新版。") +
            submit("提交审核"),
          () => publishParts(parts, item),
        );
      return publishParts(parts, item);
    },
  );
}
function shareAction(op, mode) {
  const item = selectedShare;
  const action = mode || op;
  const text = {
    revoke: [
      "删除分享",
      `删除《${item.course}》（${item.chapters} 章）的分享？题库码和链接将失效。个人题库、练习记录和已保存的副本都会保留。`,
    ],
    rotate: [
      "更换题库码",
      "旧码、链接和二维码立即失效，已保存的副本仍可使用。",
    ],
    private: [
      "设为私有",
      "所有旧码立即失效。仅你能管理，已保存的副本仍可使用。",
    ],
    public: [
      profile.publish ? "公开到题库广场" : "申请公开",
      profile.publish
        ? "所有人都可以搜索和保存这份题库。"
        : "审核通过后，所有人都可以搜索和保存这份题库。",
    ],
    code: ["仅凭码分享", "停止广场展示和短码访问。"],
  }[action];
  async function apply() {
    const who = user;
    const updated = await call("share", { op, user, mode, ...shareRef(item) });
    if (user !== who) return;
    if (page === "discover") listCatalog();
    if (op === "revoke") {
      selectedShare = null;
      close();
      toast("已删除分享");
      return;
    }
    manageShare(updated);
  }
  if (mode === "code" && item.status !== "public") return apply();
  modal(
    text[0],
    hint(text[1]) + submit(op === "revoke" ? "确认删除" : "确认"),
    apply,
  );
}
async function showQr() {
  const item = selectedShare;
  const code = item.shortCode || item.code;
  const { default: qrcode } = await import("./qrcode.js");
  const qr = qrcode(0, "M");
  qr.addData(url(code));
  qr.make();
  modal(
    "分享二维码",
    `<div class="share-qr">${qr.createSvgTag({ scalable: true, title: "题库二维码" })}<h3>${e(code)}</h3></div>` +
      btn("backShare", "返回", "soft full"),
  );
}
const presets = ["hello", "focus", "finish", "search", "review", "empty"];
const defaultProfile = { nickname: "捞我同学", avatar: "hello" };
let cachedProfile = defaultProfile;
function currentProfile() {
  return user && profile.user === user && profile.nickname
    ? profile
    : cachedProfile;
}
function rememberProfile(result) {
  if (!result.user || result.user !== user) return;
  const { nickname, avatar } = result;
  cachedProfile = { nickname, avatar };
  try {
    localStorage.setItem(
      "laowoProfile",
      JSON.stringify({ user, nickname, avatar }),
    );
  } catch {}
}
function avatarMarkup(value = currentProfile().avatar) {
  return presets.includes(value)
    ? `<img src="/duck-${value}.webp" alt="" class="avatar">`
    : '<canvas width="128" height="128" class="avatar" aria-label="自定义头像"></canvas>';
}
function paintAvatar(parent, value) {
  const canvas = parent.querySelector("canvas.avatar");
  if (!canvas || typeof value !== "string" || value.length !== 87384) return;
  try {
    const rgba = Uint8ClampedArray.from(atob(value), (c) => c.charCodeAt(0));
    canvas.getContext("2d").putImageData(new ImageData(rgba, 128, 128), 0, 0);
  } catch {}
}
async function avatarPixels(file) {
  if (
    !file ||
    !/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) ||
    file.size > 15 * 1024 * 1024
  )
    throw Error("请选择 15 MB 以内的照片");
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw Error("无法读取照片，请换一张");
  const size = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    bitmap,
    (bitmap.width - size) / 2,
    (bitmap.height - size) / 2,
    size,
    size,
    0,
    0,
    128,
    128,
  );
  bitmap.close();
  const pixels = ctx.getImageData(0, 0, 128, 128).data;
  let raw = "";
  for (let i = 0; i < pixels.length; i += 4096)
    raw += String.fromCharCode(...pixels.subarray(i, i + 4096));
  return btoa(raw);
}
function editProfile() {
  if (!user || profile.user !== user) return auth();
  const who = user;
  let avatar = currentProfile().avatar;
  modal(
    "编辑资料",
    `<div class="avatar-editor">
 <div id="avatar-preview"></div>
 <label class="text">上传头像<input type="file" id="photo" accept="image/jpeg,image/png,image/webp,image/heic,image/heif"></label>
 <div class="avatars">${presets.map((name, index) => `<button type="button" data-avatar="${name}" aria-label="头像 ${index + 1}">${avatarMarkup(name)}</button>`).join("")}</div></div>` +
      field(
        "用户名",
        "nickname",
        currentProfile().nickname,
        'required maxlength="24" autocomplete="nickname"',
      ) +
      submit("保存"),
    async (d, form) => {
      if (who !== user || form.querySelector("#photo").disabled) return;
      const result = await call("auth", {
        op: "profile",
        user,
        nickname: d.nickname.trim(),
        avatar,
      });
      if (who !== user) return;
      profile = result;
      rememberProfile(result);
      close();
      render();
      toast("资料已保存");
    },
  );
  const preview = $("#avatar-preview");
  const choices = [...dlg.querySelectorAll("[data-avatar]")];
  function pick(value) {
    avatar = value;
    preview.innerHTML = avatarMarkup(value);
    paintAvatar(preview, value);
    for (const button of choices)
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.avatar === value),
      );
  }
  pick(avatar);
  for (const button of choices)
    button.onclick = () => pick(button.dataset.avatar);
  const photo = $("#photo"),
    saveButton = dlg.querySelector("[type=submit]");
  photo.onchange = async () => {
    if (!photo.files.length) return;
    photo.disabled = saveButton.disabled = true;
    choices.forEach((b) => (b.disabled = true));
    try {
      pick(await avatarPixels(photo.files[0]));
    } catch (ex) {
      error(ex);
    } finally {
      photo.value = "";
      photo.disabled = saveButton.disabled = false;
      choices.forEach((b) => (b.disabled = false));
    }
  };
}
function me() {
  const counts = banks.map(stats);
  const unprotected = banks.filter((b) => !state.sync.includes(b.id)).length;
  const cloudNotice =
    status.startsWith("同步失败") || status.startsWith("请重新")
      ? status
      : [
          pending() ? pending() + " 项待同步" : "",
          unprotected ? unprotected + " 章仅存本机" : "",
        ]
          .filter(Boolean)
          .join(" · ");
  const tiles = [
    [
      "累计作答",
      banks
        .flatMap((b) => Object.values(b.progress))
        .reduce((n, p) => n + (p.tries || 0), 0),
    ],
    ["待复习", counts.reduce((n, x) => n + x.wrong, 0)],
    ["收藏", counts.reduce((n, x) => n + x.star, 0)],
  ];
  return (
    heading("我的") +
    `<section class="card profile"><div class="row">${user ? `<button class="profile-edit" aria-label="编辑资料" data-go="editProfile">${avatarMarkup()}<strong>${e(currentProfile().nickname)}</strong>${i("pencil", 16)}</button>` : duck("hello", 68) + "<div><h2>本机访客</h2><small>记录保存在本机</small></div>"}${user ? btn("logout", "退出", "soft", "log-out") : btn("login", "登录 / 注册", "soft accent")}</div>
 ${user && cloudNotice ? hint(cloudNotice) : ""}
  <div class="stats">${tiles.map(([k, v]) => `<div><b>${v}</b><small>${k}</small></div>`).join("")}</div></section>
 <h2>学习与数据</h2><section class="card menu">${[
   ...(user
     ? [
         ["sync", "同步与本机题库", "refresh-cw"],
         ["mine", "我的分享", "share-2"],
         ["password", "修改密码", "shield-check"],
       ]
     : []),
   ["exams", "考试记录", "history"],
   ...(trash.length ? [["recycle", "回收站", "trash-2"]] : []),
   ...(!user ? [["restore", "恢复新版备份", "upload"]] : []),
   ["theme", "界面主题", "moon"],
   ["install", "添加到桌面", "smartphone"],
   ["version", "检查更新", "cloud-check"],
 ]
   .map(([a, t, n]) => btn(a, t, "line", n))
   .join(
     "",
   )}${profile.admin && profile.user === user ? '<a class="line" href="/admin/overview/">' + i("chart-no-axes-column") + "平台管理</a>" : ""}</section>`
  );
}
function auth(signup = false, password = false) {
  const label = password ? "修改密码" : signup ? "注册" : "登录";
  const name = $("dialog[open] input[name=name]")?.value || "";
  const passField = (title, key, current = false) =>
    `<div class="credential">${i("lock")}
    <input type="password" name="${key}" aria-label="${title}" placeholder="${title}${!current && key === "password" ? "（8 位起，不能纯数字）" : ""}" autocomplete="${current ? "current" : "new"}-password" maxlength="128" ${current ? "" : 'minlength="8"'} required>
    ${ico("reveal", "eye", "显示" + title, key)}</div>`;
  modal(
    label,
    (password
      ? passField("原密码", "old", true)
      : `<div class="sky greeting">${duck("hello", 154)}</div>
      <div class="sign-title"><strong>捞我</strong>${hint("期末有人捞，考试不用愁。")}</div>
      ${segmented(
        [
          ["login", "登录", "login", "切换到登录"],
          ["register", "注册", "register", "注册新账号"],
        ],
        signup ? "register" : "login",
      )}
      <div class="credential">${i("user-round")}<input name="name" aria-label="邮箱或手机号" placeholder="邮箱或中国大陆手机号" value="${e(name)}" autocomplete="username" inputmode="email" autocapitalize="none" spellcheck="false" maxlength="150" required></div>`) +
      passField(
        password ? "新密码" : "密码",
        "password",
        !signup && !password,
      ) +
      (signup || password ? passField("确认密码", "again") : "") +
      '<div id="sign-error" class="warn" role="alert"></div>' +
      (signup ? hint("请核对账号，暂不支持自助找回密码。") : "") +
      submit(signup ? "创建账号" : label) +
      (password ? "" : btn("close", "先用访客模式", "soft full")),
    async (d, form) => {
      const error = form.querySelector("#sign-error");
      error.textContent = "";
      if (!password) {
        d.name = accountName(d.name);
        if (!d.name) {
          error.textContent = "请输入有效的邮箱或中国大陆手机号";
          form.elements.name.focus();
          return;
        }
      }
      if ((signup || password) && d.password !== d.again) {
        error.textContent = "两次密码不一致";
        form.elements.again.focus();
        return;
      }
      delete d.again;
      const action = form.querySelector("[type=submit]");
      action.disabled = true;
      try {
        await sign(password ? "password" : signup ? "register" : "login", d);
      } catch (ex) {
        error.textContent =
          ex.message === "Failed to fetch" ? "网络不可用，请重试" : ex.message;
      } finally {
        action.disabled = false;
      }
    },
    password ? "" : "sign-sheet",
  );
}
async function sign(op, d = {}) {
  await identify();
  const result = await call("auth", { op, ...d });
  await writing;
  user = result.user;
  profile = result;
  cachedProfile = defaultProfile;
  localStorage.removeItem("laowoProfile");
  rememberProfile(result);
  localStorage.setItem("account", user);
  state = await read(user);
  status = "";
  current = "";
  lastRun = null;
  draft = null;
  rebuild();
  go("me");
  if (user) {
    await sync();
    if (op !== "password") await options(true);
    else toast("密码已修改");
  }
}
async function identify() {
  profile = await call("auth");
  rememberProfile(profile);
  if (user !== profile.user) status = "请重新登录以继续同步";
}
let syncing = false,
  laterTimer,
  retryDelay = 5000;
function later(delay = 1200) {
  if (!laterTimer) laterTimer = setTimeout(sync, delay);
}
async function sync() {
  clearTimeout(laterTimer);
  laterTimer = null;
  if (!user || syncing || !state) return;
  syncing = true;
  const who = user;
  try {
    if (!profile.csrf) await identify();
    if (who !== profile.user) throw Error("登录已失效，请重新登录");
    let more = true;
    while (more && user === who) {
      const cursor = state.cursor,
        events = batch(state.local, state.sync);
      const res = await call("sync", { user, cursor, events });
      if (user !== who) return;
      if (!events.length && !res.events.length && !res.more && !pending())
        break;
      if (events.length && !res.events.length) throw Error("云端未确认写入");
      const ids = new Set(res.events.map((ev) => ev.id));
      await save((s) => {
        if (cursor !== s.cursor) throw Error("同步游标变化，请重试");
        s.local = s.local.filter((ev) => !ids.has(ev.id));
        s.past = s.past.concat(res.events);
        s.cursor = res.cursor;
        s.sync = [...new Set([...s.sync, ...res.events.map((ev) => ev.bank)])];
      });
      more = res.more || pending() > 0;
    }
    if (user !== who) return;
    retryDelay = 5000;
    status = "上次同步成功 · " + time(Date.now());
  } catch (ex) {
    if (user !== who) return;
    if (navigator.onLine && !ex.message.includes("重新登录")) {
      later(retryDelay);
      retryDelay = Math.min(120000, retryDelay * 2);
    }
    status = "同步失败 · " + ex.message + "，本机记录已保留";
  } finally {
    syncing = false;
    if (user && (user !== who || (pending() && !status.startsWith("同步失败"))))
      later();
    if (
      user === who &&
      page !== "run" &&
      !dlg.open &&
      !document.querySelector("input:focus")
    ) {
      const expanded = Array.from(
        document.querySelectorAll(".course[open] summary strong"),
        (el) => el.textContent,
      );
      const filter = $("#filter")?.value;
      render();
      if (filter && $("#filter")) {
        $("#filter").value = filter;
        $("#filter").dispatchEvent(new Event("input", { bubbles: true }));
      }
      for (const el of document.querySelectorAll(".course")) {
        if (expanded.includes(el.querySelector("strong")?.textContent))
          el.open = true;
      }
    }
  }
}
async function options(auto = false) {
  const guest = await read(""),
    g = materialize(guest.local).banks.filter(
      (b) => !get(b.id) && !trash.some((x) => x.id === b.id),
    );
  const local = banks.filter((b) => !state.sync.includes(b.id));
  if (auto && !g.length && !local.length) return;
  const choices = (bs, title) =>
    bs.length
      ? `<h3>${title}</h3>` +
        bs
          .map(
            (b) =>
              `<label class="inline"><input type="checkbox" name="${b.id}">${e(b.course + " " + b.chapter)}</label>`,
          )
          .join("")
      : "";
  modal(
    "同步与本机题库",
    (status ? hint(status) : "") +
      (g.length + local.length > 1
        ? '<label class="inline"><input type="checkbox" id="sync-all">全选</label>'
        : "") +
      choices(g, "从访客复制并同步") +
      choices(local, "开启同步") +
      hint(
        "已开启 " +
          banks.filter((b) => state.sync.includes(b.id)).length +
          " 个 · " +
          pending() +
          " 项待同步",
      ) +
      submit("立即同步"),
    async (d) => {
      const ids = Object.keys(d);
      await save((s) => {
        s.local = s.local.concat(
          guest.local.filter((x) => ids.includes(x.bank) && !get(x.bank)),
        );
        s.sync = [...new Set([...s.sync, ...ids])];
      });
      close();
      await sync();
      toast(status || "正在同步");
    },
  );
  bindSelection(dlg.querySelector("#sync-all"), [
    ...dlg.querySelectorAll("input[type=checkbox][name]"),
  ]);
}
function exams() {
  modal(
    "考试记录",
    history.length
      ? history
          .map((ev, j) =>
            btn(
              "result",
              time(ev.when) +
                " · " +
                ev.data.course +
                " · " +
                score({ ...ev, exam: true })[2] +
                "%",
              "line",
              "history",
              j,
            ),
          )
          .join("")
      : hint("完成模拟考试后，试卷与成绩会保存在这里。"),
  );
}
function theme() {
  modal(
    "界面主题",
    Object.entries({
      default: "晴空蓝",
      tokyonight: "东京夜",
      nord: "北欧",
      topaz: "黄玉",
      solarized: "暖纸",
      "high-contrast": "高对比",
    })
      .map(([v, t]) =>
        btn(
          "setTheme",
          t,
          "line",
          document.documentElement.dataset.theme === v ? "check" : "sun",
          v,
        ),
      )
      .join(""),
  );
}
function install() {
  modal(
    "添加到桌面",
    hint(
      "iPhone 或 iPad　用 Safari 打开，轻点共享，选择「添加到主屏幕」，开启「作为网页 App 打开」。",
    ) +
      hint("安卓　用 Chrome 打开菜单，选择「安装应用」或「添加到主屏幕」。") +
      hint("Windows　用 Edge 打开，点击地址栏的安装图标。") +
      hint(onlineReady ? "可离线使用" : "离线资源尚未就绪"),
  );
}
let busy = false;
async function click(ev) {
  const target = ev.target.closest("[data-go]");
  if (!target || busy || target.classList.contains("button-active")) return;
  const { go: a, id = "" } = target.dataset,
    b = get(id || current),
    [bid, qid] = id.split(":");
  const number = +id;
  if (a === "train" && target.classList.contains("examlink")) {
    if (!active().length) {
      go("train");
      return toast("请先导入题库");
    }
    return modal(
      "选择考试题库",
      active()
        .map((x) =>
          btn("exam", x.course + " " + x.chapter, "line", "timer", x.id),
        )
        .join(""),
    );
  }
  if (nav.some(([name]) => name === a)) return go(a);
  if (["opt", "submit", "jump", "prev", "next", "finish", "star"].includes(a))
    return record(a, id);
  const actions = {
    close,
    picker,
    clearFilter: () => {
      const input = $("#filter");
      input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.focus();
    },
    reveal: () => {
      const input = target.previousElementSibling;
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      const label = (show ? "隐藏" : "显示") + input.getAttribute("aria-label");
      target.setAttribute("aria-label", label);
      target.title = label;
      target.setAttribute("aria-pressed", String(show));
    },
    menu: () => menu(b),
    manageCourse: () => manageCourse(b),
    mergeCourse: () => moveToCourse(b, true),
    moveChapter: () => moveToCourse(b, false),
    edit: () => edit(b),
    questions: () => questions(b),
    editq: () => editq(b, number),
    newq: () => editq(b, -1),
    code,
    share: () => share([b]),
    shareCourse: () => share(active().filter((x) => x.course === b.course)),
    editProfile,
    courses: selectCourses,
    mine: () => myShares(),
    manageShare: () => myShares(id),
    updateBank: () => download(b.source),
    fetch: () => download(id),
    copy: async () => {
      await navigator.clipboard.writeText($("dialog input[name=url]").value);
      toast("链接已复制");
    },
    copyCode: async () => {
      await navigator.clipboard.writeText(
        selectedShare.shortCode || selectedShare.code,
      );
      toast("题库码已复制");
    },
    qr: showQr,
    backShare: () => manageShare(selectedShare),
    access: () => shareAction("access", id),
    rotate: () => shareAction("rotate"),
    revoke: () => shareAction("revoke"),
    pick: () => $("#file").click(),
    restore: () => $("#restore").click(),
    exams,
    theme,
    install,
    archives: () => {
      close();
      archives = !archives;
      render();
    },
    more,
    choose: () => choose(b),
    exam: () => choose(b, "顺序", true),
    retry: () => choose(b, group === "star" ? "收藏" : "错题"),
    resume: () => go("run"),
    group: () => {
      group = id;
      render();
    },
    result: () => {
      lastRun = { ...history[number], exam: true };
      reviewAt = 0;
      go("result");
    },
    backq: () => {
      reviewAt = Math.max(0, reviewAt - 1);
      render();
    },
    forthq: () => {
      reviewAt = Math.min(lastRun.data.questions.length - 1, reviewAt + 1);
      render();
    },
    master: async () => {
      await append([change("master", bid, { qid, value: group !== "master" })]);
      render();
    },
    unstar: async () => {
      await append([change("star", bid, { qid, value: false })]);
      render();
    },
    archive: async () => {
      await append([change("archive", b.id, { value: !b.archive })]);
      go("home");
    },
    remove: () => removeBanks(b, false),
    deleteCourse: () => removeBanks(b, true),
    recycle,
    login: () => auth(),
    register: () => auth(true),
    password: () => auth(false, true),
    logout: () =>
      ask(
        "退出当前账号",
        pending() || banks.some((b) => !state.sync.includes(b.id))
          ? "还有数据未备份，退出后仅在本机保留。建议先同步。"
          : "本机保留账号数据，下次登录后可继续使用。",
        "退出登录",
        async () => {
          if (pending() && navigator.onLine) await sync();
          await sign("logout");
        },
      ),
    sync: options,
    enable: () =>
      !user
        ? auth()
        : ask(
            "开启同步",
            "将上传当前题库内容和个人练习记录到当前账号。",
            "立即同步",
            async () => {
              await save((s) => (s.sync = [...new Set([...s.sync, b.id])]));
              go("me");
              await sync();
            },
          ),
    setTheme: () => {
      applyTheme(id);
      localStorage.setItem("theme", id);
      close();
    },
    version: async () => {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (!reg) return toast("请使用 HTTPS 访问");
      await reg.update();
      if (reg.waiting) {
        if (state.run?.exam) return toast("交卷后可以更新");
        reg.waiting.postMessage("activate");
      } else toast("已检查，发现新版本时会提示");
    },
  };
  return actions[a]?.();
}
document.addEventListener("click", async (ev) => {
  if (busy) return;
  try {
    const result = click(ev);
    busy = true;
    await result;
  } catch (ex) {
    error(ex);
  } finally {
    busy = false;
  }
});
document.addEventListener("input", (ev) => {
  const el = ev.target;
  if (el.matches(".fill")) {
    draft.picks[draft.index][+el.dataset.n] = el.value;
    const r = structuredClone(draft);
    append([], r).catch(error);
  }
  if (el.id === "filter") {
    const q = el.value.trim().toLowerCase();
    $("#cards").innerHTML = courseList(
      banks.filter((b) => !!b.archive === archives),
      q,
    );
  }
  if (el.id === "catalog") {
    clearTimeout(catalogTimer);
    if (ev.isComposing) return;
    search = el.value;
    catalog = null;
    $("#shared").innerHTML = catalogList();
    catalogTimer = setTimeout(listCatalog, 260);
  }
});
document.addEventListener("compositionend", (ev) => {
  if (ev.target.id === "catalog")
    ev.target.dispatchEvent(new Event("input", { bubbles: true }));
});
document.addEventListener("keydown", (ev) => {
  if (ev.target.id === "catalog" && ev.key === "Enter" && !ev.isComposing)
    ev.target.blur();
});
for (const id of ["file", "restore"])
  $("#" + id).onchange = async (ev) => {
    const f = ev.target.files[0];
    ev.target.value = "";
    if (!f) return;
    try {
      if (id === "file") return await preview(f);
      if (user) throw Error("请先退出账号，在访客模式恢复后可按需同步");
      const backup = validateBackup(JSON.parse(await f.text()));
      ask(
        "恢复本机备份",
        "将替换本机访客题库、回收站和练习记录。请先登录并同步需要保留的题库。",
        "确认替换",
        async () => {
          await save((s) => Object.assign(s, backup));
          go("home");
        },
        "review",
      );
    } catch (ex) {
      error(ex);
    }
  };
window.addEventListener("online", () => sync());
window.addEventListener("storage", (ev) => {
  if (ev.key === "account") location.reload();
});
document.addEventListener("visibilitychange", () => {
  if (user && state && (!document.hidden || pending())) sync();
});
function handleLink() {
  if (location.hash.startsWith("#share=")) {
    const code = location.hash.slice(7);
    window.history.replaceState(null, "", "/");
    download(code).catch(error);
  }
}
window.addEventListener("hashchange", handleLink);
function applyTheme(id) {
  const root = document.documentElement;
  root.dataset.theme = id;
  root.classList.toggle(
    "dark",
    ["tokyonight", "nord", "high-contrast"].includes(id),
  );
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(
    root,
  )
    .getPropertyValue("--bg")
    .trim();
}
async function boot() {
  applyTheme(localStorage.getItem("theme") || "default");
  try {
    const cached = JSON.parse(localStorage.getItem("laowoProfile"));
    if (user && cached?.user === user) cachedProfile = cached;
  } catch {}
  await openDB();
  state = await read(user);
  rebuild();
  render();
  if ("serviceWorker" in navigator) {
    let previous = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.ready.then(() => {
      onlineReady = true;
      header();
    });
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (previous && !state.run?.exam) location.reload();
      previous = true;
    });
    navigator.serviceWorker
      .register("/sw.js")
      .then((reg) => {
        const hadWorker = !!reg.active;
        const notify = () => {
          if (hadWorker && previous && reg.waiting)
            toast("发现新版，可在「我的」中检查更新");
        };
        notify();
        reg.addEventListener("updatefound", () =>
          reg.installing?.addEventListener("statechange", notify),
        );
      })
      .catch(console.warn);
  }
  if (user) await sync();
  if (location.hash.startsWith("#share=")) handleLink();
  else if (!user) identify().catch(() => {});
}
boot().catch(error);
