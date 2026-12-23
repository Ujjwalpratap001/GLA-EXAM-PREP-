# GLA ExamPrep — repair and enhancement kit

**Project:** GLA ExamPrep — Learn. Practice. Succeed.  
**Firebase project:** `gla-examprep`  
**Current production URL:** https://gla-examprep.web.app/

This package contains a revised Firebase-hosted frontend, a 200-question practice bank, a trusted quiz-scoring Cloud Function, Firestore Rules, an idempotent Firestore seeder, and local integrity/scoring tests.

> **Deployment status:** this is a prepared repair package, not a change already published to the live website. The GitHub account/repository access checked during this audit did not expose a `gla-examprep` source repository, and no Firebase Admin credential or authenticated Firebase project write access was available in this session. No live database documents or Hosting assets have been changed.

## 1. What is included

```text
public/
  index.html             Student UI, dashboard, quiz player and admin forms
  style.css              Responsive existing light/blue visual direction
  firebase.js            Firebase client initialization
  app.js                 Authentication, Firestore reads, quiz player and dashboard
data/
  question-bank.json     200 original generated practice questions
functions/
  index.js               Server-side quiz evaluation and attempt persistence
  scoring.js             Pure scoring helper
  package.json           Cloud Functions dependencies and Node runtime
scripts/
  seed-firestore.mjs     Bulk Firestore seeder (safe to re-run)
  validate-question-bank.mjs
tests/
  question-bank.test.mjs
  scoring.test.cjs
firestore.rules
firebase.json
```

### Key implementation choices

- Student-facing quiz documents contain question text and four options, but **not** the correct option.
- Correct option indexes and explanations are stored separately in `answerKeys/{questionId}`. Student clients cannot read that collection under the included rules.
- The callable `submitQuizAttempt` function reads the protected answer keys, calculates the score on the server, and creates `users/{uid}/attempts/{attemptId}`. Student clients cannot create or edit attempt documents directly.
- In-progress answers and the current question are saved in `users/{uid}/drafts/{quizId}`, so a signed-in student can resume after refresh or signing back in.
- Student profiles are created/updated under `users/{uid}` after Firebase Authentication reports a signed-in user.
- Dashboard metrics are derived from saved attempt documents, not hardcoded sample numbers.
- The seeder creates one catalog quiz per subject. The frontend builds topic cards and applies difficulty filters to the question records, so it avoids generating dozens of one-question Firestore quiz documents.
- The admin UI follows the existing `admins/{uid}` document convention and requires `role: "admin"`.

## 2. Question-bank contents

The 200 prompts are generated practice questions, **not official GLA University PYQs**. Each item has four unique options, a correct zero-based option index, a topic, a difficulty and a short explanation.

| Subject | Questions |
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

Difficulty distribution: **73 Easy, 100 Medium, 27 Hard**.

The Operating Systems questions follow the topics in the supplied OS revision notes, including the kernel, critical-section conditions, file allocation/access/protection, Belady's Anomaly, TLB, disk scheduling, deadlocks, memory management and page replacement. Computer Networks questions emphasize the supplied BCSC 0008 syllabus and four-paper PYQ analysis, particularly IP addressing/subnetting/CIDR, TCP/UDP, DNS, FTP, IPv4/IPv6, routing, ALOHA/CSMA and error detection. The remaining subjects use standard foundational computer-science concepts because no matching subject-specific syllabus was supplied for each of them.

Every source field in the JSON explicitly labels these as generated practice rather than official previous-year questions.

## 3. Local validation

Use Node.js 22. The package pins the Cloud Functions runtime to `nodejs22`.

```powershell
node scripts/validate-question-bank.mjs
npm test
```

The validator checks the full 200-item bank for unique prompts, four unique options, a valid answer index, an explanation, a valid difficulty and subject metadata. The tests check both question-bank integrity and the trusted scoring helper's correct/incorrect/unanswered calculations.

## 4. Firebase setup before deploying

1. **Back up the existing project first.** Export Firestore data or use the backup process already configured for the project. Do not replace production Hosting assets until the existing deployed files have been saved.
2. Install/update Firebase CLI and sign in:

   ```powershell
   npm install -g firebase-tools
   firebase login
   firebase projects:list
   ```

3. Select the existing project:

   ```powershell
   firebase use --add
   ```

   Choose `gla-examprep` and give it a local alias such as `default`.

4. In Firebase Console → Authentication → Sign-in method, confirm **Email/Password** and **Google** providers are enabled. In Authentication → Settings → Authorized domains, confirm `gla-examprep.web.app` is listed.

5. In Firebase Console → Authentication → Users, create/sign in with the account that should administer the site and copy its UID. In Firestore, create:
   - Collection: `admins`
   - Document ID: the administrator's exact Authentication UID
   - Field: `role` (string) = `admin`

   Do not let students create or edit documents in `admins`.

6. The question seeder requires trusted server credentials. Create/download a service-account key for the Firebase project through an authorized project administrator and store it **outside this project folder**. Never commit that file to GitHub or upload it to Hosting.

   ```powershell
   $env:GOOGLE_APPLICATION_CREDENTIALS = "C:\secure\gla-examprep-service-account.json"
   $env:FIREBASE_PROJECT_ID = "gla-examprep"
   ```

7. Install the Cloud Functions dependencies and run the non-writing preview:

   ```powershell
   npm install --prefix functions
   node scripts/seed-firestore.mjs --dry-run
   ```

8. When the preview is correct and the Firestore backup is complete, seed the question bank:

   ```powershell
   node scripts/seed-firestore.mjs
   ```

   The script reuses matching existing subject documents (for example, `Java` or `Java Programming`) and uses stable IDs for its own question, answer-key and subject-catalog quiz documents. It writes in Firestore batches of no more than 400 operations and can be run again to update the same question-bank records. It also migrates legacy admin-created quizzes only when every old question has exactly four unique options, a valid answer index and a non-empty explanation; incompatible legacy quizzes are left unchanged and reported.

9. Deploy the rules, callable function and Hosting frontend:

   ```powershell
   firebase deploy --only firestore:rules,functions,hosting
   ```

   **Important billing note:** Cloud Functions for Firebase requires the Firebase **Blaze** pricing plan. The callable scoring function will not deploy on a project that remains on Spark. Firebase documents a no-cost monthly usage tier on Blaze, but build/container storage and usage beyond free allowances can be billed. Set budget alerts and review spend controls before enabling it:
   https://firebase.google.com/docs/functions/faq-and-troubleshooting

10. After deployment, test with a normal student account and the separate admin account. Confirm that a normal account cannot read `answerKeys`, cannot write to `users/{uid}/attempts`, and can read only its own profile, drafts and attempt history.

## 5. Firestore collection layout

| Collection / path | Purpose | Client access |
|---|---|---|
| `subjects/{subjectId}` | Subject catalog | Public read; admin write |
| `quizzes/{quizId}` | Quiz metadata and question IDs | Public read; admin write |
| `questions/{questionId}` | Question text and four options | Public read; admin write |
| `answerKeys/{questionId}` | Correct option and explanation | Admin only; trusted Function uses Admin SDK |
| `users/{uid}` | Student profile | Owner read/write; admin read |
| `users/{uid}/drafts/{quizId}` | Resumable in-progress quiz | Owner read/write |
| `users/{uid}/attempts/{attemptId}` | Server-scored history | Owner read; server Function writes |

The Admin SDK used by the Cloud Function bypasses Firestore client rules. This is why the callable function validates authentication and question IDs and computes the score from the stored answer keys rather than trusting a score sent by the browser.

## 6. Audit observations and limits

The current deployed JavaScript was inspected separately from the saved older Library snapshots. The deployed student quiz script still uses a five-question hardcoded Java array; the other visible subject cards return a “coming soon” message. The student quiz code calculates the score in browser memory and does not write or retrieve saved attempts. The deployed `firebase-auth.js` does contain Firestore/admin-management code, but the student quiz script is not connected to the Firestore `quizzes` collection. The live admin logic checks `admins/{uid}` and stores quiz documents in `quizzes`.

The older Library copies are not a complete mirror of the live site: the saved HTML predates the current admin panel, and the saved authentication module is older than the deployed Firestore-enabled module. The accessible GitHub repositories did not include a `gla-examprep` repository, so this package was built as a repair implementation around the verified Firebase project configuration and live collection conventions rather than a direct commit against an original repository.

Not verified from this session:
- Real registration/sign-in/sign-out against Firebase Authentication.
- Firestore writes using the project's production permissions.
- Actual deployment of Firestore Rules or Cloud Functions.
- Browser console/network behavior on a signed-in production session.
- Mobile Safari/Chrome behavior on physical devices.
- Existing Firestore Rules, because the Rules source was not available.
- Any existing leaderboard; no student leaderboard was present in the inspected website UI.

Do not describe the production website as repaired until the package has been deployed and the manual Firebase/browser checks above have passed.
