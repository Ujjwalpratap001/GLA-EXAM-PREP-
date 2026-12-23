const test = require("node:test");
const assert = require("node:assert/strict");
const { evaluateSubmission, validateQuestionSelection } = require("../functions/scoring");

test("scores correct, incorrect and unanswered items from trusted answer keys",()=>{
  const ids=["a","b","c"];
  const records={
    a:{question:{question:"Q1",options:["A","B","C","D"]},answerKey:{answerIndex:1,explanation:"Because B."}},
    b:{question:{question:"Q2",options:["A","B","C","D"]},answerKey:{answerIndex:2,explanation:"Because C."}},
    c:{question:{question:"Q3",options:["A","B","C","D"]},answerKey:{answerIndex:0,explanation:"Because A."}}
  };
  const result=evaluateSubmission(ids,{a:1,b:0},records);
  assert.equal(result.attempted,2);
  assert.equal(result.correct,1);
  assert.equal(result.incorrect,1);
  assert.equal(result.unanswered,1);
  assert.equal(result.totalQuestions,3);
  assert.equal(result.accuracy,50);
  assert.equal(result.percentage,33);
  assert.equal(result.details[2].selectedIndex,null);
  assert.equal(result.details[0].isCorrect,true);
});

test("handles an entirely unanswered quiz without dividing by zero",()=>{
  const records={a:{question:{question:"Q",options:["A","B","C","D"]},answerKey:{answerIndex:0,explanation:"A."}}};
  const result=evaluateSubmission(["a"],{},records);
  assert.equal(result.attempted,0);
  assert.equal(result.accuracy,0);
  assert.equal(result.percentage,0);
  assert.equal(result.unanswered,1);
});

test("rejects a missing trusted answer key",()=>{
  assert.throws(()=>evaluateSubmission(["missing"],{},{}),/Missing question or answer key/);
});


test("only allows unique question IDs that belong to the selected catalog",()=>{
  assert.deepEqual(validateQuestionSelection(["a","b","c"],["a","c"]),["a","c"]);
  assert.throws(()=>validateQuestionSelection(["a","b"],["a","x"]),/unauthorized/);
  assert.throws(()=>validateQuestionSelection(["a","b"],["a","a"]),/duplicate/);
  assert.throws(()=>validateQuestionSelection(["a"],[]),/invalid/);
});
