import {
  GoogleAuthProvider, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signInWithPopup, signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
  addDoc, collection, deleteDoc, doc, getDoc, getDocs, orderBy,
  query, serverTimestamp, setDoc, updateDoc, where, writeBatch
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-functions.js";
import { auth, db, functions } from "./firebase.js";

const $ = (id) => document.getElementById(id);
const subjectIcons = {
  "Data Structures and Algorithms":"🧩","Operating Systems":"💻","Computer Networks":"🌐",
  "Database Management Systems":"🗄️","Object-Oriented Programming":"🧱",
  "Java Programming":"☕","Python Programming":"🐍","Discrete Mathematics":"📐",
  "Computer Organization":"🖥️","Software Engineering":"🛠️","Web Development":"🌍",
  "Mathematics and Aptitude":"📊","General Computer Science":"🎓"
};

let currentUser = null;
let allSubjects = [];
let currentSubject = null;
let availableQuizzes = [];
let activeQuiz = null;
let activeQuestions = [];
let selectedAnswers = {};
let questionIndex = 0;
let remainingSeconds = 0;
let timerId = null;
let isSubmitting = false;
let attemptsCache = [];
let resultViewedFromHistory = false;

function setStatus(id, message, type = "") {
  const el = $(id);
  if (!el) return;
  el.textContent = message || "";
  el.className = `status-message${type ? ` ${type}` : ""}`;
}
function show(id, visible = true) {
  const el = $(id);
  if (el) el.hidden = !visible;
}
function safeTimestamp(value) {
  if (!value) return 0;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (typeof value.seconds === "number") return value.seconds * 1000;
  return 0;
}
function formatDate(value) {
  const ms = safeTimestamp(value);
  return ms ? new Date(ms).toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric"}) : "Date unavailable";
}
function formatTime(seconds) {
  const mins = Math.floor(Math.max(0,seconds)/60).toString().padStart(2,"0");
  const secs = (Math.max(0,seconds)%60).toString().padStart(2,"0");
  return `${mins}:${secs}`;
}
function createEmptyState(message) {
  const p = document.createElement("p");
  p.className = "empty-state";
  p.textContent = message;
  return p;
}
function stopTimer() {
  if (timerId) window.clearInterval(timerId);
  timerId = null;
}
function friendlyError(error) {
  const messages = {
    "auth/invalid-email":"Please enter a valid email address.",
    "auth/invalid-credential":"Email or password is incorrect.",
    "auth/email-already-in-use":"This email is already registered. Try signing in.",
    "auth/weak-password":"Choose a password with at least 6 characters.",
    "auth/popup-closed-by-user":"Google sign-in was cancelled.",
    "auth/popup-blocked":"Allow popups and try again.",
    "auth/unauthorized-domain":"This domain is not authorized in Firebase Authentication.",
    "permission-denied":"Firebase denied this operation. Check the deployed Firestore Rules and account permissions.",
    "functions/unauthenticated":"Please sign in again before submitting the quiz.",
    "functions/not-found":"The quiz or one of its questions is no longer available."
  };
  return messages[error?.code] || error?.message || "Something went wrong. Please try again.";
}
function slug(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
}
function makeButton(label, className, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = label;
  button.addEventListener("click", onClick);
  return button;
}
function saveProfile(user) {
  const ref = doc(db,"users",user.uid);
  return getDoc(ref).then((snapshot) => {
    const previous = snapshot.exists() ? snapshot.data() : {};
    return setDoc(ref,{
      uid:user.uid,
      email:user.email || "",
      displayName:user.displayName || previous.displayName || (user.email || "Student").split("@")[0],
      photoURL:user.photoURL || previous.photoURL || "",
      createdAt:previous.createdAt || serverTimestamp(),
      updatedAt:serverTimestamp()
    },{merge:true});
  });
}

// -------------------- Authentication --------------------
$("loginForm").addEventListener("submit",async(event)=>{
  event.preventDefault();
  setStatus("authMessage","Signing in…");
  try{
    await signInWithEmailAndPassword(auth,$("authEmail").value.trim(),$("authPassword").value);
    setStatus("authMessage","Signed in successfully.","success");
  }catch(error){setStatus("authMessage",friendlyError(error),"error");}
});
$("signupBtn").addEventListener("click",async()=>{
  const email=$("authEmail").value.trim();
  const password=$("authPassword").value;
  if(!email || !password){setStatus("authMessage","Enter an email address and password first.","error");return;}
  if(password.length<6){setStatus("authMessage","Password must contain at least 6 characters.","error");return;}
  setStatus("authMessage","Creating your account…");
  try{
    await createUserWithEmailAndPassword(auth,email,password);
    setStatus("authMessage","Account created successfully.","success");
  }catch(error){setStatus("authMessage",friendlyError(error),"error");}
});
$("googleLoginBtn").addEventListener("click",async()=>{
  setStatus("authMessage","Opening Google sign-in…");
  try{
    await signInWithPopup(auth,new GoogleAuthProvider());
    setStatus("authMessage","Google sign-in successful.","success");
  }catch(error){setStatus("authMessage",friendlyError(error),"error");}
});
$("logoutBtn").addEventListener("click",async()=>{
  try{stopTimer();await signOut(auth);}catch(error){setStatus("authMessage",friendlyError(error),"error");}
});
onAuthStateChanged(auth,async(user)=>{
  currentUser=user;
  stopTimer();
  if(!user){
    show("authSection",true);show("userSection",false);show("dashboard",false);show("adminPanel",false);
    show("dashboardNav",false);show("adminNavLink",false);
    await loadSubjects();
    return;
  }
  show("authSection",false);show("userSection",true);show("dashboard",true);show("dashboardNav",true);
  $("welcomeTitle").textContent=`Welcome back, ${(user.displayName || user.email || "Student").split(" ")[0]}!`;
  $("userEmail").textContent=user.email || "Signed in with Google";
  try{
    await saveProfile(user);
  }catch(error){setStatus("subjectStatus",`Profile sync: ${friendlyError(error)}`,"error");}
  await Promise.all([loadSubjects(),loadDashboard(),checkAdmin(user)]);
});

// -------------------- Subjects and quiz catalogue --------------------
async function loadSubjects(){
  const grid=$("subjectGrid");
  grid.replaceChildren(createEmptyState("Loading subjects from Firebase…"));
  try{
    const snapshot=await getDocs(collection(db,"subjects"));
    allSubjects=snapshot.docs.map(d=>({id:d.id,...d.data()}))
      .filter(s=>s.isActive!==false)
      .sort((a,b)=>String(a.name||"").localeCompare(String(b.name||"")));
    renderSubjects();
    populateAdminSubjectSelect();
    if(!allSubjects.length) setStatus("subjectStatus","No subjects are available yet. An administrator must seed the practice bank.");
    else setStatus("subjectStatus",`${allSubjects.length} subjects loaded from Firestore.`,"success");
  }catch(error){
    grid.replaceChildren(createEmptyState(friendlyError(error)));
    setStatus("subjectStatus",friendlyError(error),"error");
  }
}
function renderSubjects(){
  const grid=$("subjectGrid");
  grid.replaceChildren();
  const term=$("searchInput").value.trim().toLowerCase();
  const matches=allSubjects.filter(s=>`${s.name||""} ${s.description||""}`.toLowerCase().includes(term));
  if(!matches.length){grid.append(createEmptyState("No matching subjects found."));return;}
  matches.forEach(subject=>{
    const button=document.createElement("button");
    button.type="button";button.className="subject-card";
    const icon=document.createElement("span");icon.className="subject-icon";icon.textContent=subject.icon||subjectIcons[subject.name]||"📘";
    const name=document.createElement("strong");name.textContent=subject.name||"Untitled subject";
    const description=document.createElement("span");description.textContent=subject.description||"Explore practice quizzes and topics.";
    button.append(icon,name,description);
    button.addEventListener("click",()=>openSubject(subject));
    grid.append(button);
  });
}
$("searchInput").addEventListener("input",renderSubjects);
$("catalogBackButton").addEventListener("click",()=>{
  show("quizCatalog",false);show("quizSection",false);show("resultSection",false);
  document.getElementById("subjects").scrollIntoView({behavior:"smooth"});
});
async function openSubject(subject){
  currentSubject=subject;
  show("quizSection",false);show("resultSection",false);show("quizCatalog",true);
  $("catalogTitle").textContent=subject.name||"Subject quizzes";
  $("catalogDescription").textContent=subject.description||"Choose a topic and difficulty to practise.";
  $("quizGrid").replaceChildren(createEmptyState("Loading available quizzes…"));
  $("topicFilter").value="";$("difficultyFilter").value="";
  setStatus("quizCatalogStatus","");
  try{
    const snapshot=await getDocs(query(collection(db,"quizzes"),where("subjectId","==",subject.id)));
    const sourceQuizzes=snapshot.docs.map(d=>({id:d.id,...d.data()}))
      .filter(q=>q.isActive!==false&&Array.isArray(q.questionIds)&&q.questionIds.length>0);
    availableQuizzes=[];

    for(const sourceQuiz of sourceQuizzes){
      const questionSnapshots=await Promise.all(sourceQuiz.questionIds.map(id=>getDoc(doc(db,"questions",id))));
      const records=questionSnapshots.filter(s=>s.exists()).map(s=>({id:s.id,...s.data()}));
      if(!records.length)continue;
      const base={
        id:sourceQuiz.id,parentQuizId:sourceQuiz.id,questionRecords:records,
        durationSeconds:Number(sourceQuiz.durationSeconds)||0,
        subjectName:sourceQuiz.subjectName||subject.name,
        sourceLabel:sourceQuiz.sourceLabel||"Practice"
      };

      if(sourceQuiz.topic==="All topics"||sourceQuiz.difficulty==="Mixed"){
        availableQuizzes.push({
          ...base,topic:"All topics",difficulty:"Mixed",
          title:sourceQuiz.title||`${subject.name} — Complete Practice Bank`,
          questionIds:records.map(q=>q.id),draftId:`${sourceQuiz.id}-all`
        });
        const topicGroups=new Map();
        records.forEach(q=>{
          const key=q.topic||"General";
          if(!topicGroups.has(key))topicGroups.set(key,[]);
          topicGroups.get(key).push(q);
        });
        for(const [topic,topicQuestions] of topicGroups.entries()){
          availableQuizzes.push({
            ...base,topic,difficulty:"Mixed",title:`${topic} — Topic Practice`,
            questionIds:topicQuestions.map(q=>q.id),draftId:`${sourceQuiz.id}-${slug(topic)}`
          });
        }
      }else{
        availableQuizzes.push({
          ...base,topic:sourceQuiz.topic||"General",
          difficulty:sourceQuiz.difficulty||"Mixed",
          title:sourceQuiz.title||`${sourceQuiz.topic||"Practice"} — ${sourceQuiz.difficulty||"Mixed"}`,
          questionIds:records.map(q=>q.id),draftId:sourceQuiz.id
        });
      }
    }
    populateTopicFilter();
    renderQuizCards();
    if(!availableQuizzes.length){
      setStatus("quizCatalogStatus","No compatible quizzes are available for this subject. Ask an administrator to run the Firestore question-bank seeder.");
    }
  }catch(error){
    $("quizGrid").replaceChildren(createEmptyState(friendlyError(error)));
    setStatus("quizCatalogStatus",friendlyError(error),"error");
  }
}
function populateTopicFilter(){
  const select=$("topicFilter");
  select.replaceChildren(new Option("All topics",""));
  [...new Set(availableQuizzes.map(q=>q.topic).filter(t=>t&&t!=="All topics"))]
    .sort().forEach(topic=>select.add(new Option(topic,topic)));
}
$("topicFilter").addEventListener("change",renderQuizCards);
$("difficultyFilter").addEventListener("change",renderQuizCards);
function renderQuizCards(){
  const grid=$("quizGrid");grid.replaceChildren();
  const topic=$("topicFilter").value,difficulty=$("difficultyFilter").value;
  const cards=[];
  availableQuizzes
    .filter(q=>!topic||q.topic===topic)
    .forEach(quiz=>{
      const filteredQuestions=(quiz.questionRecords||[]).filter(q=>!difficulty||q.difficulty===difficulty);
      if(!filteredQuestions.length)return;
      const questionIds=filteredQuestions.map(q=>q.id);
      const difficultyLabel=difficulty||(
        new Set(filteredQuestions.map(q=>q.difficulty)).size===1
          ? filteredQuestions[0].difficulty : "Mixed"
      );
      const title=quiz.topic==="All topics"
        ? (difficulty?`${difficulty} — ${currentSubject?.name||"Subject"} Practice`:`Complete ${currentSubject?.name||"Subject"} Practice`)
        : (difficulty?`${quiz.topic} — ${difficulty} Practice`:`${quiz.topic} — Topic Practice`);
      cards.push({
        ...quiz,questionIds,difficulty:difficultyLabel,title,
        draftId:`${quiz.parentQuizId}-${slug(quiz.topic)}-${slug(difficulty||"all-levels")}`,
        durationSeconds:filteredQuestions.length>=5
          ? Math.min(1800,Math.max(300,filteredQuestions.length*45)) : 0
      });
    });
  if(!cards.length){grid.append(createEmptyState("No questions match these topic and difficulty filters."));return;}
  cards.forEach(quiz=>{
    const button=document.createElement("button");button.type="button";button.className="quiz-card";
    const title=document.createElement("h3");title.textContent=quiz.title||quiz.topic||"Practice quiz";
    const detail=document.createElement("p");detail.textContent=`${quiz.topic||"General"} · ${quiz.questionIds.length} questions`;
    const row=document.createElement("div");row.className="chip-row";
    const chip=document.createElement("span");chip.className=`chip ${slug(quiz.difficulty)}`;chip.textContent=quiz.difficulty||"Mixed";
    const source=document.createElement("span");source.className="chip";source.textContent="Practice";
    row.append(chip,source);button.append(title,detail,row);
    button.addEventListener("click",()=>startQuiz(quiz));
    grid.append(button);
  });
}

// -------------------- Quiz player and resumable drafts --------------------
async function startQuiz(quiz){
  if(!currentUser){
    setStatus("authMessage","Sign in to start a quiz and save your progress.","error");
    $("authSection").scrollIntoView({behavior:"smooth"});
    return;
  }
  try{
    isSubmitting=false;
    $("submitQuizButton").disabled=false;
    $("submitQuizButton").textContent="Submit quiz";
    activeQuiz={...quiz,parentQuizId:quiz.parentQuizId||quiz.id,draftId:quiz.draftId||quiz.id};
    const ids=Array.isArray(activeQuiz.questionIds)?activeQuiz.questionIds:[];
    if(!ids.length) throw new Error("This quiz does not contain any questions.");
    const snapshots=await Promise.all(ids.map(id=>getDoc(doc(db,"questions",id))));
    activeQuestions=snapshots.filter(s=>s.exists()).map(s=>({id:s.id,...s.data()}));
    if(activeQuestions.length!==ids.length) throw new Error("Some questions are missing from the question bank. Ask an administrator to reseed this quiz.");
    selectedAnswers={};questionIndex=0;remainingSeconds=Number(quiz.durationSeconds)||0;
    const draftRef=doc(db,"users",currentUser.uid,"drafts",activeQuiz.draftId);
    const draftSnap=await getDoc(draftRef);
    if(draftSnap.exists()){
      const draft=draftSnap.data();
      const allowed=new Set(ids);
      selectedAnswers=Object.fromEntries(Object.entries(draft.answers||{}).filter(([id,index])=>allowed.has(id)&&Number.isInteger(index)&&index>=0&&index<4));
      questionIndex=Math.min(Math.max(0,Number(draft.currentIndex)||0),activeQuestions.length-1);
      if(remainingSeconds>0 && Number.isFinite(draft.remainingSeconds)){
        const elapsed=Math.max(0,Math.floor((Date.now()-safeTimestamp(draft.updatedAt))/1000));
        remainingSeconds=Math.max(0,draft.remainingSeconds-elapsed);
      }
    }
    show("quizCatalog",false);show("resultSection",false);show("quizSection",true);
    $("quizTitle").textContent=activeQuiz.title||activeQuiz.topic||"Practice quiz";
    $("quizMeta").textContent=`${currentSubject?.name||activeQuiz.subjectName||""} · ${activeQuiz.topic||"General"} · ${activeQuiz.difficulty||"Mixed"}`;
    const isTimed=Number(activeQuiz.durationSeconds)>0;
    show("timerCard",isTimed);
    renderQuestion();
    if(isTimed){
      if(remainingSeconds<=0){await submitQuiz(true);return;}
      $("quizTimer").textContent=formatTime(remainingSeconds);
      timerId=window.setInterval(async()=>{
        remainingSeconds=Math.max(0,remainingSeconds-1);
        $("quizTimer").textContent=formatTime(remainingSeconds);
        if(remainingSeconds===0){stopTimer();await submitQuiz(true);}
      },1000);
    }
    $("quizSection").scrollIntoView({behavior:"smooth"});
  }catch(error){
    setStatus("quizCatalogStatus",friendlyError(error),"error");
    show("quizCatalog",true);show("quizSection",false);
  }
}
function renderQuestion(){
  const question=activeQuestions[questionIndex];
  if(!question)return;
  $("questionPosition").textContent=`QUESTION ${questionIndex+1} OF ${activeQuestions.length}`;
  $("questionText").textContent=question.question||"Question text unavailable";
  $("quizProgressBar").style.width=`${((questionIndex+1)/activeQuestions.length)*100}%`;
  $("answeredCount").textContent=`${Object.keys(selectedAnswers).length} answered`;
  const options=$("answerOptions");options.replaceChildren();
  (question.options||[]).forEach((option,index)=>{
    const button=document.createElement("button");
    button.type="button";button.className=`answer-option${selectedAnswers[question.id]===index?" selected":""}`;
    button.setAttribute("aria-pressed",String(selectedAnswers[question.id]===index));
    const letter=document.createElement("span");letter.className="option-letter";letter.textContent=String.fromCharCode(65+index);
    const text=document.createElement("span");text.textContent=option;
    button.append(letter,text);
    button.addEventListener("click",()=>{
      selectedAnswers[question.id]=index;
      renderQuestion();
      persistDraft();
    });
    options.append(button);
  });
  $("previousButton").disabled=questionIndex===0;
  $("nextButton").textContent=questionIndex===activeQuestions.length-1?"Last question":"Next";
  const nav=$("questionNav");nav.replaceChildren();
  activeQuestions.forEach((q,index)=>{
    const b=makeButton(String(index+1),`nav-question${index===questionIndex?" current":""}${selectedAnswers[q.id]!==undefined?" answered":""}`,()=>{
      questionIndex=index;renderQuestion();persistDraft();
    });
    b.setAttribute("aria-label",`Go to question ${index+1}`);
    nav.append(b);
  });
  $("questionFeedback").textContent="";
}
function persistDraft(){
  if(!currentUser||!activeQuiz)return;
  const ref=doc(db,"users",currentUser.uid,"drafts",activeQuiz.draftId);
  setDoc(ref,{
    quizId:activeQuiz.parentQuizId,answers:selectedAnswers,currentIndex:questionIndex,
    remainingSeconds:remainingSeconds,updatedAt:serverTimestamp()
  },{merge:true}).catch(error=>setStatus("questionFeedback",`Draft could not be saved: ${friendlyError(error)}`,"error"));
}
$("previousButton").addEventListener("click",()=>{if(questionIndex>0){questionIndex--;renderQuestion();persistDraft();}});
$("nextButton").addEventListener("click",()=>{if(questionIndex<activeQuestions.length-1){questionIndex++;renderQuestion();persistDraft();}});
$("submitQuizButton").addEventListener("click",()=>submitQuiz(false));

async function submitQuiz(timeExpired){
  if(!currentUser||!activeQuiz||isSubmitting)return;
  const answered=Object.keys(selectedAnswers).length;
  const missing=activeQuestions.length-answered;
  if(!timeExpired&&missing>0&&!window.confirm(`You have ${missing} unanswered question(s). Submit anyway?`))return;
  isSubmitting=true;stopTimer();
  $("submitQuizButton").disabled=true;
  $("submitQuizButton").textContent="Submitting…";
  try{
    const submit= httpsCallable(functions,"submitQuizAttempt");
    const response=await submit({quizId:activeQuiz.parentQuizId,questionIds:activeQuiz.questionIds,answers:selectedAnswers});
    const result=response.data;
    await deleteDoc(doc(db,"users",currentUser.uid,"drafts",activeQuiz.draftId)).catch(()=>{});
    showResult(result,timeExpired);
    await loadDashboard();
  }catch(error){
    setStatus("questionFeedback",`Submission failed. Your answers remain saved as a draft. ${friendlyError(error)}`,"error");
    isSubmitting=false;
    $("submitQuizButton").disabled=false;
    $("submitQuizButton").textContent="Retry submission";
    if(remainingSeconds>0){
      timerId=window.setInterval(async()=>{remainingSeconds=Math.max(0,remainingSeconds-1);$("quizTimer").textContent=formatTime(remainingSeconds);if(remainingSeconds===0){stopTimer();await submitQuiz(true);}},1000);
    }
  }
}
function showResult(result,timeExpired=false){
  isSubmitting=false;stopTimer();resultViewedFromHistory=false;
  show("quizSection",false);show("resultSection",true);
  $("resultTitle").textContent=result.quizTitle||activeQuiz?.title||"Quiz result";
  $("resultSubtitle").textContent=`${result.subjectName||currentSubject?.name||""} · ${timeExpired?"Time expired · ":""}Saved to your account`;
  const stats=$("resultStats");stats.replaceChildren();
  [
    ["Score",`${result.correct||0}/${result.totalQuestions||0}`],
    ["Accuracy",`${result.accuracy??0}%`],
    ["Incorrect",result.incorrect??0],
    ["Unanswered",result.unanswered??0]
  ].forEach(([label,value])=>{
    const card=document.createElement("div");card.className="result-stat";
    const strong=document.createElement("strong");strong.textContent=value;
    const span=document.createElement("span");span.textContent=label;card.append(strong,span);stats.append(card);
  });
  renderAnswerReview(result.details||[]);
  show("resultSection",true);
  $("resultSection").scrollIntoView({behavior:"smooth"});
}
function renderAnswerReview(details){
  const container=$("answerReview");container.replaceChildren();
  details.forEach((item,index)=>{
    const selected=item.selectedIndex;
    const correct=selected===item.correctIndex;
    const card=document.createElement("article");card.className=`review-card ${correct?"correct":"incorrect"}`;
    const title=document.createElement("h4");title.textContent=`${index+1}. ${item.question||"Question"}`;
    const your=document.createElement("p");your.textContent=`Your answer: ${selected===null||selected===undefined?"Not answered":item.options?.[selected]??"Invalid selection"}`;
    const right=document.createElement("p");right.textContent=`Correct answer: ${item.options?.[item.correctIndex]??"Unavailable"}`;
    const explanation=document.createElement("p");explanation.className="review-explanation";explanation.textContent=`Explanation: ${item.explanation||"No explanation provided."}`;
    card.append(title,your,right,explanation);container.append(card);
  });
  if(!details.length)container.append(createEmptyState("Answer review is unavailable for this attempt."));
}
$("backToQuizzesButton").addEventListener("click",()=>{
  show("resultSection",false);
  if(resultViewedFromHistory){
    show("dashboard",Boolean(currentUser));
    $("dashboard").scrollIntoView({behavior:"smooth"});
  }else if(currentSubject){
    openSubject(currentSubject);
  }else{
    show("dashboard",Boolean(currentUser));
    $("subjects").scrollIntoView({behavior:"smooth"});
  }
});
$("dashboardButton").addEventListener("click",()=>{
  show("resultSection",false);show("dashboard",Boolean(currentUser));
  $("dashboard").scrollIntoView({behavior:"smooth"});
});

// -------------------- Dashboard from stored attempts --------------------
async function loadDashboard(){
  if(!currentUser)return;
  const history=$("recentAttempts"),performance=$("subjectPerformance");
  history.replaceChildren(createEmptyState("Loading attempts…"));
  try{
    const snap=await getDocs(query(collection(db,"users",currentUser.uid,"attempts"),orderBy("completedAt","desc")));
    attemptsCache=snap.docs.map(d=>({id:d.id,...d.data()}));
    renderDashboardStats(attemptsCache);
    renderSubjectPerformance(attemptsCache);
    renderRecentAttempts(attemptsCache);
  }catch(error){
    history.replaceChildren(createEmptyState(friendlyError(error)));
    performance.replaceChildren(createEmptyState("Performance data could not be loaded."));
  }
}
function renderDashboardStats(attempts){
  const attempted=attempts.reduce((sum,a)=>sum+(a.attempted||0),0);
  const correct=attempts.reduce((sum,a)=>sum+(a.correct||0),0);
  const incorrect=attempts.reduce((sum,a)=>sum+(a.incorrect||0),0);
  const accuracy=attempted?Math.round(correct/attempted*100):0;
  const averageScore=attempts.length
    ?Math.round(attempts.reduce((sum,a)=>sum+(a.percentage||0),0)/attempts.length):0;
  let trend="—";
  if(attempts.length>=4){
    const recent=attempts.slice(0,3);
    const previous=attempts.slice(3,6);
    if(previous.length){
      const recentAvg=recent.reduce((sum,a)=>sum+(a.percentage||0),0)/recent.length;
      const previousAvg=previous.reduce((sum,a)=>sum+(a.percentage||0),0)/previous.length;
      const delta=Math.round(recentAvg-previousAvg);
      trend=`${delta>0?"+":""}${delta} pts`;
    }
  }
  $("statQuizzes").textContent=attempts.length;
  $("statQuestions").textContent=attempted;
  $("statCorrect").textContent=correct;
  $("statIncorrect").textContent=incorrect;
  $("statAverageScore").textContent=`${averageScore}%`;
  $("statAccuracy").textContent=`${accuracy}%`;
  $("statTrend").textContent=trend;
}
function renderSubjectPerformance(attempts){
  const groups=new Map();
  attempts.forEach(a=>{
    const key=a.subjectName||"Other";
    const old=groups.get(key)||{total:0,correct:0};
    old.total+=a.attempted||0;old.correct+=a.correct||0;groups.set(key,old);
  });
  const box=$("subjectPerformance");box.replaceChildren();
  const rows=[...groups.entries()].sort((a,b)=>(b[1].correct/(b[1].total||1))-(a[1].correct/(a[1].total||1)));
  if(!rows.length){box.append(createEmptyState("Complete a quiz to see your progress here."));return;}
  rows.forEach(([name,data])=>{
    const row=document.createElement("div");row.className="performance-row";
    const label=document.createElement("strong");label.textContent=name;
    const track=document.createElement("div");track.className="bar-track";
    const fill=document.createElement("div");fill.className="bar-fill";fill.style.width=`${data.total?data.correct/data.total*100:0}%`;track.append(fill);
    const pct=document.createElement("span");pct.textContent=`${data.total?Math.round(data.correct/data.total*100):0}%`;
    row.append(label,track,pct);box.append(row);
  });
}
function renderRecentAttempts(attempts){
  const list=$("recentAttempts");list.replaceChildren();
  if(!attempts.length){list.append(createEmptyState("No attempts saved yet."));return;}
  attempts.slice(0,8).forEach(attempt=>{
    const button=document.createElement("button");button.type="button";button.className="attempt-item";
    const left=document.createElement("span");const title=document.createElement("b");title.textContent=attempt.quizTitle||"Practice quiz";
    const meta=document.createElement("small");meta.textContent=`${attempt.subjectName||"Subject"} · ${formatDate(attempt.completedAt)}`;
    left.append(title,meta);
    const score=document.createElement("span");score.className="attempt-score";score.textContent=`${attempt.percentage??0}%`;
    button.append(left,score);
    button.addEventListener("click",()=>showStoredAttempt(attempt));
    list.append(button);
  });
}
function showStoredAttempt(attempt){
  resultViewedFromHistory=true;
  activeQuiz={title:attempt.quizTitle,topic:attempt.topic};
  show("dashboard",false);show("quizCatalog",false);show("resultSection",true);
  $("resultTitle").textContent=attempt.quizTitle||"Previous attempt";
  $("resultSubtitle").textContent=`${attempt.subjectName||""} · ${formatDate(attempt.completedAt)} · Previously saved result`;
  const stats=$("resultStats");stats.replaceChildren();
  [["Score",`${attempt.correct||0}/${attempt.totalQuestions||0}`],["Accuracy",`${attempt.accuracy??0}%`],["Incorrect",attempt.incorrect??0],["Unanswered",attempt.unanswered??0]].forEach(([label,value])=>{
    const card=document.createElement("div");card.className="result-stat";const strong=document.createElement("strong");strong.textContent=value;const span=document.createElement("span");span.textContent=label;card.append(strong,span);stats.append(card);
  });
  renderAnswerReview(attempt.details||[]);
  $("resultSection").scrollIntoView({behavior:"smooth"});
}

// -------------------- Admin controls --------------------
async function checkAdmin(user){
  try{
    const snapshot=await getDoc(doc(db,"admins",user.uid));
    const allowed=snapshot.exists()&&snapshot.data().role==="admin";
    show("adminPanel",allowed);show("adminNavLink",allowed);
    if(allowed)await loadAdminData();
  }catch(error){
    show("adminPanel",false);show("adminNavLink",false);
    setStatus("adminStatus",`Admin permission check failed: ${friendlyError(error)}`,"error");
  }
}
function populateAdminSubjectSelect(){
  const select=$("quizSubject");if(!select)return;
  const current=select.value;
  select.replaceChildren(new Option("Select a subject",""));
  allSubjects.forEach(s=>select.add(new Option(s.name||s.id,s.id)));
  if(allSubjects.some(s=>s.id===current))select.value=current;
}
$("addSubjectForm").addEventListener("submit",async(event)=>{
  event.preventDefault();if(!currentUser)return;
  try{
    await addDoc(collection(db,"subjects"),{
      name:$("newSubjectName").value.trim(),description:$("newSubjectDescription").value.trim(),
      createdAt:serverTimestamp(),createdByUid:currentUser.uid,isActive:true
    });
    $("addSubjectForm").reset();await loadSubjects();await loadAdminData();
    setStatus("adminStatus","Subject added.","success");
  }catch(error){setStatus("adminStatus",friendlyError(error),"error");}
});
$("addQuizForm").addEventListener("submit",async(event)=>{
  event.preventDefault();if(!currentUser)return;
  const subjectId=$("quizSubject").value;
  const subject=allSubjects.find(s=>s.id===subjectId);
  const title=$("newQuizTitle").value.trim(),topic=$("newQuizTopic").value.trim();
  const difficulty=$("newQuizDifficulty").value,duration=Math.max(0,Math.min(180,Number($("newQuizDuration").value)||0));
  let list;
  try{
    list=JSON.parse($("newQuizQuestions").value);
    if(!subject||!title||!topic||!Array.isArray(list)||!list.length||list.length>50)throw new Error("Select a subject and enter between 1 and 50 questions.");
    list.forEach((q,i)=>{
      if(!q.question||!Array.isArray(q.options)||q.options.length!==4||new Set(q.options).size!==4||
        !Number.isInteger(q.answer)||q.answer<0||q.answer>3||!q.explanation){
        throw new Error(`Question ${i+1} needs text, four unique options, a valid answer index (0–3), and an explanation.`);
      }
    });
  }catch(error){setStatus("adminStatus",`Invalid quiz data: ${error.message}`,"error");return;}
  try{
    const batch=writeBatch(db),questionIds=[];
    list.forEach(q=>{
      const qRef=doc(collection(db,"questions"));questionIds.push(qRef.id);
      batch.set(qRef,{id:qRef.id,subjectId,subjectName:subject.name,topic:q.topic||topic,difficulty:q.difficulty||difficulty,
        question:q.question,options:q.options,source:"admin-created-practice",isActive:true,createdAt:serverTimestamp(),createdByUid:currentUser.uid});
      batch.set(doc(db,"answerKeys",qRef.id),{questionId:qRef.id,answerIndex:q.answer,explanation:q.explanation,createdAt:serverTimestamp()});
    });
    const quizRef=doc(collection(db,"quizzes"));
    batch.set(quizRef,{subjectId,subjectName:subject.name,title,topic,difficulty,durationSeconds:duration*60,
      questionIds,questionCount:questionIds.length,isActive:true,sourceLabel:"Practice question bank",
      createdAt:serverTimestamp(),createdByUid:currentUser.uid});
    await batch.commit();
    $("addQuizForm").reset();populateAdminSubjectSelect();await loadAdminData();
    setStatus("adminStatus","Quiz and secured answer keys saved.","success");
  }catch(error){setStatus("adminStatus",friendlyError(error),"error");}
});
async function loadAdminData(){
  try{
    const [subjectsSnap,quizzesSnap,usersSnap]=await Promise.all([
      getDocs(collection(db,"subjects")),
      getDocs(collection(db,"quizzes")),
      getDocs(collection(db,"users"))
    ]);
    const subjectList=$("adminSubjectsList"),quizList=$("adminQuizzesList"),userList=$("adminUsersList");
    subjectList.replaceChildren();quizList.replaceChildren();userList.replaceChildren();

    subjectsSnap.docs.forEach(d=>{
      const data=d.data(),row=document.createElement("div");row.className="admin-list-item";
      const label=document.createElement("span");label.textContent=`${data.name||d.id}${data.isActive===false?" (archived)":""}`;
      const action=makeButton(data.isActive===false?"Restore":"Archive","secondary-button",async()=>{
        try{
          await updateDoc(doc(db,"subjects",d.id),{isActive:data.isActive===false,updatedAt:serverTimestamp()});
          await loadSubjects();await loadAdminData();
          setStatus("adminStatus",`Subject ${data.isActive===false?"restored":"archived"}.`,"success");
        }catch(error){setStatus("adminStatus",friendlyError(error),"error");}
      });
      row.append(label,action);subjectList.append(row);
    });

    quizzesSnap.docs.forEach(d=>{
      const data=d.data(),row=document.createElement("div");row.className="admin-list-item";
      const count=data.questionIds?.length||data.questions?.length||0;
      const label=document.createElement("span");label.textContent=`${data.title||d.id} · ${count} questions${Array.isArray(data.questionIds)?"":" · Legacy format"}`;
      const action=makeButton(data.isActive===false?"Restore":"Archive","secondary-button",async()=>{
        try{
          await updateDoc(doc(db,"quizzes",d.id),{isActive:data.isActive===false,updatedAt:serverTimestamp()});
          await loadAdminData();setStatus("adminStatus",`Quiz ${data.isActive===false?"restored":"archived"}.`,"success");
        }catch(error){setStatus("adminStatus",friendlyError(error),"error");}
      });
      row.append(label,action);quizList.append(row);
    });

    usersSnap.docs.forEach(d=>{
      const data=d.data(),row=document.createElement("div");row.className="admin-list-item";
      row.textContent=[data.displayName||data.name,data.email,data.section,data.college].filter(Boolean).join(" · ")||`Profile ${d.id}`;
      userList.append(row);
    });
    if(!subjectsSnap.size)subjectList.append(createEmptyState("No subjects yet."));
    if(!quizzesSnap.size)quizList.append(createEmptyState("No quizzes yet."));
    if(!usersSnap.size)userList.append(createEmptyState("No registered student profiles yet."));
    populateAdminSubjectSelect();
  }catch(error){setStatus("adminStatus",friendlyError(error),"error");}
}

// Footer year and first unauthenticated subject load.
$("currentYear").textContent=new Date().getFullYear();
loadSubjects();
