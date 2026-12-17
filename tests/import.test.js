import test from "node:test";
import assert from "node:assert/strict";
import { parseRow, readFile, key } from "../frontend/import.js";
import {
  change,
  revision,
  materialize,
  correct,
  validateBackup,
} from "../frontend/data.js";
import { accountName } from "../frontend/account.js";
import { readFileSync } from "node:fs";
test("学习通、旧模板、空位、说明和多选", () => {
  const q = parseRow(["下列哪项能说明现象？", "C、A", "", "一", "", "三"]).q;
  assert.deepEqual(q.options, { A: "一", C: "三" });
  assert.deepEqual(q.answer, ["A", "C"]);
  assert.ok(parseRow(["缺选项", "B", "", "一", "", "三"]).error);
  assert.ok(parseRow(["题干", "答案"]).skip);
  for (const s of ["对", "错", "√", "×", "Y", "N", "TRUE", "FALSE"])
    assert.equal(parseRow(["判断", s]).q.type, "judge");
});
test("填空不能泄漏答案，冲突不猜测", () => {
  let a = parseRow(["单位{欧姆}", ""]).q,
    b = parseRow(["单位____", "欧姆"]).q;
  assert.equal(key(a), key(b));
  assert.ok(correct(a, ["欧姆"]));
  assert.ok(!a.stem.includes("欧姆"));
  assert.ok(parseRow(["单位{欧姆}", "伏特"]).error);
  assert.deepEqual(parseRow(["{甲}和{乙}", ""]).q.answer, ["甲", "乙"]);
  assert.ok(parseRow(["y = x^{2}", ""]).error);
});
test("旧备份仅抽取题库，重复题共用一个副本", async () => {
  const q = {
    id: "q",
    bankId: "b",
    type: "single",
    answer: "B",
    stem: "问题",
    options: [
      { label: "A", text: "一" },
      { label: "B", text: "二" },
    ],
  };
  for (const x of [
    {
      version: 2,
      banks: [{ id: "b", name: "题库", cloudId: "private" }],
      questions: [q],
      progress: [{ note: "private" }],
    },
    {
      version: 1,
      wrongQuestions: [{ question: q }],
      favoriteQuestions: [{ question: q }],
    },
  ]) {
    const rows = (
      await readFile(new File([JSON.stringify(x)], "legacy.json"), [])
    )[0].rows;
    assert.equal(rows.length, 1);
    assert.notEqual(rows[0].q.id, q.id);
    assert.ok(!JSON.stringify(rows).includes("private"));
  }
});
test("撤销、删除、冲突副本与恢复", () => {
  const first = revision({
      course: "测试",
      chapter: "",
      tags: [],
      questions: [parseRow(["____", "1"]).q],
    }),
    b = first.bank,
    qid = first.data.questions[0].id;
  const events = [
    first,
    ...[true, false].map((value) => change("star", b, { qid, value })),
  ];
  let state = materialize(events).banks[0];
  assert.equal(state.progress[qid].star, false);
  const validated = validateBackup({
    format: "shuati-next",
    version: 1,
    events,
  });
  assert.deepEqual(materialize(validated.local).banks[0], state);
  const edits = [revision(state, state), revision(state, state)];
  assert.equal(materialize([...events, ...edits]).banks.length, 2);
  assert.equal(
    materialize([...events, change("delete", b), ...edits]).banks.length,
    0,
  );
});

test("账号格式与归一化", () => {
  for (const n of ["13800138123", "+86 138-0013-8123", "008613800138123"])
    assert.equal(accountName(n), "13800138123");
  assert.equal(accountName(" My+Tag@Example.EDU.CN "), "my+tag@example.edu.cn");
  for (const n of [
    "1381234",
    "12345678901",
    "a@b",
    "a@@x.edu",
    "a@-a.com",
    "@a.cn",
    "a..b@x.cn",
    "foo",
    "foo@x..cn",
  ])
    assert.equal(accountName(n), "");
  assert.equal(accountName("Old_1", true), "old_1");
});
test("兼容 v1，按原顺序还原且保留跨章重复项", async () => {
  const item = {
    type: "judge",
    bankId: "one",
    answer: "正确",
    stem: "A",
    order: 1,
  };
  const d = {
    version: 1,
    banks: [
      { id: "one", course: "course" },
      { id: "two", course: "course" },
    ],
    questions: [
      { ...item, order: 2, stem: "B" },
      item,
      { ...item, bankId: "two" },
    ],
  };
  const gs = await readFile(new File([JSON.stringify(d)], "v1.json"), []);
  assert.deepEqual(
    gs[0].rows.map((r) => r.q.stem),
    ["A", "B"],
  );
  assert.equal(gs[1].rows[0].duplicate, true);
  assert.deepEqual(gs[0].rows[0].q.answer, ["A"]);
});
test("整份旧题库逐题核对", { skip: !process.env.BANK_FILE }, async () => {
  const json = readFileSync(process.env.BANK_FILE);
  const input = JSON.parse(json);
  const gs = await readFile(new File([json], "v1.json"), []);
  assert.equal(gs.length, input.banks.length);
  assert.equal(gs.flatMap((g) => g.rows).length, input.questions.length);
  for (const [k, g] of gs.entries()) {
    const b = input.banks[k];
    const qs = input.questions
      .filter((q) => q.bankId === b.id)
      .sort((a, b) => a.order - b.order);
    assert.equal(g.rows.length, b.questionCount);
    assert.equal(g.course, b.course);
    assert.equal(g.chapter, b.chapter);
    revision({ ...g, questions: g.rows.map((r) => r.q) });
    for (const [j, row] of g.rows.entries()) {
      const q = qs[j];
      assert.equal(row.q.stem, q.stem.trim());
      assert.equal(row.q.type, q.type);
      assert.equal(row.q.analysis, (q.analysis || "").trim());
      if (q.type === "judge")
        assert.equal(row.q.options[row.q.answer[0]], q.answer);
      else {
        assert.deepEqual(row.q.answer, [...q.answer].sort());
        assert.deepEqual(
          row.q.options,
          Object.fromEntries(q.options.map((o) => [o.label, o.text.trim()])),
        );
      }
    }
  }
});
