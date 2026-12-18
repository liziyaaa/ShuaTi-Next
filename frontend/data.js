import { uuid, types } from "./import.js";
export const kinds = [
  "bank",
  "delete",
  "archive",
  "trash",
  "answer",
  "master",
  "star",
  "exam",
];
export function validBank(b) {
  const str = (x, max) => typeof x === "string" && x.length <= max;
  return (
    b &&
    str(b.course, 120) &&
    b.course.trim() &&
    str(b.chapter, 120) &&
    Array.isArray(b.tags) &&
    b.tags.length <= 30 &&
    b.tags.every((x) => str(x, 60)) &&
    Array.isArray(b.questions) &&
    b.questions.length > 0 &&
    b.questions.length <= 5000 &&
    b.questions.every(
      (q) =>
        isId(q.id) &&
        str(q.stem, 8000) &&
        Object.hasOwn(types, q.type) &&
        str(q.analysis, 8000) &&
        q.options &&
        Object.entries(q.options).every(
          ([k, v]) => /^[A-G]$/.test(k) && str(v, 2000),
        ) &&
        Array.isArray(q.answer) &&
        q.answer.length > 0 &&
        q.answer.length <= 30 &&
        q.answer.every((a) => str(a, 4000)),
    )
  );
}
export const isId = (id) =>
  typeof id === "string" &&
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);
export function materialize(events) {
  const map = new Map(),
    removed = new Set(),
    trashed = new Set(),
    history = [];
  for (const ev of events) {
    const { bank: id, kind, data, qid, value } = ev;
    if (kind === "delete") {
      removed.add(id);
      map.delete(id);
      continue;
    }
    if (removed.has(id)) continue;
    if (kind === "trash") {
      if (value) trashed.add(id);
      else trashed.delete(id);
      continue;
    }
    if (kind === "exam") {
      history.push(ev);
      continue;
    }
    const b = map.get(id);
    if (kind === "bank") {
      if (b && b.head !== ev.base) {
        map.set(ev.id, {
          ...data,
          course: data.course.slice(0, 110) + "（冲突副本）",
          id: ev.id,
          head: ev.id,
          progress: {},
          conflict: true,
        });
        continue;
      }
      let progress = b?.progress || {};
      if (b) {
        const old = new Map(b.questions.map((q) => [q.id, q]));
        for (const q of data.questions) {
          const q0 = old.get(q.id);
          if (q0 && JSON.stringify(q0.answer) !== JSON.stringify(q.answer))
            progress[q.id] = { star: progress[q.id]?.star };
        }
      }
      map.set(id, {
        ...data,
        id,
        progress,
        head: ev.id,
        archive: b?.archive,
        source: ev.source,
        shareId: ev.shareId,
        memberId: ev.memberId,
        version: ev.version,
      });
    } else if (b && kind === "archive") b.archive = value;
    else if (b && isId(qid)) {
      const p = (b.progress[qid] ??= {});
      if (kind === "answer") {
        p.tries = (p.tries || 0) + 1;
        p.right = (p.right || 0) + Number(value);
        if (!value) {
          p.wrong = true;
          p.master = false;
        }
      } else if (kind === "star" || kind === "master") p[kind] = value;
    }
  }
  return {
    banks: [...map.values()].reverse().filter((b) => !trashed.has(b.id)),
    trash: [...map.values()].filter((b) => trashed.has(b.id)),
    history: history
      .filter((e) => !removed.has(e.bank) && !trashed.has(e.bank))
      .reverse(),
  };
}
export const content = ({ course, chapter, tags, questions }) => ({
  course,
  chapter,
  tags,
  questions,
});
export function change(kind, bank, fields = {}) {
  return { id: uuid(), when: Date.now(), kind, bank, ...fields };
}
export function revision(data, prev, info = {}) {
  if (!validBank(data) || new Blob([JSON.stringify(data)]).size > 4800000)
    throw Error("请检查课程、标签和题目，每库限 5000 题、4.8 MB");
  return change("bank", prev?.id || uuid(), {
    base: prev?.head || null,
    data: content(data),
    ...(prev?.source ? { source: prev.source, version: prev.version } : {}),
    ...(prev?.shareId
      ? { shareId: prev.shareId, memberId: prev.memberId }
      : {}),
    ...info,
  });
}
export function correct(q, pick = []) {
  return (
    q.type !== "self" &&
    JSON.stringify(q.answer) === JSON.stringify(pick.map((a) => a.trim()))
  );
}
export function stats(bank) {
  let done = 0,
    star = 0,
    wrong = 0;
  for (const q of bank.questions) {
    const p = bank.progress[q.id] || {};
    if (p.tries) done++;
    if (p.star) star++;
    if (p.wrong && !p.master) wrong++;
  }
  return {
    done,
    star,
    wrong,
    total: bank.questions.length,
    pct: Math.round((100 * done) / bank.questions.length),
  };
}
export const empty = () => ({
  rev: 0,
  past: [],
  local: [],
  sync: [],
  cursor: 0,
  run: null,
});
export function validateBackup(x) {
  const fail = () => {
    throw Error("备份格式不完整，未修改本机数据");
  };
  if (x.format !== "shuati-next" || x.version !== 1 || !Array.isArray(x.events))
    fail();
  for (const e of x.events) {
    if (
      !isId(e.id) ||
      !isId(e.bank) ||
      !kinds.includes(e.kind) ||
      !Number.isSafeInteger(e.when)
    )
      fail();
    if (["bank", "exam"].includes(e.kind) && !validBank(e.data)) fail();
    if (
      e.kind === "exam" &&
      (!Array.isArray(e.picks) ||
        e.picks.length !== e.data.questions.length ||
        !e.picks.every(
          (p) => Array.isArray(p) && p.every((a) => typeof a === "string"),
        ))
    )
      fail();
    if (
      e.source != null &&
      (typeof e.source !== "string" ||
        !/^(?:[A-Z0-9]{6}|[A-Z0-9]{12})$/.test(e.source))
    )
      fail();
    if (
      (e.shareId != null || e.memberId != null) &&
      (!isId(e.shareId) ||
        !isId(e.memberId) ||
        !e.source ||
        !Number.isSafeInteger(e.version) ||
        e.version < 1)
    )
      fail();
    if (e.version != null && !Number.isSafeInteger(e.version)) fail();
    if (["answer", "star", "master"].includes(e.kind) && !isId(e.qid)) fail();
    if (
      ["answer", "star", "master", "archive", "trash"].includes(e.kind) &&
      typeof e.value !== "boolean"
    )
      fail();
  }
  if (
    x.run &&
    (!validBank(x.run.data) ||
      !isId(x.run.bank) ||
      !Array.isArray(x.run.picks) ||
      !Array.isArray(x.run.sent) ||
      !Number.isSafeInteger(x.run.index) ||
      !x.run.data.questions[x.run.index] ||
      x.run.picks.length !== x.run.data.questions.length ||
      x.run.sent.length !== x.run.picks.length ||
      !x.run.sent.every((v) => typeof v === "boolean") ||
      typeof x.run.exam !== "boolean" ||
      !x.run.picks.every(
        (p) => Array.isArray(p) && p.every((a) => typeof a === "string"),
      ))
  )
    fail();
  return { ...empty(), local: x.events, run: x.run || null };
}
let db;
export async function openDB() {
  db = await new Promise((ok, no) => {
    const request = indexedDB.open("shuati-next-1", 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore("profiles");
    request.onsuccess = () => ok(request.result);
    request.onerror = () => no(request.error);
  });
}
export const read = (user) =>
  new Promise((resolve, reject) => {
    const req = db
      .transaction("profiles")
      .objectStore("profiles")
      .get("account:" + user);
    req.onsuccess = () => resolve(req.result || empty());
    req.onerror = () => reject(req.error);
  });
// Compare revisions in the same read/write transaction to reject stale tabs.
export function persist(user, state, expected) {
  return new Promise((ok, no) => {
    const tx = db.transaction("profiles", "readwrite");
    const table = tx.objectStore("profiles"),
      name = "account:" + user,
      req = table.get(name);
    tx.oncomplete = ok;
    tx.onabort = () =>
      no(Error("保存失败，可能存储空间不足或另一窗口有改动，请刷新"));
    req.onsuccess = () => {
      if ((req.result?.rev || 0) !== expected) {
        tx.abort();
        return;
      }
      state.rev = expected + 1;
      table.put(state, name);
    };
  });
}
let csrf = "";
export async function call(resource, body) {
  const response = await fetch(
    "/api/v1/" +
      resource.replace("?", "/?") +
      (resource.includes("?") ? "" : "/"),
    {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", "X-CSRFToken": csrf },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(25000),
    },
  );
  const data = await response.json().catch(() => null);
  if (!response.ok || !data)
    throw Error(
      data?.error ||
        {
          403: "请重新登录或检查权限",
          429: "请求频繁，稍后重试",
          413: "题库过大，请分卷",
        }[response.status] ||
        "请求失败，请检查数据或网络",
    );
  if (data.csrf) csrf = data.csrf;
  return data;
}
export function batch(local, sync) {
  let size = 0,
    items = [];
  for (const ev of local) {
    if (!sync.includes(ev.bank)) continue;
    const n = new Blob([JSON.stringify(ev)]).size;
    if (items.length && (size + n > 5000000 || items.length >= 80)) break;
    size += n;
    items.push(ev);
  }
  return items;
}

// Match pre-migration copies without sending their private codes to the server.
// The namespace and UUIDv8 layout must match migration 0002.
export async function legacySource(banks, shareId) {
  if (shareId?.[14] !== "8") return;
  for (const b of banks) {
    if (!b.source || b.shareId) continue;
    const bytes = new TextEncoder().encode("laowo:v1:" + b.source);
    const raw = new Uint8Array(
      await crypto.subtle.digest("SHA-256", bytes),
    ).slice(0, 16);
    raw[6] = 0x80 | (raw[6] & 0x0f);
    raw[8] = 0x80 | (raw[8] & 0x3f);
    const hex = Array.from(raw, (n) => n.toString(16).padStart(2, "0")).join(
      "",
    );
    if (hex === shareId.replaceAll("-", "")) return b.source;
  }
}

// The share and member identify a copy. A code only grants access and can change.
export function importPlan(
  banks,
  { data, code, shareId, version },
  legacyCode = code,
) {
  const parts = data.banks ?? [data];
  const changes = [];
  let changedAnswers = 0,
    updates = 0,
    added = 0;
  for (const part of parts) {
    const memberId = part.memberId ?? shareId;
    const old =
      banks.find((b) => b.shareId === shareId && b.memberId === memberId) ??
      banks.find(
        (b) => !b.shareId && b.source === legacyCode && parts.length === 1,
      );
    if (old && old.version > version) throw Error("本机版本较新，请重新检查");
    const source = { source: code, shareId, memberId, version };
    if (old && old.version === version) {
      // Bind a replacement code without discarding local edits or progress.
      if (old.source !== code || !old.shareId)
        changes.push(revision(old, old, source));
      continue;
    }
    if (old) {
      updates++;
      const answers = new Map(
        old.questions.map((q) => [q.id, JSON.stringify(q.answer)]),
      );
      changedAnswers += part.questions.filter(
        (q) => answers.get(q.id) !== JSON.stringify(q.answer),
      ).length;
    } else added++;
    changes.push(revision(part, old, source));
  }
  return { changes, changedAnswers, updates, added, parts };
}
