# GLA ExamPrep — Audit and repair status

**Audit date:** 22 December 2026  
**Live deployment inspected:** https://gla-examprep.web.app/  
**Firebase project ID observed in the deployed client:** `gla-examprep`

## Executive result

The deployed student quiz experience is not currently connected to the Firestore quiz catalogue. The deployed frontend has a five-question hardcoded Java-only quiz, while the other visible subject choices respond that quizzes are coming soon. The admin portion can save quiz records in Firestore, but the student quiz code uses a separate in-memory question array and does not consume those records. Quiz scores are calculated in the browser and are not saved as attempts.

A repair implementation is prepared in this folder. It includes a replacement frontend, a 200-question practice bank, a bulk Firestore seeder, protected answer keys, a server-side scoring function, Firestore Rules, dashboard/history logic and tests.

**The production site has not been changed.** No authenticated Firebase Admin access, service-account credential or matching `gla-examprep` GitHub repository was available during this work, so it was not possible to write to the production database, deploy Hosting/Functions/Rules, or run a signed-in browser test. The repair kit contains the implementation and exact deployment steps rather than a false claim that the live app is already fixed.

## Findings from the deployed application

| Area | Observed behavior | Root cause / impact |
|---|---|---|
| Subject quiz coverage | Java uses five hardcoded questions; the other subject cards report “coming soon”. | The student quiz script selects a local Java array and does not load the subject's Firestore quizzes. |
| Admin/student integration | The deployed admin code reads/writes `subjects` and `quizzes`. | The student quiz code never queries those collections, so admin-added quizzes are not used in the student flow. |
| Results | Score and percentage are calculated in browser memory. | There is no server-scored attempt record or persisted result history in the student quiz script. |
| User profiles | Authentication state updates the signed-in UI, but the inspected auth handler does not create/update a matching student profile document on sign-up/sign-in. | Profile-based dashboard and progress data have no consistent profile write path. |
| Security Rules | Actual production Firestore Rules were not present in the accessible source files. | The admin check in JavaScript alone does not prove that database writes are protected. |
| Source sync | The saved Library HTML/auth copies are older than the deployed page and auth module. | A direct patch against those snapshots could overwrite live admin functionality or miss current markup. |
| GitHub source | The connected GitHub account's accessible repositories did not include a `gla-examprep` source repo. | There was no matching repository in which to commit or deploy changes. |

## Repair implementation included

### Student experience
- Email/password registration and sign-in, plus Google sign-in and sign-out.
- Creates/updates `users/{uid}` with UID, email, display name and photo URL.
- Loads subjects and quiz metadata from Firestore.
- Topic and difficulty filters are applied to actual question metadata.
- Previous/next navigation, numbered question navigator, answer changes and optional timer.
- Saves an in-progress draft under `users/{uid}/drafts/{quizId}` and restores it after refresh/sign-in.
- Shows answer review and explanations after the attempt is submitted.

### Results and tracking
- Uses `submitQuizAttempt` callable Cloud Function.
- Computes correct, incorrect, unanswered, attempted, accuracy and percentage on the server.
- Saves attempts under `users/{uid}/attempts/{attemptId}`.
- Builds total quiz count, attempted questions, correct answers, accuracy, subject-wise performance and recent attempts from saved records.

### Question-bank and answer security
- Student-readable `questions` documents contain only question text, topic, difficulty and four options.
- `answerKeys` documents contain the correct option and explanation; client rules deny student reads.
- Students cannot directly create, update or delete attempt documents.
- The callable function checks that submitted question IDs belong to the selected quiz, validates answer indexes and scores using the protected keys.
- Admin access remains based on the existing `admins/{uid}` document convention with `role: "admin"`; client rules prevent users from granting themselves admin access.

### Admin
- Keeps add-subject and add-quiz workflows.
- Validates four unique options, answer index and explanation before writing a question.
- Writes public questions and private answer keys separately.
- Lists subjects, quizzes and registered profiles.
- Uses archive/restore instead of destructive deletion for subjects and quizzes.
- Seeder migrates existing embedded-answer quizzes only when the old question data has four options, a valid answer index and an explanation. Incompatible legacy records are left untouched and reported rather than silently inventing missing explanations.

## Practice bank

**200 questions · 13 subject areas · 73 Easy · 100 Medium · 27 Hard**

| Subject | Count |
|---|---:|
| Data Structures and Algorithms | 20 |
| Operating Systems | 20 |
| Computer Networks | 20 |
| Database Management Systems | 16 |
| Discrete Mathematics | 16 |
| Object-Oriented Programming | 14 |
| Java Programming | 14 |
| Python Programming | 14 |
| Computer Organization | 14 |
| Software Engineering | 14 |
| Web Development | 14 |
| Mathematics and Aptitude | 14 |
| General Computer Science | 10 |
| **Total** | **200** |

Each question has four unique options, one zero-based correct-option index, an explanation, subject/topic tags and a difficulty. The bank is identified as **generated practice, not official GLA University PYQs**.

The Operating Systems selection follows the supplied exam notes: kernel, critical section, file system and allocation, file access/permissions, Belady's Anomaly, TLB, disk scheduling, deadlocks, memory management and page replacement. The Computer Networks selection follows the supplied BCSC 0008 notes/PYQ analysis, including IP addressing/subnetting/CIDR, TCP/UDP, DNS, FTP, IPv4/IPv6, routing, ALOHA/CSMA, CRC and transmission media. Remaining subjects use standard introductory computer-science material because a subject-specific syllabus/PYQ set was not available for each one.

## Tests run locally

| Check | Result |
|---|---|
| 200-question count | PASS |
| 13-subject distribution | PASS |
| Duplicate prompt check | PASS |
| Four unique options per question | PASS |
| Correct answer index and explanation check | PASS |
| JavaScript syntax checks | PASS |
| Static HTML ID references | PASS |
| Firestore config / Node runtime structure | PASS |
| Server-scoring helper tests | PASS |
| Question-selection authorization helper tests | PASS |
| Seeder `--dry-run` validation | PASS — no Firebase connection or writes |

The local test suite contains five passing tests. JavaScript syntax and static structure checks pass. The package was not installed against a Firebase Emulator and the external Firebase Admin dependencies were not installed in this environment, so production integration has not been exercised.

## Remaining production steps

1. Back up existing Firestore data and the currently deployed Hosting assets.
2. Enable Email/Password and Google providers and verify the Hosting domain is authorized.
3. Add the administrator's UID to `admins/{uid}` with `role: "admin"`.
4. Install Cloud Functions dependencies and run `scripts/seed-firestore.mjs --dry-run`.
5. Run `scripts/seed-firestore.mjs` with a trusted service-account credential stored outside the repository.
6. Deploy Firestore Rules, the callable Cloud Function and Hosting using the Firebase CLI.
7. Test with separate student/admin accounts, including refresh/resume, cross-device login, attempt history, answer-key denial and attempts-write denial.
8. Check browser console/network logs and responsive behavior on desktop, Android Chrome and iPhone Safari.

Cloud Functions deployment requires the Firebase Blaze plan; configure budget alerts before deployment. The Functions runtime is set to Node.js 22.

## Completion boundary

**Completed here:** source inspection, root-cause analysis, repair implementation, 200-question authoring, security/data model design, seeding script, Firestore Rules, and local tests.

**Not completed here:** production Firestore writes, production Rules deployment, Cloud Function deployment, Hosting deployment, signed-in Firebase authentication tests, live cross-device sync tests, and physical-device responsiveness tests.

The live website should only be described as repaired after the deployment and production verification checklist above is complete.
