import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

test("question bank contains 200 unique, complete questions",async()=>{
  const filename=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../data/question-bank.json");
  const bank=JSON.parse(await readFile(filename,"utf8"));
  assert.equal(bank.questions.length,200);
  const prompts=new Set();
  for(const q of bank.questions){
    const norm=q.question.toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
    assert.ok(!prompts.has(norm),`Duplicate prompt: ${q.id}`);
    prompts.add(norm);
    assert.equal(q.options.length,4);
    assert.equal(new Set(q.options).size,4);
    assert.ok(Number.isInteger(q.answer)&&q.answer>=0&&q.answer<4);
    assert.ok(q.explanation.length>10);
  }
  assert.equal(new Set(bank.questions.map(q=>q.subject)).size,13);
});
