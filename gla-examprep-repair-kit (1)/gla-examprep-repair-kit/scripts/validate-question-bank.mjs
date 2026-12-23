import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../data/question-bank.json");
const bank = JSON.parse(await readFile(root,"utf8"));
assert.equal(bank.questions.length,200,"Bank must contain exactly 200 questions.");

const seen = new Set();
const bySubject = new Map();
const byDifficulty = new Map();
for(const q of bank.questions){
  const normalized=q.question.toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
  assert.ok(normalized.length>0,`${q.id}: question text is required`);
  assert.ok(!seen.has(normalized),`${q.id}: duplicate prompt`);
  seen.add(normalized);
  assert.ok(q.subject&&q.topic,`${q.id}: subject and topic are required`);
  assert.ok(["Easy","Medium","Hard"].includes(q.difficulty),`${q.id}: invalid difficulty`);
  assert.equal(q.options.length,4,`${q.id}: exactly four options required`);
  assert.equal(new Set(q.options).size,4,`${q.id}: options must be unique`);
  assert.ok(Number.isInteger(q.answer)&&q.answer>=0&&q.answer<4,`${q.id}: invalid correct option`);
  assert.ok(q.explanation.trim().length>10,`${q.id}: explanation must be useful`);
  assert.equal(q.source,"generated-practice-not-official-pyq");
  bySubject.set(q.subject,(bySubject.get(q.subject)||0)+1);
  byDifficulty.set(q.difficulty,(byDifficulty.get(q.difficulty)||0)+1);
}
assert.equal(bySubject.size,13,"Expected 13 subject areas.");
console.log("Question bank integrity: PASS");
console.log("Questions:",bank.questions.length);
console.log("Subject distribution:",Object.fromEntries(bySubject));
console.log("Difficulty distribution:",Object.fromEntries(byDifficulty));
