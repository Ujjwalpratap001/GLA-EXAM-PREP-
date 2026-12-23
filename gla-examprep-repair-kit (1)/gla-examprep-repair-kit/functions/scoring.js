function validateQuestionSelection(allowedQuestionIds, requestedQuestionIds) {
  if (!Array.isArray(allowedQuestionIds) || !Array.isArray(requestedQuestionIds) ||
      requestedQuestionIds.length < 1 || requestedQuestionIds.length > 50) {
    throw new Error("The selected quiz question list is invalid.");
  }
  if (new Set(requestedQuestionIds).size !== requestedQuestionIds.length ||
      requestedQuestionIds.some((id) => typeof id !== "string" || !id || !allowedQuestionIds.includes(id))) {
    throw new Error("The quiz contains a duplicate or unauthorized question ID.");
  }
  return requestedQuestionIds;
}

function evaluateSubmission(questionIds, answers, records) {
  let correct = 0;
  let attempted = 0;
  const details = questionIds.map((questionId) => {
    const record = records[questionId];
    if (!record || !record.question || !record.answerKey) {
      throw new Error(`Missing question or answer key for ${questionId}`);
    }
    const selectedIndex = Object.prototype.hasOwnProperty.call(answers, questionId)
      ? answers[questionId]
      : null;
    if (selectedIndex !== null) attempted += 1;
    const isCorrect = selectedIndex !== null && selectedIndex === record.answerKey.answerIndex;
    if (isCorrect) correct += 1;
    return {
      questionId,
      question: record.question.question,
      options: record.question.options,
      selectedIndex,
      correctIndex: record.answerKey.answerIndex,
      isCorrect,
      explanation: record.answerKey.explanation || ""
    };
  });
  const totalQuestions = questionIds.length;
  const incorrect = attempted - correct;
  const unanswered = totalQuestions - attempted;
  return {
    attempted,
    correct,
    incorrect,
    unanswered,
    totalQuestions,
    accuracy: attempted ? Math.round((correct / attempted) * 100) : 0,
    percentage: totalQuestions ? Math.round((correct / totalQuestions) * 100) : 0,
    details
  };
}

module.exports = { evaluateSubmission, validateQuestionSelection };
