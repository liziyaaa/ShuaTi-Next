import { sheets } from "./xlsx.js";
export const types = {
  single: "单选",
  multiple: "多选",
  judge: "判断",
  fill: "填空",
  self: "自评",
};
export const uuid = () => crypto.randomUUID();
export const labels = "ABCDEFG";
const clean = (x) => String(x ?? "").trim();
export const key = (q) =>
  JSON.stringify([q.stem, q.type, Object.entries(q.options).sort(), q.answer]);
export function parseRow(raw, hint = "") {
  if (raw.some((x) => x === null))
    return { error: "含公式或错误单元格，请粘贴为值" };
  let [stem, ans, analysis, ...cells] = Array.from({ length: 10 }, (_, i) =>
    clean(raw[i]),
  );
  if (!stem) return { error: "缺少题干" };
  if (
    (/^(题干|题目|试题内容)$/.test(stem) && /答案/.test(ans)) ||
    (/^说明[：:]/.test(stem) && stem.includes("第一列放题干")) ||
    (/^(单选|多选|填空|问答|判断|任选)题题干(和\{答案\})?$/.test(stem) &&
      analysis.includes("解析内容，没有留空"))
  )
    return { skip: true };
  let options = Object.fromEntries(
    cells.flatMap((x, i) => (x ? [[labels[i], x]] : [])),
  );
  let answer, type;
  const braces = [...stem.matchAll(/\{([^{}]+)\}/g)].map((m) => m[1].trim());
  const compact = ans.toUpperCase().replace(/[\s、,，;；]+/g, "");
  if (braces.length) {
    if (
      Object.keys(options).length ||
      /[=∑^_\\$]|\{\{|\}\}/.test(stem) ||
      braces.some((x) => !x || /[,，]/.test(x)) ||
      (ans && ans !== braces.join("|"))
    )
      return { error: "花括号含义不明或答案冲突，请核对" };
    answer = braces;
    type = "fill";
    stem = stem.replace(/\{([^{}]+)\}/g, "____");
  } else if (!ans) return { error: "缺少答案" };
  else if (
    !hint.match(/fill|self/) &&
    /^(对|错|正确|错误|√|×|✔|✘|✓|是|否|Y|N|TRUE|FALSE)$/.test(compact)
  ) {
    type = "judge";
    answer = [/^(对|正确|√|✔|✓|是|Y|TRUE)$/.test(compact) ? "A" : "B"];
    options = { A: "正确", B: "错误" };
  } else if (Object.keys(options).length) {
    if (
      Object.keys(options).length < 2 ||
      !/^[A-G]+$/.test(compact) ||
      [...compact].some((k) => !options[k])
    )
      return { error: "答案与选项不对应" };
    answer = [...new Set(compact)].sort();
    type = answer.length > 1 ? "multiple" : "single";
  } else {
    type =
      hint === "fill" || /_{2,}|＿+|（\s*）|\(\s*\)|\[\s*\]/.test(stem)
        ? "fill"
        : "self";
    answer = type === "fill" ? ans.split("|").map(clean) : [ans];
    if (
      type === "fill" &&
      answer.length !==
        (stem.match(/_{2,}|＿+|（\s*）|\(\s*\)|\[\s*\]/g)?.length || 1)
    )
      return { error: "多空答案请按顺序用 | 分隔" };
  }
  if (
    !answer.every(Boolean) ||
    answer.length > 30 ||
    stem.length > 8000 ||
    analysis.length > 8000 ||
    answer.some((x) => x.length > 4000) ||
    Object.values(options).some((x) => x.length > 2000)
  )
    return { error: "内容过长或空答案" };
  return { q: { stem, type, options, answer, analysis, id: uuid() } };
}
function legacy(data) {
  function convert(q, i) {
    const row = Array(10).fill("");
    row[0] = q.stem;
    row[1] = Array.isArray(q.answer)
      ? q.answer.join(q.type === "fill" ? "|" : "")
      : q.answer;
    row[2] = q.analysis;
    if (q.type === "judge" && /^[AB]$/i.test(row[1])) {
      row[1] = row[1].toUpperCase() === "A" ? "正确" : "错误";
    }
    if (q.type !== "judge")
      for (const [j, opt] of (q.options || []).entries()) {
        let k = labels.indexOf(opt.label || labels[j]);
        if (k >= 0) row[3 + k] = opt.text ?? opt;
      }
    return { cells: row, line: i + 1, hint: q.type };
  }
  if (data.format === "shuati-next")
    throw Error("新版完整备份请从「我的 → 恢复备份」导入");
  let groups = [];
  if (
    [1, 2].includes(data.version) &&
    Array.isArray(data.banks) &&
    Array.isArray(data.questions)
  ) {
    groups = data.banks.map((b) => [
      b,
      data.questions
        .filter((q) => q.bankId === b.id)
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    ]);
  } else if (data.wrongQuestions || data.favoriteQuestions) {
    let m = new Map();
    for (let item of [
      ...(data.wrongQuestions || []),
      ...(data.favoriteQuestions || []),
    ]) {
      const q = item.question || item;
      m.set(q.id ?? JSON.stringify(q), q);
    }
    groups = [[data.bank || {}, [...m.values()]]];
  } else throw Error("无法识别此 JSON，请选择旧版题库备份");
  return groups.map(([b, qs]) => ({
    legacy: true,
    title: clean(b.name || b.course || "复习题库"),
    course: clean(b.course || b.name),
    chapter: clean(b.chapter),
    tags: Array.isArray(b.tags) ? b.tags.map(clean) : [],
    rows: qs.map(convert),
  }));
}
export async function readFile(file, banks) {
  if (file.size > 12 * 1024 * 1024) throw Error("文件超过 12 MB，请分卷");
  const groups = /\.xlsx$/i.test(file.name)
    ? await sheets(file)
    : legacy(JSON.parse(await file.text()));
  const seen = new Set(banks.flatMap((b) => b.questions.map(key)));
  for (const g of groups) {
    g.course ||= file.name.replace(/\.[^.]+$/, "");
    g.tags ||= [];
    for (let r of g.rows) {
      Object.assign(r, parseRow(r.cells, r.hint));
      if (!r.q) continue;
      const k = key(r.q);
      r.duplicate = seen.has(k);
      seen.add(k);
    }
  }
  return groups;
}
