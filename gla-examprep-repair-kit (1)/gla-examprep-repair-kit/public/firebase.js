import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { getFunctions } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-functions.js";

// Public Firebase Web App configuration already used by the deployed GLA ExamPrep site.
// This is not an Admin SDK credential. Never place a service-account JSON file in public/.
export const firebaseConfig = {
  apiKey: "AIzaSyAwLKKFNgFmwRkaiBJ94shasK7Kjd54O20",
  authDomain: "gla-examprep.firebaseapp.com",
  projectId: "gla-examprep",
  storageBucket: "gla-examprep.firebasestorage.app",
  messagingSenderId: "777338928006",
  appId: "1:777338928006:web:a5fee9de0691bf1b698a07"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const functions = getFunctions(app, "asia-south1");
