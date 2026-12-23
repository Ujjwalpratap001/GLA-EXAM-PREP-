import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const bankPath = path.resolve(__dirname, "../data/question-bank.json");
const bank = JSON.parse(await readFile(bankPath, "utf8"));
const dryRun = process.argv.includes("--dry-run");
const projectId = process.env.FIREBASE_PROJECT_ID || "gla-examprep";

const slug = (value) => String(value).toLowerCase()
  .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const normalize = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");

const aliases = {
  "Data Structures and Algorithms": ["Data Structures and Algorithms","Data Structures","DSA"],
  "Operating Systems": ["Operating Systems","Operating System","OS"],
  "Computer Networks": ["Computer Networks","Computer Network","CN"],
  "Database Management Systems": ["Database Management Systems","Database Management System","DBMS"],
  "Object-Oriented Programming": ["Object-Oriented Programming","Object Oriented Programming","OOP"],
  "Java Programming": ["Java Programming","Java"],
  "Python Programming": ["Python Programming","Python"],
  "Discrete Mathematics": ["Discrete Mathematics","Discrete Math"],
  "Computer Organization": ["Computer Organization","Computer Architecture"],
  "Software Engineering": ["Software Engineering"],
  "Web Development": ["Web Development","Web Technologies"],
  "Mathematics and Aptitude": ["Mathematics and Aptitude","Mathematics","Aptitude"],
  "General Computer Science": ["General Computer Science","Computer Science"]
};

const descriptions = {
  "Data Structures and Algorithms":"Practice arrays, linked lists, stacks, queues, trees, graphs, searching and sorting.",
  "Operating Systems":"Revise kernels, critical sections, file systems, memory, scheduling and deadlocks.",
  "Computer Networks":"Practise OSI, media, MAC, IP addressing, routing, TCP/UDP, DNS and FTP.",
  "Database Management Systems":"Build confidence in relational databases, SQL, normalization, transactions and recovery.",
  "Object-Oriented Programming":"Review classes, objects, abstraction, encapsulation, inheritance and polymorphism.",
  "Java Programming":"Practise Java syntax, collections, exceptions, generics, streams and concurrency.",
  "Python Programming":"Practise Python data types, functions, comprehensions, exceptions and generators.",
  "Discrete Mathematics":"Revise logic, normal forms, sets, relations, functions, graphs and counting.",
  "Computer Organization":"Study number systems, CPU components, memory hierarchy, cache and pipelining.",
  "Software Engineering":"Review SDLC, Agile, requirements, design, testing, version control and quality.",
  "Web Development":"Practise HTML, CSS, JavaScript, DOM, HTTP, APIs, accessibility and performance.",
  "Mathematics and Aptitude":"Practise percentages, ratios, averages, probability, algebra and reasoning.",
  "General Computer Science":"Review core computing, algorithms, cybersecurity, databases and cloud concepts."
};
const icons = {
  "Data Structures and Algorithms":"🧩","Operating Systems":"💻","Computer Networks":"🌐",
  "Database Management Systems":"🗄️","Object-Oriented Programming":"🧱",
  "Java Programming":"☕","Python Programming":"🐍","Discrete Mathematics":"📐",
  "Computer Organization":"🖥️","Software Engineering":"🛠️","Web Development":"🌍",
  "Mathematics and Aptitude":"📊","General Computer Science":"🎓"
};

if (!Array.isArray(bank.questions) || bank.questions.length !== 200) {
  throw new Error(`Expected exactly 200 questions; found ${bank.questions?.length ?? 0}.`);
}
const prompts = new Set();
for (const q of bank.questions) {
  const prompt = normalize(q.question);
  if (!prompt || prompts.has(prompt)) throw new Error(`Duplicate or empty question prompt: ${q.id}`);
  prompts.add(prompt);
  if (!Array.isArray(q.options) || q.options.length !== 4 || new Set(q.options).size !== 4) {
    throw new Error(`Question ${q.id} must have exactly four unique options.`);
  }
  if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer > 3 || !q.explanation) {
    throw new Error(`Question ${q.id} has an invalid answer or missing explanation.`);
  }
}
const subjectNames = [...new Set(bank.questions.map(q => q.subject))];
const groups = new Map();
for (const q of bank.questions) {
  const key = [q.subject, q.topic, q.difficulty].join("::");
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(q);
}

if (dryRun) {
  console.log(`Dry run OK — ${bank.questions.length} validated questions across ${subjectNames.length} subjects.`);
  console.log(`${subjectNames.length} subject-level quiz catalogs will be created or updated.`);
  console.log(`${new Set(bank.questions.map(q => q.topic)).size} distinct question topics are represented.`);
  console.log("No Firebase connection or writes were made.");
  process.exit(0);
}

const { initializeApp, applicationDefault, cert } = await import("firebase-admin/app");
const { getFirestore, FieldValue } = await import("firebase-admin/firestore");
const credentialPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
let credential;
if (credentialPath) {
  const serviceAccount = JSON.parse(await readFile(path.resolve(credentialPath), "utf8"));
  credential = cert(serviceAccount);
} else {
  credential = applicationDefault();
}
initializeApp({ credential, projectId });
const db = getFirestore();

const [existingSubjects, existingQuizzes] = await Promise.all([
  db.collection("subjects").get(),
  db.collection("quizzes").get()
]);
const writes = [];
const subjectIdByName = new Map();
let legacyMigrated = 0;
let legacySkipped = 0;

for (const name of subjectNames) {
  const possibleNames = new Set((aliases[name] || [name]).map(normalize));
  const existing = existingSubjects.docs.find(doc => possibleNames.has(normalize(doc.data().name)));
  const subjectRef = existing
    ? existing.ref
    : db.collection("subjects").doc(slug(name));
  subjectIdByName.set(name, subjectRef.id);
  writes.push({
    ref: subjectRef,
    data: {
      name: existing?.data().name || name,
      description: existing?.data().description || descriptions[name] || "Practice subject-wise questions.",
      icon: existing?.data().icon || icons[name] || "📘",
      isActive: true,
      questionBankVersion: bank.version,
      updatedAt: FieldValue.serverTimestamp()
    }
  });
}


// Migrate older admin-created quizzes only when their answer data is complete and compatible.
// Legacy quiz documents stored correct answers inline; successful migration moves those values
// into the restricted answerKeys collection and deletes the embedded questions field.
for (const legacyDoc of existingQuizzes.docs) {
  const legacy = legacyDoc.data();
  if (!Array.isArray(legacy.questions) || Array.isArray(legacy.questionIds)) continue;

  const subjectName = legacy.subjectName || "";
  const possibleNames = new Set(Object.entries(aliases)
    .filter(([, names]) => names.some(name => normalize(name) === normalize(subjectName)))
    .map(([canonical]) => canonical));
  const subjectMatch = existingSubjects.docs.find(doc => doc.id === legacy.subjectId)
    || existingSubjects.docs.find(doc => normalize(doc.data().name) === normalize(subjectName));
  const subjectId = subjectMatch?.id || [...possibleNames].map(name => subjectIdByName.get(name)).find(Boolean);

  const validQuestions = legacy.questions.every(q =>
    q && typeof q.question === "string" &&
    Array.isArray(q.options) && q.options.length === 4 &&
    new Set(q.options).size === 4 &&
    Number.isInteger(q.answer) && q.answer >= 0 && q.answer < 4 &&
    typeof q.explanation === "string" && q.explanation.trim().length > 0
  );
  if (!subjectId || !validQuestions || legacy.questions.length < 1 || legacy.questions.length > 50) {
    legacySkipped += 1;
    continue;
  }

  const questionIds = [];
  legacy.questions.forEach((q, index) => {
    const questionId = `legacy-${legacyDoc.id}-${index + 1}`;
    questionIds.push(questionId);
    const difficulty = ["Easy", "Medium", "Hard"].includes(q.difficulty || legacy.difficulty)
      ? (q.difficulty || legacy.difficulty) : "Medium";
    writes.push({
      ref: db.collection("questions").doc(questionId),
      data: {
        id: questionId,
        subjectId,
        subjectName: subjectName || "Existing subject",
        topic: q.topic || legacy.topic || "General",
        difficulty,
        question: q.question,
        options: q.options,
        source: "migrated-legacy-admin-quiz",
        isActive: true,
        updatedAt: FieldValue.serverTimestamp()
      }
    });
    writes.push({
      ref: db.collection("answerKeys").doc(questionId),
      data: {
        questionId,
        answerIndex: q.answer,
        explanation: q.explanation,
        updatedAt: FieldValue.serverTimestamp()
      }
    });
  });
  writes.push({
    ref: legacyDoc.ref,
    data: {
      questionIds,
      questionCount: questionIds.length,
      durationSeconds: Number(legacy.durationSeconds) || 0,
      sourceLabel: legacy.sourceLabel || "Migrated existing practice quiz",
      questions: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp()
    }
  });
  legacyMigrated += 1;
}

for (const q of bank.questions) {
  const subjectId = subjectIdByName.get(q.subject);
  writes.push({
    ref: db.collection("questions").doc(q.id),
    data: {
      id: q.id,
      subjectId,
      subjectName: q.subject,
      topic: q.topic,
      difficulty: q.difficulty,
      question: q.question,
      options: q.options,
      source: "generated-practice-not-official-pyq",
      isActive: true,
      bankVersion: bank.version,
      updatedAt: FieldValue.serverTimestamp()
    }
  });
  writes.push({
    ref: db.collection("answerKeys").doc(q.id),
    data: {
      questionId: q.id,
      answerIndex: q.answer,
      explanation: q.explanation,
      bankVersion: bank.version,
      updatedAt: FieldValue.serverTimestamp()
    }
  });
}

for (const subject of subjectNames) {
  const subjectId = subjectIdByName.get(subject);
  const subjectQuestions = bank.questions.filter(q => q.subject === subject);
  const quizId = `practice-${slug(subject)}-bank`;
  writes.push({
    ref: db.collection("quizzes").doc(quizId),
    data: {
      subjectId,
      subjectName: subject,
      title: `${subject} — Complete Practice Bank`,
      topic: "All topics",
      difficulty: "Mixed",
      questionIds: subjectQuestions.map(q => q.id),
      questionCount: subjectQuestions.length,
      durationSeconds: Math.min(1800, Math.max(600, subjectQuestions.length * 45)),
      sourceLabel: "Generated practice — not official GLA University PYQ",
      isActive: true,
      bankVersion: bank.version,
      updatedAt: FieldValue.serverTimestamp()
    }
  });
}

let committed = 0;
for (let offset = 0; offset < writes.length; offset += 400) {
  const batch = db.batch();
  const slice = writes.slice(offset, offset + 400);
  for (const item of slice) batch.set(item.ref, item.data, { merge: true });
  await batch.commit();
  committed += slice.length;
  console.log(`Committed ${committed}/${writes.length} documents…`);
}

console.log("Question-bank seed complete.");
console.log(`Questions: ${bank.questions.length}`);
console.log(`Subjects: ${subjectNames.length}`);
console.log(`Subject quiz catalogs: ${subjectNames.length}`);
console.log(`Distinct topic/difficulty combinations: ${groups.size}`);
console.log(`Compatible legacy quizzes migrated: ${legacyMigrated}`);
console.log(`Legacy quizzes skipped (incomplete/incompatible): ${legacySkipped}`);
console.log(`Firestore document writes: ${writes.length}`);
console.log("Correct answers and explanations are stored separately in answerKeys/.");
