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
import { samples } from "../frontend/samples.js";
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
  const first = revision(samples[0]),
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
