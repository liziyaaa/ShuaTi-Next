import { types, readFile, parseRow, labels, key } from "./import.js";
import {
  openDB,
  persist,
  read,
  change,
  revision,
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
  main = $("main"),
  dlg = $("dialog");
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
const empty = (t) =>
  `<section class="empty">${i("book-open", 32)}${hint(t)}</section>`;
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
function modal(title, text, handler) {
  document.body.append($("#toast"));
  dlg.innerHTML = `<div class="row"><h2 id="dialogtitle">${e(title)}</h2>${ico("close", "x", "关闭")}</div><form>${text}</form>`;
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
  dlg.scrollTop = 0;
}
dlg.onclose = () => {
  const el = dlg.querySelector("#toast");
  if (el) document.body.append(el);
};
const close = () => dlg.close();
const ask = (title, body, action, fn) =>
  modal(title, hint(body) + submit(action), async () => {
    await fn();
    close();
  });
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
  history = [],
  status = "",
  onlineReady = false;
let group = "wrong",
  catalog = [],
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
  ({ banks, history } = materialize([...state.past, ...state.local]));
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
    if (user && pending()) later();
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
  render();
  window.scrollTo(0, 0);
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
    ? ico("me", "user-round", "我的账号")
    : btn("login", "登录", "account", "user-round");
}
function render() {
  header();
  main.innerHTML = { home, train, review, discover, me, run: practice, result }[
    page
  ]();
  if (page === "run") restoreFill();
}
const progress = (percent) =>
  `<div class="track"><span style="width:${percent}%"></span></div>`;
function resumeCard() {
  const r = state.run;
  if (!r) return "";
  return `<button class="resume" data-go="resume" aria-label="继续作答">
   <span><small>${r.exam ? "继续考试" : "继续练习"}</small>
   <strong>${e([r.data.course, r.data.chapter].filter(Boolean).join(" · "))}</strong>
   <span class="row">${progress((100 * (r.index + 1)) / r.data.questions.length)}${r.index + 1} / ${r.data.questions.length}</span></span>
   <span class="play">${i("play", 23)}</span></button>`;
}
const templateLink =
  '<a class="template" href="/template.xlsx" download="我爱刷题-导入模板.xlsx">' +
  i("file-spreadsheet", 18) +
  "下载 Excel 模板</a>";
function welcome(title = "我的题库") {
  return `<section class="welcome">
    <div class="folder-art" aria-hidden="true"><div class="folder-back"></div><div class="paper under"></div><div class="paper">${i("check", 24)}<span></span></div><div class="folder-front">${i("book-open", 53)}</div><div class="pencil"></div></div>
    <h1>${title}</h1>
    <div class="welcome-actions">${btn("pick", "导入题库", "primary", "plus")}${btn("code", "输入题库码", "soft", "layout-grid")}</div>
    ${templateLink}
  </section>`;
}
function bankCard(b) {
  const st = stats(b);
  return `<article class="bank"><button data-go="${b.archive ? "archive" : "choose"}" data-id="${b.id}">
     <span class="book-icon">${i("book-text", 22)}</span>
     <span class="bank-title"><strong>${e(b.chapter || b.course)}</strong>
     <small>${st.done ? "已练 " + st.done + " / " : ""}${st.total} 题${b.version ? " · v" + e(b.version) : ""}</small></span>
     ${st.done ? `<span class="ring" style="--pct:${st.pct}%">${st.pct}%</span>` : ""}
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
  if (!courses.size) return empty(term ? "没有匹配的题库" : "暂无题库");
  return [...courses]
    .map(([title, items], k) => {
      const counts = items.map(stats);
      const done = counts.reduce((a, x) => a + x.done, 0);
      const total = counts.reduce((a, x) => a + x.total, 0);
      return `<details class="course c${k % 4}" ${term || courses.size === 1 ? "open" : ""}>
      <summary>
        <span class="book">${i(["book-open", "layers-3", "graduation-cap", "book-marked"][k % 4], 24)}</span>
        <span class="bank-title"><strong>${e(title)}</strong>
        <small>${items.length} 个章节 · ${total} 题</small></span>
        ${done ? `<span class="ring" style="--pct:${Math.round((100 * done) / total)}%">${Math.round((100 * done) / total)}%</span>` : ""}
        ${i("chevron-down", 19)}
      </summary>
      <div>${items
        .sort((a, b) => orderOf(a) - orderOf(b))
        .map(bankCard)
        .join("")}</div>
    </details>`;
    })
    .join("");
}
function collection(list) {
  return `<div class="search">${i("search", 18)}<input id="filter" type="search" placeholder="搜索课程、章节或标签" aria-label="搜索题库"></div>
     <div id="cards">${courseList(list)}</div>`;
}
function home() {
  if (!banks.length && !state.run) return welcome();
  const list = banks.filter((b) => !!b.archive === archives);
  return (
    heading(
      archives ? "已归档" : "我的题库",
      `<div class="actions">${archives ? btn("archives", "返回", "soft", "chevron-left") : ico("more", "ellipsis", "题库操作") + btn("pick", "导入", "primary", "plus")}</div>`,
    ) +
    (archives ? "" : resumeCard()) +
    collection(list)
  );
}
function more() {
  modal(
    "题库操作",
    btn("code", "输入题库码", "line", "layout-grid") +
      btn("archives", "已归档", "line", "folder-archive") +
      templateLink,
  );
}
function choose(b, mode = "顺序", exam = false) {
  if (!b) return toast("请先选择题库");
  current = b.id;
  const modes = ["顺序", "随机", "未做", "错题", "收藏"];
  modal(
    "练习设置",
    `<h3>${e(b.course)}</h3>${hint([b.chapter, b.questions.length + " 题"].filter(Boolean).join(" · "))}
 <label>练习范围<select name="mode">${modes.map((m) => `<option ${m === mode ? "selected" : ""}>${m}</option>`).join("")}</select></label>
 <label>答题方式<select name="method"><option value="instant">即时反馈</option><option value="submit">手动提交</option><option value="exam" ${exam ? "selected" : ""}>模拟考试 · 交卷后评分</option></select></label>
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
    heading("刷题", ico("exams", "history", "考试记录")) +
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
    heading("复习") +
    `<div class="seg">${[
      ["wrong", "错题"],
      ["star", "收藏"],
      ["master", "已掌握"],
    ]
      .map(([v, t]) => btn("group", t, group === v ? "active" : "", "", v))
      .join("")}</div>` +
    (list
      .map(
        (b) =>
          `<section class="card"><div class="row"><h3>${e(b.course + " " + b.chapter)} · ${b.questions.length} 题</h3>${group === "master" ? "" : btn("retry", "重练", "soft", "rotate-ccw", b.id)}</div>${b.questions.map((q) => `<div class="line"><p>${e(q.stem)}</p>${btn(group === "star" ? "unstar" : "master", group === "star" ? "取消收藏" : group === "master" ? "撤销" : "已掌握", "text", "", b.id + ":" + q.id)}</div>`).join("")}</section>`,
      )
      .join("") ||
      empty(
        "暂时没有" +
          { star: "收藏题", wrong: "错题", master: "已掌握的题目" }[group],
      ))
  );
}
function explain(q, pick) {
  const good = correct(q, pick),
    self = q.type === "self";
  const format = (a) =>
    a.map((x) => (q.type === "judge" ? q.options[x] : x)).join("、") ||
    "未作答";
  return `<div class="feedback ${self ? "" : good ? "good" : "bad"}"><b>${i(good || self ? "circle-check" : "circle-alert", 19)}${self ? "请对照参考答案自评" : good ? "回答正确" : "回答错误"}</b><p>你的答案　${e(format(pick))}</p><p>参考答案　${e(format(q.answer))}</p>${q.analysis ? "<hr>解析　" + e(q.analysis) : ""}</div>`;
}
function practice() {
  const r = state.run,
    n = r.index,
    q = r.data.questions[n],
    sent = r.sent[n],
    pick = r.picks[n],
    len = r.data.questions.length;
  let star = get(r.bank)?.progress[q.id]?.star;
  return `<div class="reader"><div class="row">${ico("home", "chevron-left", "暂存退出")}<b>${r.exam ? "模拟考试" : e(r.mode) + "练习"}</b>${btn("picker", n + 1 + " / " + len, "soft", "layout-grid")}</div>${progress((100 * (n + 1)) / len)}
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
             `<button class="option ${pick.includes(k) ? "picked" : ""} ${sent && q.answer.includes(k) ? "right" : ""}" data-go="opt" data-id="${k}" ${sent ? "disabled" : ""}><b>${k}</b><span>${e(t)}</span>${pick.includes(k) ? i("check") : ""}</button>`,
         )
         .join("")
 }
 ${sent ? explain(q, pick) : ""}</section>
 <div class="controls">${n ? btn("prev", "上一题", "soft", "chevron-left") : btn("picker", "答题卡", "soft", "layout-grid")}${!sent && !r.exam ? btn("submit", "提交答案", "primary") : n + 1 === len ? btn("finish", r.exam ? "交卷" : "完成练习", "primary") : btn("next", "下一题", "primary", "chevron-right")}</div></div>`;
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
    const missing = r.picks.filter((p, j) =>
      r.exam ? !p.some((x) => x.trim()) : !r.sent[j],
    ).length;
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
        scrollTo(0, 0);
      },
    );
  }
  await append(events, r);
  close();
  render();
  if (n !== r.index) scrollTo(0, 0);
}
function picker() {
  const r = state.run;
  modal(
    "答题卡",
    `<div class="picker">${r.data.questions.map((q, j) => btn("jump", j + 1, (r.exam ? r.picks[j].some(Boolean) : r.sent[j]) ? "primary" : "soft", "", j)).join("")}</div>` +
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
  return `<div class="reader">${heading(r.exam ? "考试结果" : "练习结果", btn("home", "返回题库"))}<section class="card"><h2>${e(r.data.course)}</h2><h1>${total ? pct + "%" : "—"}</h1>${hint("答对 " + right + " / " + total + " 道计分题")}${progress(pct)}</section>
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
    hint(summary) +
      (duplicates
        ? `<label class="inline"><input type="checkbox" name="dup" ${preserve ? "checked" : ""}>保留重复题</label>`
        : "") +
      (user
        ? '<label class="inline"><input type="checkbox" name="upload">同步到当前账号</label>'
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
        ["edit", "编辑课程与章节", "pencil"],
        ["questions", "查看与修改题目", "book-text"],
        ["share", "分享与版本管理", "share-2"],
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
function edit(b) {
  modal("编辑题库", metadata(b) + submit("保存修改"), async (d) => {
    await append([revision({ ...b, ...meta(d) }, b)]);
    go("home");
  });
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
    heading("发现", btn("code", "题库码", "primary", "layout-grid")) +
    `<input type="search" id="catalog" aria-label="搜索公开课程" placeholder="搜索已公开的课程" value="${e(search)}">
 <div id="shared" class="card menu">${catalogList()}</div>`
  );
}
function catalogList() {
  return catalog.length
    ? catalog
        .map((x) =>
          btn(
            "fetch",
            x.course + " · v" + x.version,
            "line",
            "download",
            x.code,
          ),
        )
        .join("")
    : empty("暂无公开题库");
}
let catalogTimer;
async function listCatalog() {
  try {
    const term = search,
      results = await call("share?search=" + encodeURIComponent(term));
    if (term === search) {
      catalog = results;
      if ($("#shared")) $("#shared").innerHTML = catalogList();
    }
  } catch {
    if ($("#shared"))
      $("#shared").innerHTML = hint(
        "暂时无法访问共享题库，可继续使用本机题库。",
      );
  }
}
const url = (code) => location.origin + "/#share=" + code;
function code() {
  modal(
    "输入题库码",
    field(
      "题库码或分享链接",
      "code",
      "",
      'placeholder="粘贴同学发来的链接" required',
    ) + submit("预览题库"),
    (d) => download(d.code.trim().split("#share=").pop().toUpperCase()),
  );
}
async function download(code) {
  if (!/^[A-Z0-9]{12}$/.test(code)) throw Error("请输入 12 位题库码或完整链接");
  if (!profile.csrf) await identify();
  const who = user;
  const { data, version } = await call("share", { op: "fetch", code });
  if (who !== user) return;
  const b = banks.find((b) => b.source === code);
  const old = new Map(b?.questions.map((q) => [q.id, q]));
  let changes = data.questions.filter(
    (q) => JSON.stringify(old.get(q.id)?.answer) !== JSON.stringify(q.answer),
  ).length;
  const same = b && version <= b.version;
  modal(
    data.course,
    hint(data.chapter + " · " + data.questions.length + " 题 · v" + version) +
      hint(
        same
          ? "当前已是最新版本"
          : b
            ? `新增或更改答案 ${changes} 题。这些题需要重新练习，更新会覆盖本机题目编辑，当前考试保持原版本。`
            : "保存后可独立练习，个人进度不会分享给发布者。",
      ) +
      (same
        ? btn("close", "知道了")
        : submit(b ? "更新本机副本" : "保存到本机")),
    async () => {
      await append([revision(data, b, { source: code, version })]);
      go("home");
      toast("已保存到本机");
    },
  );
}
async function share(b) {
  if (!user) return auth();
  if (!profile.publish) throw Error("此账号没有发布权限，请联系管理员");
  const who = user;
  const list = await call("share", { op: "mine", user });
  if (user !== who) return;
  const item = list.find((x) => x.bank === b.id);
  modal(
    "分享题库",
    hint(
      "仅分享题目、解析、课程和标签。请先确认有分享权限。撤销后，已经保存的副本仍可使用。",
    ) +
      (item
        ? `<h3>v${item.version} · ${e(item.code)}</h3>${field("分享链接", "url", url(item.code), "readonly")}${btn("copy", "复制链接", "text", "copy")}${btn("revoke", "撤销分享", "text", "", item.code)}`
        : "") +
      submit(item ? "发布新版本" : "生成题库码"),
    async () => {
      await call("share", {
        user,
        op: "publish",
        bank: b.id,
        data: content(b),
        version: item?.version,
      });
      await share(b);
    },
  );
}
function me() {
  const counts = banks.map(stats);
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
    `<section class="card"><div class="row"><h2>${e(user || "本机访客")}</h2>${user ? btn("logout", "退出", "soft", "log-out") : btn("login", "登录 / 注册", "primary")}</div>
 ${user && (pending() || status.startsWith("同步失败") || status.startsWith("请重新")) ? hint(pending() && !status.startsWith("同步失败") ? pending() + " 项待同步" : status) : ""}
  <div class="stats">${tiles.map(([k, v]) => `<div><b>${v}</b><small>${k}</small></div>`).join("")}</div></section>
 <section class="card menu">${[
   ...(user
     ? [
         ["sync", "同步与本机题库", "refresh-cw"],
         ["password", "修改密码", "shield-check"],
       ]
     : []),
   ["exams", "考试记录", "history"],
   ["backup", "导出完整备份", "download"],
   ["restore", "恢复新版备份", "upload"],
   ["theme", "界面主题", "moon"],
   ["install", "添加到桌面", "smartphone"],
   ["version", "检查更新", "refresh-cw"],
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
    field(
      title,
      key,
      "",
      `type="password" required maxlength="128" autocomplete="${current ? "current" : "new"}-password" ${current ? "" : 'minlength="8" placeholder="至少 8 位，不能全是数字"'}`,
    );
  modal(
    label,
    (password
      ? passField("原密码", "old", true)
      : field(
          "邮箱或手机号",
          "name",
          name,
          'autocomplete="username" inputmode="email" autocapitalize="none" spellcheck="false" maxlength="150" required',
        )) +
      passField(
        password ? "新密码" : "密码",
        "password",
        !signup && !password,
      ) +
      (signup || password
        ? field(
            "确认密码",
            "again",
            "",
            'type="password" autocomplete="new-password" required maxlength="128"',
          )
        : "") +
      '<div id="sign-error" class="warn" role="alert"></div>' +
      submit(signup ? "创建账号" : label) +
      (password
        ? ""
        : btn(
            signup ? "login" : "register",
            signup ? "已有账号，登录" : "注册新账号",
            "text full",
          )),
    async (d, form) => {
      const error = form.querySelector("#sign-error");
      error.textContent = "";
      if (!password) {
        d.name = accountName(d.name, !signup);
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
  );
}
async function sign(op, d = {}) {
  await identify();
  const result = await call("auth", { op, ...d });
  await writing;
  user = result.user;
  profile = result;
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
  if (user !== profile.user) status = "请重新登录以继续同步";
}
let syncing = false,
  laterTimer;
function later() {
  clearTimeout(laterTimer);
  laterTimer = setTimeout(() => sync(), 1700);
}
async function sync() {
  if (!user || syncing) return;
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
      if (!events.length && !res.events.length && !res.more) break;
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
    status = "已同步所选题库 · " + time(Date.now());
  } catch (ex) {
    status = "同步失败 · " + ex.message + "，本机记录已保留";
  } finally {
    syncing = false;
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
    g = materialize(guest.local).banks.filter((b) => !get(b.id));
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
    (status.startsWith("同步失败") ? hint(status) : "") +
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
function backup() {
  const blob = new Blob(
    [
      JSON.stringify({
        format: "shuati-next",
        version: 1,
        events: state.past.concat(state.local),
        run: state.run,
      }),
    ],
    { type: "application/json" },
  );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "刷题备份-" + new Date().toISOString().slice(0, 10) + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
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
  if (!target || busy) return;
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
    menu: () => menu(b),
    edit: () => edit(b),
    questions: () => questions(b),
    editq: () => editq(b, number),
    newq: () => editq(b, -1),
    code,
    share: () => share(b),
    updateBank: () => download(b.source),
    fetch: () => download(id),
    copy: async () => {
      await navigator.clipboard.writeText($("dialog input[name=url]").value);
      toast("链接已复制");
    },
    revoke: () =>
      ask("撤销分享", "此前保存的离线副本仍可继续使用。", "撤销", async () => {
        await call("share", { op: "revoke", code: id, user });
        close();
        toast("已撤销");
      }),
    pick: () => $("#file").click(),
    restore: () => $("#restore").click(),
    backup,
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
    remove: () =>
      ask(
        "删除题库",
        "将移除此题库及相关记录。已同步的删除会传到其他设备，请先单独撤销分享。",
        "确认删除",
        async () => {
          await append(
            [change("delete", b.id)],
            state.run?.bank === b.id ? null : undefined,
          );
          go("home");
        },
      ),
    login: () => auth(),
    register: () => auth(true),
    password: () => auth(false, true),
    logout: () =>
      ask(
        "退出当前账号",
        "本机会保留此账号的数据，下次登录后可继续使用。离线时请勿在共用设备上登录。",
        "退出登录",
        () => sign("logout"),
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
    search = el.value;
    clearTimeout(catalogTimer);
    catalogTimer = setTimeout(listCatalog, 400);
  }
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
        "将替换本机访客题库和练习记录。建议先导出一份当前备份。",
        "确认替换",
        async () => {
          await save((s) => Object.assign(s, backup));
          go("home");
        },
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
  if (!document.hidden && user && state) sync();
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
  if (location.hash.startsWith("#share=")) handleLink();
  else if (user) sync();
  else identify().catch(() => {});
}
boot().catch(error);
