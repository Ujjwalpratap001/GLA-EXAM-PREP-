const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { evaluateSubmission, validateQuestionSelection } = require("./scoring");

initializeApp();
const db = getFirestore();

exports.submitQuizAttempt = onCall(
  { region: "asia-south1", maxInstances: 20 },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Sign in before submitting a quiz.");
    }

    const quizId = request.data && request.data.quizId;
    const answers = request.data && request.data.answers;
    if (typeof quizId !== "string" || !quizId.trim()) {
      throw new HttpsError("invalid-argument", "A valid quizId is required.");
    }
    if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
      throw new HttpsError("invalid-argument", "Answers must be an object keyed by question ID.");
    }

    const quizSnapshot = await db.collection("quizzes").doc(quizId).get();
    if (!quizSnapshot.exists || quizSnapshot.data().isActive === false) {
      throw new HttpsError("not-found", "This quiz is unavailable.");
    }
    const quiz = quizSnapshot.data();
    const allowedQuestionIds = quiz.questionIds;
    const questionIds = request.data.questionIds;
    try {
      validateQuestionSelection(allowedQuestionIds, questionIds);
    } catch (error) {
      throw new HttpsError("invalid-argument", error.message);
    }

    for (const [questionId, selectedIndex] of Object.entries(answers)) {
      if (!questionIds.includes(questionId)) {
        throw new HttpsError("invalid-argument", "An answer was supplied for a question outside this quiz.");
      }
      if (!Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > 3) {
        throw new HttpsError("invalid-argument", "Each selected answer must be an option index from 0 to 3.");
      }
    }

    const records = {};
    await Promise.all(questionIds.map(async (questionId) => {
      const [questionSnapshot, answerSnapshot] = await Promise.all([
        db.collection("questions").doc(questionId).get(),
        db.collection("answerKeys").doc(questionId).get()
      ]);
      if (!questionSnapshot.exists || !answerSnapshot.exists) {
        throw new HttpsError("failed-precondition", `Question ${questionId} is missing from the secured question bank.`);
      }
      const question = questionSnapshot.data();
      const answerKey = answerSnapshot.data();
      if (!Array.isArray(question.options) || question.options.length !== 4 ||
          !Number.isInteger(answerKey.answerIndex) || answerKey.answerIndex < 0 || answerKey.answerIndex > 3) {
        throw new HttpsError("failed-precondition", `Question ${questionId} has invalid data.`);
      }
      records[questionId] = { question, answerKey };
    }));

    let evaluated;
    try {
      evaluated = evaluateSubmission(questionIds, answers, records);
    } catch (error) {
      throw new HttpsError("failed-precondition", error.message);
    }

    const topics = new Set(questionIds.map((id) => records[id].question.topic).filter(Boolean));
    const difficulties = new Set(questionIds.map((id) => records[id].question.difficulty).filter(Boolean));
    const topic = topics.size === 1 ? [...topics][0] : (topics.size > 1 ? "Mixed topics" : (quiz.topic || ""));
    const difficulty = difficulties.size === 1 ? [...difficulties][0] : (difficulties.size > 1 ? "Mixed" : (quiz.difficulty || "Mixed"));
    let quizTitle = quiz.title || quiz.topic || "Practice quiz";
    if (topics.size === 1 && difficulties.size === 1) quizTitle = `${topic} — ${difficulty} Practice`;
    else if (topics.size > 1 && difficulties.size === 1) quizTitle = `${difficulty} ${quiz.subjectName || "Subject"} Practice`;

    const uid = request.auth.uid;
    const attemptRef = db.collection("users").doc(uid).collection("attempts").doc();
    const attempt = {
      uid,
      quizId,
      quizTitle,
      subjectId: quiz.subjectId || "",
      subjectName: quiz.subjectName || "",
      topic,
      difficulty,
      attempted: evaluated.attempted,
      correct: evaluated.correct,
      incorrect: evaluated.incorrect,
      unanswered: evaluated.unanswered,
      totalQuestions: evaluated.totalQuestions,
      accuracy: evaluated.accuracy,
      percentage: evaluated.percentage,
      details: evaluated.details,
      completedAt: FieldValue.serverTimestamp()
    };

    await attemptRef.create(attempt);
    return { attemptId: attemptRef.id, ...attempt, completedAt: new Date().toISOString() };
  }
);
