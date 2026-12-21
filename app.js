"use strict";

const STORAGE_KEY = "form-and-field-quiz-v1";
const RESULT_KEY = "form-and-field-latest-result-v1";
const SESSION_KEY = "form-and-field-supabase-session-v1";
const COLORS = ["#2e6555", "#e68a6e", "#d6ad5d", "#7895a1", "#87759d"];
const SUPABASE = window.SUPABASE_CONFIG ?? {};

function makeId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const value = Math.floor(Math.random() * 16);
    return (char === "x" ? value : (value & 0x3) | 0x8).toString(16);
  });
}

function makeQuestion(prompt = "") {
  return { id: makeId(), prompt, reverse: false };
}

function makeSection(title = "New dimension") {
  return {
    id: makeId(),
    title,
    description: "",
    min: 1,
    max: 5,
    instruction: "How strongly do you agree or disagree with the following statements?",
    responseLabels: [
      "Agree Strongly",
      "Agree a Little",
      "Neither Agree nor Disagree",
      "Disagree a Little",
      "Disagree Strongly"
    ],
    lowLabel: "Agree Strongly",
    highLabel: "Disagree Strongly",
    scoring: "average",
    questions: [makeQuestion()]
  };
}

function makeStarterQuiz() {
  const grouped = new Map();
  for (const [instruction, statement, dimension, scoring] of window.QUIZ_3D_WS.items) {
    const part = instruction.startsWith("How strongly") ? "Agreement" : "True of me";
    const key = `${part}:${dimension}`;
    if (!grouped.has(key)) {
      const section = makeSection(`${dimension} · ${part}`);
      section.dimension = dimension;
      section.part = part;
      section.instruction = instruction;
      section.description = "";
      section.scoring = "average";
      section.responseLabels = part === "Agreement"
        ? ["Agree Strongly", "Agree a Little", "Neither Agree nor Disagree", "Disagree a Little", "Disagree Strongly"]
        : ["Definitely True of Myself", "Somewhat True of Myself", "Neither True nor Not True of Myself", "Somewhat Not True of Myself", "Not True of Myself"];
      section.lowLabel = section.responseLabels[0];
      section.highLabel = section.responseLabels.at(-1);
      section.questions = [];
      grouped.set(key, section);
    }
    grouped.get(key).questions.push({ ...makeQuestion(statement), reverse: scoring === "Reverse" });
  }
  return {
    title: window.QUIZ_3D_WS.title,
    framework: "3D-WS",
    description: "A 39-statement questionnaire in two parts, with separate Cognitive, Reflective, and Affective scores for each part.",
    sections: [...grouped.values()]
  };
  return {
    title: "Your Personal Compass",
    description: "A thoughtful check-in on the patterns that shape how you think, connect, and get things done.",
    sections
  };
}

function makeAI3Quiz() {
  const grouped = new Map();
  for (const [statement, dimension, scoring] of window.QUIZ_AI_3.items) {
    if (!grouped.has(dimension)) {
      const section = makeSection(dimension);
      section.dimension = dimension;
      section.description = "";
      section.questions = [];
      grouped.set(dimension, section);
    }
    grouped.get(dimension).questions.push({
      ...makeQuestion(statement),
      reverse: scoring === "Reverse"
    });
  }
  return {
    title: window.QUIZ_AI_3.title,
    framework: "AI-3",
    publishedId: null,
    description: "A 44-statement self-reflection questionnaire with Awareness, Behavioral, Relational Orientation, and Unbiased Processing dimensions. Reverse-scored items are inverted before dimension averages are calculated.",
    sections: [...grouped.values()]
  };
}

function validQuiz(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    typeof value.title === "string" &&
    typeof value.description === "string" &&
    Array.isArray(value.sections) &&
    value.sections.length > 0 &&
    value.sections.every((section) =>
      section &&
      typeof section.title === "string" &&
      typeof section.description === "string" &&
      Number.isFinite(Number(section.min)) &&
      Number.isFinite(Number(section.max)) &&
      Number.isInteger(Number(section.min)) &&
      Number.isInteger(Number(section.max)) &&
      Number(section.min) >= 0 &&
      Number(section.max) <= 10 &&
      Number(section.max) > Number(section.min) &&
      Array.isArray(section.questions) &&
      section.questions.length > 0 &&
      section.questions.every((question) => question && typeof question.prompt === "string")
    )
  );
}

function loadQuiz() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (validQuiz(parsed)) {
        if (parsed.title === "Your Personal Compass") {
          localStorage.setItem("form-and-field-imported-questionnaire-pending", "true");
          return makeStarterQuiz();
        }
        return parsed;
      }
    }
  } catch (error) {
    console.error("Could not load the saved quiz.", error);
    showToast("The saved quiz could not be read. The starter quiz is loaded instead.");
  }
  return makeStarterQuiz();
}

let quiz = loadQuiz();
let route = { page: "editor", quiz: null, quizId: null };
let quizSession = null;
let ownerSession = loadSession();
if (localStorage.getItem("form-and-field-imported-questionnaire-pending") === "true" && ownerSession?.user?.id) {
  localStorage.removeItem(`form-and-field-published-quiz-${ownerSession.user.id}`);
  localStorage.removeItem("form-and-field-imported-questionnaire-pending");
}
let publishedQuizId = localStorage.getItem("form-and-field-published-quiz-id-v1");
let toastTimer;
let advanceTimer = null;
let authRole = "owner";

function isSupabaseConfigured() {
  return Boolean(SUPABASE.url && SUPABASE.anonKey);
}

function loadSession() {
  try {
    const saved = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
    return saved?.access_token && saved?.refresh_token ? saved : null;
  } catch (error) {
    console.error("Could not read the saved sign-in session.", error);
    return null;
  }
}

function saveSession(value) {
  ownerSession = value;
  if (value) localStorage.setItem(SESSION_KEY, JSON.stringify(value));
  else localStorage.removeItem(SESSION_KEY);
}

async function supabaseRequest(path, options = {}, canRefresh = true) {
  if (!isSupabaseConfigured()) throw new Error("Connect Supabase first using the setup steps in README.md.");
  const headers = {
    apikey: SUPABASE.anonKey,
    Authorization: `Bearer ${options.accessToken || ownerSession?.access_token || SUPABASE.anonKey}`,
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(options.prefer ? { Prefer: options.prefer } : {})
  };
  const response = await fetch(`${SUPABASE.url.replace(/\/$/, "")}${path}`, {
    method: options.method || "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  if (response.status === 401 && canRefresh && ownerSession?.refresh_token) {
    const refreshed = await fetch(`${SUPABASE.url.replace(/\/$/, "")}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: { apikey: SUPABASE.anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: ownerSession.refresh_token })
    });
    if (refreshed.ok) {
      saveSession(await refreshed.json());
      return supabaseRequest(path, options, false);
    }
    saveSession(null);
  }
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Supabase request failed (${response.status}): ${detail || response.statusText}`);
  }
  if (response.status === 204) return null;
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

async function signIn(email, password, createAccount = false, role = "owner", displayName = "") {
  const endpoint = createAccount ? "/auth/v1/signup" : "/auth/v1/token?grant_type=password";
  const response = await fetch(`${SUPABASE.url.replace(/\/$/, "")}${endpoint}`, {
    method: "POST",
    headers: { apikey: SUPABASE.anonKey, "Content-Type": "application/json" },
    body: JSON.stringify(createAccount
      ? { email, password, options: { data: { display_name: displayName } } }
      : { email, password })
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.msg || result.message || result.error_description || result.error || "Authentication failed.");
  if (!result.access_token) {
    showToast("Check your email to confirm the new account, then sign in.");
    renderAuth("", role);
    return;
  }
  saveSession(result);
  if (localStorage.getItem("form-and-field-imported-questionnaire-pending") === "true") {
    localStorage.removeItem(`form-and-field-published-quiz-${result.user.id}`);
    localStorage.removeItem("form-and-field-imported-questionnaire-pending");
  }
  publishedQuizId = localStorage.getItem(`form-and-field-published-quiz-${result.user.id}`);
  if (role === "participant") renderParticipantDashboard();
  else renderDashboard();
}

async function signOut() {
  try {
    if (ownerSession) await supabaseRequest("/auth/v1/logout", { method: "POST" });
  } finally {
    saveSession(null);
    renderAuth("", authRole);
  }
}

function encodeQuiz(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function decodeQuiz(value) {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

function getSharedQuiz() {
  const match = location.hash.match(/^#take=(.+)$/);
  if (!match) return null;
  try {
    const value = decodeQuiz(match[1]);
    return validQuiz(value) ? { quiz: value, id: null } : { quiz: null, id: match[1] };
  } catch (error) {
    return { quiz: null, id: match[1] };
  }
}

function saveQuiz() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(quiz));
    const status = document.querySelector(".local-status");
    if (status) status.innerHTML = '<span class="status-dot"></span>Saved on this device';
  } catch (error) {
    console.error("Could not save the quiz.", error);
    showToast("Could not save locally. Check your browser storage settings.");
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function showToast(message) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), 2800);
}

function shuffle(items) {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
}

function randomizeQuiz(value) {
  const copy = JSON.parse(JSON.stringify(value));
  copy.sections = shuffle(copy.sections).map((section) => ({
    ...section,
    questions: shuffle(section.questions)
  }));
  return copy;
}

function formatScore(score) {
  if (score.scoring === "sum") return String(score.value);
  return `${Number(score.value).toFixed(2)} / ${score.max}`;
}

function canonicalDimensionTitle(score) {
  const knownDimensions = ["Cognitive", "Affective", "Reflective"];
  const candidates = [score.dimension, score.title].filter(Boolean).map(String);
  for (const candidate of candidates) {
    const parts = candidate.split(/\s*[·•|–—-]\s*/);
    const dimension = parts.find((part) => knownDimensions.includes(part.trim()));
    if (dimension) return dimension.trim();
  }
  return String(score.dimension || score.title || "");
}

function consolidateDimensionScores(scores = []) {
  const grouped = new Map();
  for (const score of scores) {
    const title = canonicalDimensionTitle(score);
    if (!grouped.has(title)) {
      grouped.set(title, { title, total: 0, count: 0, min: Number(score.min) || 1, max: Number(score.max) || 5 });
    }
    const group = grouped.get(title);
    const min = Number(score.min) || group.min;
    const max = Number(score.max) || group.max;
    const count = Number(score.count) || 1;
    let value = Number(score.value);
    if (!Number.isFinite(value)) continue;
    if (score.scoring === "average" && value > max) {
      value = min + (value / 100) * (max - min);
    }
    group.total += value * count;
    group.count += count;
    group.min = Math.min(group.min, min);
    group.max = Math.max(group.max, max);
  }
  const dimensionOrder = ["Cognitive", "Affective", "Reflective"];
  return [...grouped.values()].map((group) => ({
    title: group.title,
    scoring: "average",
    value: group.count ? group.total / group.count : 0,
    min: group.min,
    max: group.max,
    count: group.count
  })).sort((left, right) => {
    const leftIndex = dimensionOrder.indexOf(left.title);
    const rightIndex = dimensionOrder.indexOf(right.title);
    return (leftIndex < 0 ? dimensionOrder.length : leftIndex) - (rightIndex < 0 ? dimensionOrder.length : rightIndex);
  });
}

function renderAuth(message = "", role = "owner") {
  authRole = role;
  route = { page: "auth", quiz: null, quizId: null };
  const ownerCopy = role === "owner"
    ? ["Owner access", "Your quiz dashboard.", "Sign in to publish quizzes and review their participant responses."]
    : ["Participant account", "Your saved profile results.", "Sign in to save quiz results and revisit them across devices."];
  document.getElementById("app").innerHTML = `
    <div class="quiz-shell">
      <div class="hero-row">
        <div><p class="eyebrow">${ownerCopy[0]}</p><h1>${ownerCopy[1]}</h1><p class="intro">${ownerCopy[2]}</p></div>
        <button class="button" data-action="back-editor">← Back to studio</button>
      </div>
      ${!isSupabaseConfigured() ? `<section class="panel setup-notice"><strong>Supabase needs configuration.</strong><p>Add your project URL and publishable anon key to <code>supabase-config.js</code>, then run <code>supabase-schema.sql</code> in your Supabase SQL Editor. See README.md for details.</p></section>` : ""}
      <section class="panel auth-panel">
        <p class="eyebrow">${role === "participant" ? "Participant sign-in" : "Dashboard sign-in"}</p>
        <form id="auth-form">
          <div class="field"><label for="owner-name">Display name <span class="muted">(required for new accounts)</span></label><input id="owner-name" class="text-input" name="display_name" type="text" autocomplete="name" maxlength="100"></div>
          <div class="field"><label for="owner-email">Email</label><input id="owner-email" class="text-input" name="email" type="email" autocomplete="email" required></div>
          <div class="field"><label for="owner-password">Password</label><input id="owner-password" class="text-input" name="password" type="password" minlength="8" autocomplete="current-password" required></div>
          <p class="auth-error" id="auth-error" aria-live="polite">${escapeHtml(message)}</p>
          <div class="auth-actions">
            <button class="button button-primary" name="auth-mode" value="signin" type="submit" ${!isSupabaseConfigured() ? "disabled" : ""}>Sign in</button>
            <button class="button" name="auth-mode" value="signup" type="submit" ${!isSupabaseConfigured() ? "disabled" : ""}>Create ${role === "participant" ? "participant" : "owner"} account</button>
          </div>
        </form>
        <p class="auth-hint">${role === "participant" ? "Participants can view only their own saved quiz results." : "Only the signed-in quiz owner can view stored owner responses."}</p>
      </section>
    </div>`;
}

async function renderParticipantDashboard(message = "") {
    if (!ownerSession) {
      renderAuth(message, "participant");
      return;
    }
    authRole = "participant";
    route = { page: "participant-results", quiz: null, quizId: null };
    document.getElementById("app").innerHTML = `
      <div class="hero-row">
        <div><p class="eyebrow">Participant workspace</p><h1>Your saved results.</h1><p class="intro">Profile results are stored under your account when you complete a published quiz while signed in.</p></div>
        <div class="hero-actions"><button class="button" data-action="sign-out">Sign out</button><button class="button button-primary" data-action="back-editor">Take another quiz</button></div>
      </div>
      <section class="panel dashboard-panel"><p class="muted">Loading your results…</p></section>`;
    try {
      const responses = await supabaseRequest(
        `/rest/v1/responses?select=id,quiz_id,created_at,scores,quizzes(title,description,definition)&participant_id=eq.${encodeURIComponent(ownerSession.user.id)}&order=created_at.desc&limit=100`
      );
      if (route.page !== "participant-results") return;
      const panel = document.querySelector(".dashboard-panel");
      if (!responses?.length) {
        panel.innerHTML = `<div class="empty-state">No saved results yet. Sign in, open a participant link, and complete a quiz.</div>`;
        return;
      }
      panel.innerHTML = responses.map((response) => {
        const title = response.quizzes?.title || "Profile quiz";
        const scoreItems = consolidateDimensionScores(response.scores || []).map((score) =>
          `<span class="score-chip">${escapeHtml(score.title)} <strong>${escapeHtml(formatScore(score))}</strong></span>`
        ).join("");
        return `<article class="saved-result">
          <div><h2>${escapeHtml(title)}</h2><p>${new Date(response.created_at).toLocaleString()}</p></div>
          <div class="response-score-list">${scoreItems}</div>
          <details class="saved-result-info">
            <summary>About this quiz and its dimensions</summary>
            ${renderQuizInformation(response.quizzes?.definition || { title, description: response.quizzes?.description || "" })}
          </details>
        </article>`;
      }).join("");
    } catch (error) {
      console.error("Could not load participant results.", error);
      const panel = document.querySelector(".dashboard-panel");
      if (panel) panel.innerHTML = `<p class="auth-error">${escapeHtml(error.message)}</p><button class="button" data-action="reload-participant-results">Try again</button>`;
    }
}

async function renderDashboard(message = "") {
  route = { page: "dashboard", quiz: null, quizId: null };
  if (!ownerSession) {
    renderAuth(message);
    return;
  }
  document.getElementById("app").innerHTML = `
    <div class="hero-row">
      <div><p class="eyebrow">Owner workspace</p><h1>Your dashboard.</h1><p class="intro">Publish a quiz to collect participant profiles, then open a quiz to review its responses.</p></div>
      <div class="hero-actions"><button class="button" data-action="sign-out">Sign out</button><button class="button button-outline" data-action="new-ai3-quiz">Create AI-3 quiz</button><button class="button" data-action="new-quiz">Create blank quiz</button><button class="button button-primary" data-action="back-editor">Edit current quiz</button></div>
    </div>
    <section class="panel dashboard-panel"><p class="muted">Loading your quizzes…</p></section>`;
  try {
    const records = await supabaseRequest("/rest/v1/quizzes?select=id,title,description,definition,created_at,updated_at&owner_id=eq." +
      encodeURIComponent(ownerSession.user.id) + "&order=updated_at.desc");
    if (route.page !== "dashboard") return;
    const items = (records || []).map((record) => `
      <article class="owned-quiz">
        <div><h2>${escapeHtml(record.title)}</h2><p>${Array.isArray(record.definition?.sections) ? record.definition.sections.length : 0} dimensions · Last updated ${new Date(record.updated_at).toLocaleDateString()}</p></div>
        <div class="owned-quiz-actions">
          <button class="button button-quiet" data-action="copy-owner-link" data-quiz-id="${escapeHtml(record.id)}">Copy participant link</button>
          <button class="button button-quiet" data-action="edit-owned-quiz" data-quiz-id="${escapeHtml(record.id)}">Edit</button>
          <button class="button button-outline" data-action="view-responses" data-quiz-id="${escapeHtml(record.id)}">View responses</button>
        </div>
      </article>`).join("");
    const panel = document.querySelector(".dashboard-panel");
    if (panel) panel.innerHTML = `${message ? `<p class="dashboard-message">${escapeHtml(message)}</p>` : ""}
      ${items || `<div class="empty-state">No quizzes published yet. Open the editor and select <strong>Publish quiz</strong> to get started.</div>`}`;
  } catch (error) {
    console.error("Could not load the owner's quizzes.", error);
    const panel = document.querySelector(".dashboard-panel");
    if (panel) panel.innerHTML = `<p class="auth-error">${escapeHtml(error.message)}</p><button class="button" data-action="reload-dashboard">Try again</button>`;
  }
}

async function publishQuiz() {
  if (!ownerSession) {
    renderAuth("Sign in or create an owner account to publish this quiz.");
    return;
  }
  if (!validQuiz(quiz) || quiz.sections.some((section) => section.questions.some((question) => !question.prompt.trim()))) {
    showToast("Add a statement to every question before publishing.");
    return;
  }
  const key = `form-and-field-published-quiz-${ownerSession.user.id}`;
  const currentId = Object.hasOwn(quiz, "publishedId")
    ? quiz.publishedId
    : localStorage.getItem(key);
  const id = currentId || makeId();
  quiz.publishedId = id;
  saveQuiz();
  await supabaseRequest(`/rest/v1/quizzes?on_conflict=id`, {
    method: "POST",
    prefer: "resolution=merge-duplicates,return=representation",
    body: {
      id,
      owner_id: ownerSession.user.id,
      title: quiz.title,
      description: quiz.description,
      definition: quiz,
      is_published: true,
      updated_at: new Date().toISOString()
    }
  });
  localStorage.setItem(key, id);
  publishedQuizId = id;
  showToast("Quiz published. Copy the participant link from the dashboard.");
  renderDashboard();
}

async function viewResponses(quizId) {
  route = { page: "responses", quiz: null, quizId };
  const app = document.getElementById("app");
  app.innerHTML = `<div class="quiz-shell"><p class="muted">Loading responses…</p></div>`;
  try {
    const responses = await supabaseRequest(`/rest/v1/responses?select=id,created_at,answers,scores,participant_id&quiz_id=eq.${encodeURIComponent(quizId)}&order=created_at.desc&limit=100`);
    const participantIds = [...new Set((responses || []).map((response) => response.participant_id).filter(Boolean))];
    let profiles = [];
    if (participantIds.length) {
      const idFilter = participantIds.map((id) => encodeURIComponent(id)).join(",");
      profiles = await supabaseRequest(`/rest/v1/profiles?select=id,display_name&id=in.(${idFilter})`);
    }
    if (route.page !== "responses" || route.quizId !== quizId) return;
    renderResponses(quizId, responses || [], profiles || []);
  } catch (error) {
    console.error("Could not load quiz responses.", error);
    app.innerHTML = `<div class="quiz-shell"><p class="auth-error">${escapeHtml(error.message)}</p><button class="button" data-action="owner-dashboard">Back to dashboard</button></div>`;
  }
}

function renderResponses(quizId, responses, profiles = []) {
  const profileNames = new Map(profiles.map((profile) => [profile.id, profile.display_name]));
  const scoreNames = new Map();
  responses.forEach((response) => consolidateDimensionScores(response.scores || []).forEach((score) => {
    if (!scoreNames.has(score.title)) scoreNames.set(score.title, score.max);
  }));
  const summaries = [...scoreNames.keys()].map((name) => {
    const values = responses.flatMap((response) => consolidateDimensionScores(response.scores || []).filter((score) => score.title === name).map((score) => Number(score.value)));
    const average = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
    const max = scoreNames.get(name);
    return `<div class="summary-metric"><span>${escapeHtml(name)}</span><strong>${average.toFixed(2)}<small> avg. / ${max ?? ""}</small></strong></div>`;
  }).join("");
  const rows = responses.map((response, index) => {
    const participantName = response.participant_id
      ? (profileNames.get(response.participant_id) || "Signed-in participant")
      : "Anonymous participant";
    const scores = consolidateDimensionScores(response.scores || []).map((score) => `<span class="score-chip">${escapeHtml(score.title)} <strong>${escapeHtml(formatScore(score))}</strong></span>`).join("");
    return `<details class="response-entry">
      <summary><span class="response-index">#${responses.length - index}</span><span><strong>${escapeHtml(participantName)}</strong><br>${new Date(response.created_at).toLocaleString()}</span><span class="response-score-list">${scores}</span></summary>
      <div class="response-detail"><h3>Recorded dimension scores</h3><div class="response-score-list">${scores || "No scores recorded."}</div><h3>Answers</h3><pre>${escapeHtml(JSON.stringify(response.answers, null, 2))}</pre></div>
    </details>`;
  }).join("");
  route = { page: "responses", quiz: null, quizId };
  document.getElementById("app").innerHTML = `
    <div class="hero-row">
      <div><p class="eyebrow">Owner workspace / Responses</p><h1>Participant profiles.</h1><p class="intro">Recent submissions for this quiz. The dashboard currently displays the latest 100 responses.</p></div>
      <button class="button" data-action="owner-dashboard">← All quizzes</button>
    </div>
    ${responses.length ? `<section class="panel dashboard-panel">
      <div class="summary-metrics"><div class="summary-metric"><span>Responses shown</span><strong>${responses.length}${responses.length === 100 ? "+" : ""}</strong></div>${summaries}</div>
      <div class="response-entries">${rows}</div>
    </section>` : `<section class="panel dashboard-panel"><div class="empty-state">No responses yet. Share your participant link to collect the first profile.</div></section>`}
    <p class="results-disclaimer">Scores are calculated on the participant's device and stored with their answers. Averages summarize the responses shown.</p>`;
}

function renderEditor() {
  route = { page: "editor", quiz: null };
  const totalQuestions = quiz.sections.reduce((sum, section) => sum + section.questions.length, 0);
  const sectionsHtml = quiz.sections.map((section, sectionIndex) => `
    <article class="panel section-card" data-section-id="${escapeHtml(section.id)}">
      <div class="section-heading">
        <div class="section-heading-main">
          <span class="section-number">${String(sectionIndex + 1).padStart(2, "0")}</span>
          <div class="section-title-wrap">
            <input class="text-input" data-field="section-title" aria-label="Dimension name" value="${escapeHtml(section.title)}" placeholder="Dimension name">
            <textarea class="text-area" data-field="section-description" aria-label="Dimension description" placeholder="Optional description shown to participants">${escapeHtml(section.description)}</textarea>
          </div>
        </div>
        <div class="section-tools">
          <button class="icon-button" data-action="remove-section" title="Remove dimension" aria-label="Remove dimension">×</button>
        </div>
      </div>
      <div class="section-settings">
        <div class="field">
          <label>Response scale</label>
          <div style="display:flex;gap:6px">
            <input class="text-input" data-field="min" type="number" min="0" max="9" value="${Number(section.min)}" aria-label="Scale minimum">
            <input class="text-input" data-field="max" type="number" min="2" max="10" value="${Number(section.max)}" aria-label="Scale maximum">
          </div>
        </div>
        <div class="field">
          <label>Scoring method</label>
          <select class="select-input" data-field="scoring">
            <option value="average" ${section.scoring === "average" ? "selected" : ""}>Average · response scale</option>
            <option value="sum" ${section.scoring === "sum" ? "selected" : ""}>Sum · raw total</option>
          </select>
        </div>
        <div class="field">
          <label>Items in dimension</label>
          <input class="text-input" value="${section.questions.length}" readonly aria-label="Question count">
        </div>
        <div class="scale-labels">
        <div class="field"><label>Participant instruction</label><textarea class="text-area" data-field="instruction" placeholder="How should participants answer?">${escapeHtml(section.instruction ?? "How strongly do you agree or disagree with the following statements?")}</textarea></div>
        <div class="field"><label>Response labels (one per scale point)</label><textarea class="text-area" data-field="response-labels" placeholder="One label per line">${escapeHtml((section.responseLabels ?? []).join("\n"))}</textarea></div>
        </div>
        <div class="reverse-note">Reverse-scored items are flipped before this dimension's score is calculated.</div>
      </div>
      <div class="questions">
        ${section.questions.map((question, questionIndex) => `
          <div class="question-row" data-question-id="${escapeHtml(question.id)}">
            <div class="question-top">
              <span class="question-index">${String(questionIndex + 1).padStart(2, "0")}</span>
              <textarea class="text-area question-input" data-field="question-prompt" aria-label="Question ${questionIndex + 1}" placeholder="Write a statement for participants to rate">${escapeHtml(question.prompt)}</textarea>
              <button class="icon-button" data-action="remove-question" title="Remove statement" aria-label="Remove statement">×</button>
            </div>
            <div class="question-bottom">
              <label class="reverse-toggle"><input data-field="reverse" type="checkbox" ${question.reverse ? "checked" : ""}> Reverse score</label>
            </div>
          </div>`).join("")}
        <button class="add-question" data-action="add-question" type="button">＋ Add statement</button>
      </div>
    </article>`).join("");

  document.getElementById("app").innerHTML = `
    <div class="hero-row">
      <div>
        <p class="eyebrow">Quiz studio <span aria-hidden="true">/</span> Your workspace</p>
        <h1>Build a better<br>self-understanding.</h1>
        <p class="intro">Shape a quiz around the dimensions that matter to you. Set different scales and scoring for each part, then share a link for people to discover their profile.</p>
      </div>
      <div class="hero-actions">
        <button class="button button-outline" data-action="new-ai3-quiz" type="button">Create AI-3 quiz</button>
        <button class="button button-primary" data-action="take-preview" type="button">Preview quiz <span aria-hidden="true">↗</span></button>
      </div>
    </div>
    <div class="editor-layout">
      <div class="editor-main">
        <section class="panel quiz-meta">
          <div class="field">
            <label for="quiz-title">Quiz title</label>
            <input id="quiz-title" class="text-input" data-field="quiz-title" value="${escapeHtml(quiz.title)}" placeholder="Give your quiz a title">
          </div>
          <div class="field">
            <label for="quiz-description">Introduction</label>
            <textarea id="quiz-description" class="text-area" data-field="quiz-description" placeholder="Tell people what this quiz is about">${escapeHtml(quiz.description)}</textarea>
          </div>
        </section>
        ${sectionsHtml}
        <div class="add-section-card"><button class="button" data-action="add-section" type="button">＋ Add a dimension</button></div>
      </div>
      <aside class="side-column">
        <section class="panel side-card">
          <p class="eyebrow">At a glance</p>
          <h2>Your dimensions</h2>
          <p>Each quiz part contributes one profile score.</p>
          <div class="dimension-list">${quiz.sections.map((section, index) => `
            <div class="dimension-item">
              <span class="dimension-name"><span class="dimension-bullet" style="background:${COLORS[index % COLORS.length]}"></span>${escapeHtml(section.title || `Dimension ${index + 1}`)}</span>
              <span class="dimension-count">${section.questions.length} ${section.questions.length === 1 ? "item" : "items"}</span>
            </div>`).join("")}</div>
          <div class="scoring-tip">Each dimension can use its own response range and scoring method. Reverse-score items for statements phrased in the opposite direction.</div>
        </section>
        <section class="panel side-card side-cta">
          <button class="button button-primary" data-action="publish-quiz" type="button">Publish / update quiz <span aria-hidden="true">↗</span></button>
          <button class="button button-quiet" data-action="owner-dashboard" type="button">Open owner dashboard</button>
          <button class="button button-outline" data-action="take-preview" type="button">Take it yourself</button>
          <div class="privacy-note"><span class="privacy-icon" aria-hidden="true">◈</span><span>Publish to store quiz responses centrally. Participant links include only a quiz ID; answers are visible only to the quiz owner.</span></div>
        </section>
        <section class="panel side-card">
          <p class="small-label">Quiz contents</p>
          <h2>${quiz.sections.length} dimensions · ${totalQuestions} statements</h2>
          <p>Scoring is calculated independently for each dimension.</p>
        </section>
      </aside>
    </div>`;
}

function beginQuiz(value, isShared = false, quizId = null) {
  if (!validQuiz(value) || value.sections.some((section) => section.questions.some((question) => !question.prompt.trim()))) {
    showToast("Add a statement to every question before taking or sharing this quiz.");
    return;
  }
  route = { page: "intro", quiz: randomizeQuiz(value), quizId };
  clearTimeout(advanceTimer);
  advanceTimer = null;
  quizSession = { answers: {}, sectionIndex: 0, isShared, submitted: false };
  renderIntro();
}

function renderIntro() {
  const activeQuiz = route.quiz;
  const questions = activeQuiz.sections.reduce((sum, section) => sum + section.questions.length, 0);
  document.getElementById("app").innerHTML = `
    <div class="quiz-shell">
      <div class="quiz-topline"><span class="small-label">FORM &amp; FIELD <span class="footer-divider">/</span> PROFILE QUIZ</span><button class="button button-quiet" data-action="back-editor">← Back to studio</button></div>
      <section class="panel quiz-intro-card">
        <p class="eyebrow">A moment for you</p>
        <h1>${escapeHtml(activeQuiz.title)}</h1>
        <p class="intro">${escapeHtml(activeQuiz.description || "Answer each statement as honestly as you can. There are no right or wrong answers.")}</p>
        <div class="quiz-intro-meta">
          <span><strong>${activeQuiz.sections.length}</strong> dimensions</span>
          <span><strong>${questions}</strong> statements</span>
          <span><strong>~${Math.max(1, Math.ceil(questions * 0.25))} min</strong></span>
        </div>
        <button class="button button-primary" data-action="start-quiz" type="button">Begin the quiz <span aria-hidden="true">→</span></button>
      </section>
      <p class="quiz-footer-note">${route.quizId ? "Your answers and profile scores will be saved for the quiz owner." : "Preview mode: your responses stay in this browser and are not sent to a server."}</p>
    </div>`;
}

function renderQuestion() {
  const activeQuiz = route.quiz;
  const sectionIndex = quizSession.sectionIndex;
  const section = activeQuiz.sections[sectionIndex];
  const flatQuestions = activeQuiz.sections.flatMap((item, currentSection) =>
    item.questions.map((question, questionIndex) => ({ section: item, sectionIndex: currentSection, question, questionIndex }))
  );
  const currentQuestion = flatQuestions.find((item) =>
    item.sectionIndex === sectionIndex && item.questionIndex === quizSession.questionIndex
  );
  if (!currentQuestion) {
    renderResults();
    return;
  }
  const { question } = currentQuestion;
  const totalQuestions = flatQuestions.length;
  const questionNumber = flatQuestions.indexOf(currentQuestion);
  const selected = quizSession.answers[question.id];
  const optionCount = Number(section.max) - Number(section.min) + 1;
  const responseLabels = Array.isArray(section.responseLabels) && section.responseLabels.length === optionCount
    ? section.responseLabels
    : Array.from({ length: optionCount }, (_, index) => {
      const value = Number(section.min) + index;
      if (value === Number(section.min)) return section.lowLabel || "Strongly disagree";
      if (value === Number(section.max)) return section.highLabel || "Strongly agree";
      return String(value);
    });
  const lowLabel = responseLabels[0] || "";
  const highLabel = responseLabels[responseLabels.length - 1] || "";
  const progress = (questionNumber / totalQuestions) * 100;
  document.getElementById("app").innerHTML = `
    <div class="quiz-shell">
      <div class="quiz-topline">
        <span class="small-label">${escapeHtml(activeQuiz.title)}</span>
        <span class="small-label">${questionNumber + 1} <span class="muted">/</span> ${totalQuestions}</span>
      </div>
      <div class="progress-track" role="progressbar" aria-valuenow="${questionNumber}" aria-valuemin="0" aria-valuemax="${totalQuestions}"><div class="progress-fill" style="width:${progress}%"></div></div>
      ${section.instruction ? `<p class="quiz-description quiz-instruction">${escapeHtml(section.instruction)}</p>` : ""}
      ${section.description ? `<p class="quiz-description">${escapeHtml(section.description)}</p>` : ""}
      <section class="panel response-card">
        <p class="response-question">${escapeHtml(question.prompt || "Add a statement in the quiz editor before taking this quiz.")}</p>
        <div class="response-options" style="--option-count:${optionCount}" role="radiogroup" aria-label="Rate this statement">
          ${Array.from({ length: optionCount }, (_, index) => {
            const value = Number(section.min) + index;
            return `<label class="response-option"><input type="radio" name="answer" value="${value}" ${Number(selected) === value ? "checked" : ""}><span><strong class="response-number">${value}</strong><small class="response-label">${escapeHtml(responseLabels[index] || "")}</small></span></label>`;
          }).join("")}
        </div>
        <div class="scale-legend"><span>${escapeHtml(lowLabel)}</span><span>${escapeHtml(highLabel)}</span></div>
      </section>
      <div class="quiz-nav">
        <button class="button" data-action="previous-question" type="button" ${questionNumber === 0 ? "disabled" : ""}>← Previous</button>
        <p class="unanswered" id="unanswered-message" aria-live="polite">Select an option to continue automatically.</p>
      </div>
      <p class="quiz-footer-note">${route.quizId ? "Your answers and profile scores will be saved for the quiz owner." : "Preview mode: your responses stay in this browser and are not sent to a server."}</p>
    </div>`;
}

function advanceQuestion() {
  clearTimeout(advanceTimer);
  advanceTimer = null;
  if (route.page !== "question" || !quizSession) return;
  const section = route.quiz.sections[quizSession.sectionIndex];
  const question = section.questions[quizSession.questionIndex];
  if (!Number.isFinite(quizSession.answers[question.id])) return;
  quizSession.questionIndex += 1;
  if (quizSession.questionIndex >= section.questions.length) {
    quizSession.sectionIndex += 1;
    quizSession.questionIndex = 0;
  }
  if (quizSession.sectionIndex >= route.quiz.sections.length) renderResults();
  else renderQuestion();
}

function calculateScores(activeQuiz) {
  const grouped = new Map();
  activeQuiz.sections.forEach((section) => {
    const min = Number(section.min);
    const max = Number(section.max);
    const title = canonicalDimensionTitle(section) || section.title;
    if (!grouped.has(title)) {
      grouped.set(title, {
        title,
        scoring: section.scoring === "sum" ? "sum" : "average",
        values: [],
        total: 0,
        min,
        max,
        color: COLORS[grouped.size % COLORS.length]
      });
    }
    const group = grouped.get(title);
    group.min = Math.min(group.min, min);
    group.max = Math.max(group.max, max);
    const values = section.questions.map((question) => {
      const answer = Number(quizSession.answers[question.id]);
      return question.reverse ? max - (answer - min) : answer;
    });
    group.values.push(...values);
    group.total += values.reduce((sum, value) => sum + value, 0);
  });
  const dimensionOrder = ["Cognitive", "Affective", "Reflective"];
  return [...grouped.values()].map((group) => ({
    title: group.title,
    scoring: group.scoring,
    value: group.scoring === "sum" ? group.total : group.values.reduce((sum, value) => sum + value, 0) / group.values.length,
    min: group.min,
    max: group.max,
    count: group.values.length,
    color: group.color
  })).sort((left, right) => dimensionOrder.indexOf(left.title) - dimensionOrder.indexOf(right.title));
}

function renderResults() {
  const activeQuiz = route.quiz;
  const scores = consolidateDimensionScores(calculateScores(activeQuiz));
  route.page = "results";
  try {
    localStorage.setItem(RESULT_KEY, JSON.stringify({ title: activeQuiz.title, scores, completedAt: new Date().toISOString() }));
  } catch (error) {
    console.error("Could not save the latest profile locally.", error);
  }
  if (route.quizId && quizSession && !quizSession.submitted) {
    quizSession.submitted = true;
    submitResponse(route.quizId, quizSession.answers, scores);
  }
  const resultsHtml = scores.map((score) => {
    if (score.scoring === "sum") {
      return `<div class="result-item">
        <div class="result-heading"><h2>${escapeHtml(score.title)}</h2><span class="result-value">${escapeHtml(String(score.value))}<span class="result-scale"> / ${score.max * score.count}</span></span></div>
      </div>`;
    }
    const value = Number(score.value);
    return `<div class="result-item">
      <div class="result-heading"><h2>${escapeHtml(score.title)}</h2><span class="result-value">${value.toFixed(2)}<span class="result-scale"> / ${score.max}</span></span></div>
    </div>`;
  }).join("");
  document.getElementById("app").innerHTML = `
    <div class="quiz-shell">
      <div class="results-header">
        <p class="eyebrow">Your profile is ready</p>
        <h1>A little more you.</h1>
        <p>Your scores are a snapshot of how you answered today. Use them as a starting point for reflection, not a label.</p>
      </div>
      <section class="panel results-panel">
        <p class="small-label" style="margin-bottom:20px">${escapeHtml(activeQuiz.title)}</p>
        <div class="result-list">${resultsHtml}</div>
      </section>
      ${renderQuizInformation(activeQuiz, true)}
      <div class="results-actions">
        <button class="button button-primary" data-action="retake-quiz" type="button">Retake quiz</button>
        <button class="button" data-action="back-editor" type="button">Back to studio</button>
      </div>
      ${route.quizId ? `<p class="quiz-footer-note" id="response-save-status" role="status">Saving your response…</p>` : ""}
      <p class="results-disclaimer">This profile is based only on your answers in this session. Each dimension score is the average response across all its statements, including items from both questionnaire parts. Reverse-scored items are inverted before averaging.</p>
    </div>`;
}

function renderQuizInformation(activeQuiz, expanded = false) {
  const isAuthenticityInventory = activeQuiz.framework === "AI-3"
    || activeQuiz.title === "AI-3"
    || activeQuiz.sections?.some((section) =>
      ["Awareness", "Behavioral", "Relational Orientation", "Unbiased Processing"].includes(section.dimension)
    );
  if (isAuthenticityInventory) {
    return `<section class="panel interpretation-panel full-ai3-information" aria-labelledby="ai3-guide-title">
      <p class="eyebrow">Understanding your profile</p>
      <h2 id="ai3-guide-title">The Authenticity Inventory (AI-3)</h2>
      <p class="interpretation-intro">The AI-3, developed by Michael Kernis and Brian Goldman, is a multidimensional measure of how people function in ways that are consistent with their true selves. It connects with positive psychology’s focus on congruence, personal growth, and well-being.</p>
      <p class="interpretation-intro">Authenticity is more than simply “being yourself”: it involves knowing yourself, being open to accurate information about yourself, acting in line with your values and needs, and valuing honesty in close relationships.</p>
      <div class="dimension-guides ai3-dimension-guides">
        <article class="dimension-guide">
          <span class="dimension-bullet" style="background:#7895a1"></span>
          <h3>Awareness</h3>
          <p>Awareness of and trust in your motives, feelings, desires, and self-relevant thoughts. This includes recognizing your strengths and weaknesses, different aspects of your personality, powerful emotions, and how these can shape behavior.</p>
        </article>
        <article class="dimension-guide">
          <span class="dimension-bullet" style="background:#e68a6e"></span>
          <h3>Behavioral</h3>
          <p>Acting in accordance with your values, preferences, and needs, rather than acting falsely just to please others, gain rewards, or avoid punishment.</p>
        </article>
        <article class="dimension-guide">
          <span class="dimension-bullet" style="background:#d6ad5d"></span>
          <h3>Relational Orientation</h3>
          <p>Valuing openness and truthfulness in close relationships, including wanting close others to know the real you—strengths and weaknesses—and being genuine rather than “fake” with them.</p>
        </article>
        <article class="dimension-guide">
          <span class="dimension-bullet" style="background:#87759d"></span>
          <h3>Unbiased Processing</h3>
          <p>Being willing to consider self-relevant information without denying, distorting, exaggerating, or ignoring internal experiences and external feedback. This includes objectivity and acceptance of positive and negative aspects of yourself.</p>
        </article>
      </div>
      <details class="theory-details"${expanded ? " open" : ""}>
        <summary>Read more about how the AI-3 can be used</summary>
        <div class="theory-copy">
          <h3>Authenticity and well-being</h3>
          <p>The accompanying overview presents authenticity as relevant to living with purpose, integrity, and well-being. The AI-3 considers both internal processes, such as self-awareness and self-honesty, and outward expressions, such as value-consistent action and openness in relationships. Used alongside other measures of well-being, it can add a perspective on how people understand and express their sense of self.</p>
          <h3>Evaluating personal-growth work</h3>
          <p>Personal-growth or positive-psychology interventions may aim to support self-congruence, self-compassion, and value-driven behavior. The overview gives values-clarification workshops and Acceptance and Commitment Therapy (ACT) as examples of interventions whose outcomes could include changes in self-awareness and value-consistent behavior. The AI-3 can be one source of information when evaluating such changes; it does not by itself establish that an intervention caused them.</p>
          <h3>Noticing possible barriers</h3>
          <p>The overview describes ways a person may experience tension between actions and values, behave mainly to satisfy social expectations, or find openness and self-expression difficult in close relationships. These scores can be used as prompts for reflection about such experiences—not as diagnoses or definitive judgments about a person.</p>
          <h3>How to read these scores</h3>
          <p>The four dimension scores are shown separately as averages of the supplied items in each dimension, after reversing items marked “Reverse.” They describe responses to this questionnaire and should be interpreted in the context of its item wording and scoring key. A higher average indicates more responses in the higher direction after reverse scoring; do not treat it as a clinical conclusion or a fixed label.</p>
          <p class="interpretation-note">Source materials differ on questionnaire details: the supplied spreadsheet contains 44 items and specifies response values 1–5, while the accompanying document describes a 45-item inventory and mentions both 1–7 and 1–5 response ranges. This quiz follows the 44 items and 1–5 scale in the supplied spreadsheet. Confirm the intended instrument version and scoring guidance before research or high-stakes use.</p>
          <p class="citation">The overview also notes that authenticity may be considered alongside measures such as the PERMA Profiler, Flourishing Scale, or Meaning in Life Questionnaire; these are examples, not required parts of this quiz.</p>
        </div>
      </details>
      <p class="citation">Source: Kernis, M. H., &amp; Goldman, B. M. (2006). “A multicomponent conceptualization of authenticity: Theory and research.” <em>Advances in Experimental Social Psychology, 38</em>, 283–357. <a href="https://doi.org/10.1016/S0065-2601(06)38006-9" target="_blank" rel="noopener noreferrer">doi:10.1016/S0065-2601(06)38006-9</a></p>
    </section>`;
  }

  const isThreeDimensionalWisdom = activeQuiz.framework === "3D-WS"
    || activeQuiz.title === "3D-WS"
    || activeQuiz.sections?.some((section) => section.dimension === "Cognitive" || section.dimension === "Reflective" || section.dimension === "Affective");
  if (!isThreeDimensionalWisdom) {
    const descriptions = (activeQuiz.sections || [])
      .filter((section) => section.description)
      .map((section) => `<li><strong>${escapeHtml(section.title)}</strong>: ${escapeHtml(section.description)}</li>`)
      .join("");
    return `<section class="panel interpretation-panel">
      <p class="eyebrow">About this quiz</p>
      ${activeQuiz.description ? `<p class="interpretation-intro">${escapeHtml(activeQuiz.description)}</p>` : "<p class=\"interpretation-intro\">These scores summarize your responses for this quiz.</p>"}
      ${descriptions ? `<ul class="quiz-dimension-descriptions">${descriptions}</ul>` : ""}
    </section>`;
  }
  return `<section class="panel interpretation-panel full-3dws-information" aria-labelledby="dimension-guide-title">
    <p class="eyebrow">Understanding your profile</p>
    <h2 id="dimension-guide-title">The Three-Dimensional Wisdom Scale</h2>
    <p class="interpretation-intro">The Three-Dimensional Wisdom Scale (3D-WS), developed by Monika Ardelt (2003), is a psychological measure of wisdom. Unlike measures focused on pathology or distress, it emphasizes personal growth, self-reflection, and prosocial behavior.</p>
    <p class="interpretation-intro">Wisdom is described through three interrelated dimensions. They are distinct, but the scale’s theoretical account treats all three as important to wisdom rather than interchangeable parts.</p>
    <div class="dimension-guides">
      <article class="dimension-guide">
        <span class="dimension-bullet" style="background:#7895a1"></span>
        <h3>Cognitive</h3>
        <p>The capacity and willingness to understand life, including the significance and deeper meaning of events and interpersonal and intrapersonal matters. It includes recognizing both positive and negative aspects of human nature, the limits of knowledge, and life’s unpredictability and uncertainty. This dimension concerns understanding and beliefs informed by perspective-taking—not perspective-taking skill alone.</p>
      </article>
      <article class="dimension-guide">
        <span class="dimension-bullet" style="background:#d6ad5d"></span>
        <h3>Reflective</h3>
        <p>Trying to see events and situations from multiple perspectives, including one’s own, and becoming aware of how subjectivity and projections can distort perception. This can lessen self-centeredness, support self-insight, and help people understand their own and others’ motives. The document describes reflection as a prerequisite for deeper cognitive understanding.</p>
      </article>
      <article class="dimension-guide">
        <span class="dimension-bullet" style="background:#e68a6e"></span>
        <h3>Affective</h3>
        <p>The presence of positive emotions and behavior toward other beings, including sympathy and compassion, and the absence of indifferent or negative emotions and behavior toward others.</p>
      </article>
    </div>
    <details class="theory-details"${expanded ? " open" : ""}>
      <summary>Read the full explanation of the dimensions and their relationships</summary>
      <div class="theory-copy">
        <h3>How the dimensions relate</h3>
        <p>The cognitive, reflective, and affective dimensions are related but not conceptually identical. Understanding a deeper reality is different from feeling sympathy and compassion. The document’s theoretical framing argues that all three need to be present for wisdom: cognitive ability without care may be intelligence rather than wisdom; good intentions without understanding may not be effective in interacting with others. As Vaillant (1993, p. 158) observed, “we can all imagine care without wisdom, but not wisdom without care.” Without reflection, one might be a sympathetic counselor unable to help oneself (Schmidbauer, 1977).</p>
        <h3>Why reflection matters</h3>
        <p>The reflective dimension is described as crucial because it can support development of both cognitive and affective wisdom (Ardelt, 2000a). Considering multiple points of view and reducing subjectivity and projections can deepen understanding of life and human nature. Projections may distort reality and accompany difficult emotions such as depression, anger, or hatred. Through self-reflection, people may learn to acknowledge present reality, avoid reacting automatically to unpleasant sensations, and understand their own and others’ motives and behavior. In this account, reduced self-centeredness can make genuine sympathy and compassion more possible (Clayton &amp; Birren, 1980; Hart, 1987; Kramer, 1990; Pascual-Leone, 1990).</p>
        <h3>What the items are intended to assess</h3>
        <p>Cognitive items concern thorough understanding of situations and phenomena, ambiguity in human nature, and uncertainty in life; they should not measure perspective-taking alone. Reflective items concern efforts to overcome subjectivity by considering different perspectives, and avoiding the tendency to blame other people or circumstances for one’s situation. Affective items concern positive, compassionate responses to others and the absence of indifference or hostility. The scale uses Likert-type responses; this quiz reports the average for each dimension after applying the supplied standard/reverse scoring key.</p>
        <p>These are conceptual descriptions, not a diagnosis or a verdict about a person. The dimensions are related, and a score should be understood in the context of the questionnaire and its scoring method.</p>
        <p class="citation">The document also cites Ardelt (2000b); Blanchard-Fields &amp; Norris (1995); Chandler &amp; Holliday (1990); Kekes (1983); Sternberg (1990); Clayton (1982); Csikszentmihalyi &amp; Rathunde (1990); Kramer (1990); Orwoll &amp; Achenbaum (1993); Rathunde (1995); Taranto (1989); Webster (2003); Vaillant (1993); Schmidbauer (1977); Hart (1987); and Pascual-Leone (1990).</p>
      </div>
    </details>
    <p class="interpretation-note">Your scores summarize your responses; higher scores are described by the source as indicating greater wisdom. Use this profile as a starting point for reflection, not as a clinical assessment or fixed label.</p>
    <p class="citation">Source: Ardelt, M. (2003). “Empirical assessment of a three-dimensional wisdom scale.” <em>Research on Aging, 25</em>(3), 275–324. <a href="https://doi.org/10.1177/0164027503025003004" target="_blank" rel="noopener noreferrer">doi:10.1177/0164027503025003004</a></p>
  </section>`;
}

async function submitResponse(quizId, answers, scores) {
  try {
    await supabaseRequest("/rest/v1/responses", {
      method: "POST",
      prefer: "return=minimal",
      body: {
        quiz_id: quizId,
        participant_id: ownerSession?.user?.id ?? null,
        answers,
        scores
      }
    });
    const status = document.getElementById("response-save-status");
    if (status) {
      status.textContent = ownerSession?.user?.id
        ? "Your response was saved to your account and shared with the quiz owner."
        : "Your response was securely saved for the quiz owner.";
    }
  } catch (error) {
    console.error("Could not save the participant response.", error);
    const status = document.getElementById("response-save-status");
    if (status) {
      status.innerHTML = `${escapeHtml(error.message)} <button class="button button-quiet" data-action="retry-response">Retry</button>`;
    }
  }
}

function setField(target, value) {
  const sectionElement = target.closest("[data-section-id]");
  if (!sectionElement) return;
  const section = quiz.sections.find((item) => item.id === sectionElement.dataset.sectionId);
  if (!section) return;
  const questionElement = target.closest("[data-question-id]");
  const question = questionElement && section.questions.find((item) => item.id === questionElement.dataset.questionId);
  switch (target.dataset.field) {
    case "section-title": section.title = value; break;
    case "section-description": section.description = value; break;
    case "min": section.min = Math.max(0, Math.min(Number(section.max) - 1, Number(value))); break;
    case "max": section.max = Math.max(Number(section.min) + 1, Math.min(10, Number(value))); break;
    case "low-label": section.lowLabel = value; break;
    case "high-label": section.highLabel = value; break;
    case "instruction": section.instruction = value; break;
    case "response-labels": section.responseLabels = value.split(/\r?\n/).map((label) => label.trim()); break;
    case "scoring": section.scoring = value === "sum" ? "sum" : "average"; break;
    case "question-prompt": if (question) question.prompt = value; break;
    case "reverse": if (question) question.reverse = target.checked; break;
  }
  saveQuiz();
}

function exportQuiz() {
  const file = new Blob([`${JSON.stringify(quiz, null, 2)}\n`], { type: "application/json" });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${(quiz.title || "profile-quiz").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "profile-quiz"}.json`;
  link.click();
  URL.revokeObjectURL(url);
  showToast("Quiz exported as a JSON file.");
}

async function shareQuiz(quizId = publishedQuizId) {
  if (!quizId) {
    showToast("Publish the quiz first to create a central participant link.");
    return;
  }
  const url = `${location.href.split("#")[0]}#take=${encodeURIComponent(quizId)}`;
  try {
    await navigator.clipboard.writeText(url);
    showToast("Participant link copied. It includes your quiz setup.");
  } catch (error) {
    console.error("Could not copy the participant link.", error);
    window.prompt("Copy this participant link:", url);
  }
}

async function openPublishedQuiz(quizId) {
  const records = await supabaseRequest(`/rest/v1/quizzes?select=id,definition&id=eq.${encodeURIComponent(quizId)}&is_published=eq.true`);
  const record = records?.[0];
  if (!record || !validQuiz(record.definition)) throw new Error("This quiz link is invalid or the quiz is no longer published.");
  history.replaceState(null, "", `${location.href.split("#")[0]}#take=${encodeURIComponent(quizId)}`);
  beginQuiz(record.definition, true, quizId);
}

async function editOwnedQuiz(quizId) {
  const records = await supabaseRequest(`/rest/v1/quizzes?select=id,definition&id=eq.${encodeURIComponent(quizId)}`);
  const record = records?.[0];
  if (!record || !validQuiz(record.definition)) throw new Error("Could not load this quiz definition.");
  quiz = record.definition;
  quiz.publishedId = record.id;
  publishedQuizId = record.id;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(quiz));
  localStorage.setItem(`form-and-field-published-quiz-${ownerSession.user.id}`, record.id);
  renderEditor();
}

function importQuiz(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const value = JSON.parse(String(reader.result));
      if (!validQuiz(value)) throw new Error("The file doesn't contain a valid quiz.");
      quiz = value;
      saveQuiz();
      renderEditor();
      showToast("Quiz imported and saved on this device.");
    } catch (error) {
      console.error("Could not import the quiz.", error);
      showToast(error instanceof SyntaxError ? "That file isn't valid JSON." : error.message);
    }
  };
  reader.onerror = () => showToast("The file could not be read.");
  reader.readAsText(file);
}

document.addEventListener("input", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement) || !target.dataset.field) return;
  switch (target.dataset.field) {
    case "quiz-title": quiz.title = target.value; break;
    case "quiz-description": quiz.description = target.value; break;
    default: setField(target, target.value);
  }
  saveQuiz();
});

document.addEventListener("change", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  if (target.type === "radio" && target.name === "answer" && quizSession) {
    const section = route.quiz.sections[quizSession.sectionIndex];
    const question = section.questions[quizSession.questionIndex];
    quizSession.answers[question.id] = Number(target.value);
    const warning = document.getElementById("unanswered-message");
    if (warning) warning.textContent = "Moving to the next statement…";
    clearTimeout(advanceTimer);
    advanceTimer = setTimeout(advanceQuestion, 220);
    return;
  }
  if (!target.dataset.field) return;
  if (target.dataset.field === "reverse") {
    setField(target, target.checked);
    return;
  }
  if (target.dataset.field === "min" || target.dataset.field === "max" || target.dataset.field === "scoring") {
    setField(target, target.value);
    renderEditor();
  }
});

document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const action = button.dataset.action;
  const sectionCard = button.closest("[data-section-id]");
  const section = sectionCard && quiz.sections.find((item) => item.id === sectionCard.dataset.sectionId);
  const questionRow = button.closest("[data-question-id]");
  const question = questionRow && section && section.questions.find((item) => item.id === questionRow.dataset.questionId);

  try {
  if (action === "add-section") {
    quiz.sections.push(makeSection(`Dimension ${quiz.sections.length + 1}`));
    saveQuiz();
    renderEditor();
  } else if (action === "remove-section" && section) {
    if (quiz.sections.length === 1) return showToast("A quiz needs at least one dimension.");
    quiz.sections = quiz.sections.filter((item) => item.id !== section.id);
    saveQuiz();
    renderEditor();
  } else if (action === "add-question" && section) {
    section.questions.push(makeQuestion());
    saveQuiz();
    renderEditor();
    const rows = document.querySelectorAll(".question-input");
    rows[rows.length - 1]?.focus();
  } else if (action === "remove-question" && section && question) {
    if (section.questions.length === 1) return showToast("Each dimension needs at least one statement.");
    section.questions = section.questions.filter((item) => item.id !== question.id);
    saveQuiz();
    renderEditor();
  } else if (action === "take-preview") {
    beginQuiz(quiz);
  } else if (action === "share-quiz") {
    await shareQuiz();
  } else if (action === "publish-quiz") {
    await publishQuiz();
  } else if (action === "owner-dashboard") {
    renderDashboard();
  } else if (action === "new-quiz") {
    quiz = { title: "Untitled profile quiz", description: "", publishedId: null, sections: [makeSection("Dimension 1")] };
    quiz.sections[0].questions[0].prompt = "";
    publishedQuizId = null;
    saveQuiz();
    renderEditor();
  } else if (action === "new-ai3-quiz") {
    quiz = makeAI3Quiz();
    publishedQuizId = null;
    saveQuiz();
    renderEditor();
  } else if (action === "reload-dashboard") {
    renderDashboard();
  } else if (action === "reload-participant-results") {
    renderParticipantDashboard();
  } else if (action === "sign-out") {
    await signOut();
  } else if (action === "view-responses") {
    await viewResponses(button.dataset.quizId);
  } else if (action === "edit-owned-quiz") {
    await editOwnedQuiz(button.dataset.quizId);
  } else if (action === "copy-owner-link") {
    await shareQuiz(button.dataset.quizId);
  } else if (action === "retry-response") {
    if (route.quizId && quizSession) {
      quizSession.submitted = false;
      renderResults();
    }
  } else if (action === "start-quiz") {
    clearTimeout(advanceTimer);
    advanceTimer = null;
    route.page = "question";
    quizSession.sectionIndex = 0;
    quizSession.questionIndex = 0;
    renderQuestion();
  } else if (action === "previous-question") {
    clearTimeout(advanceTimer);
    advanceTimer = null;
    if (quizSession.questionIndex > 0) quizSession.questionIndex -= 1;
    else if (quizSession.sectionIndex > 0) {
      quizSession.sectionIndex -= 1;
      quizSession.questionIndex = route.quiz.sections[quizSession.sectionIndex].questions.length - 1;
    }
    renderQuestion();
  } else if (action === "back-editor") {
    clearTimeout(advanceTimer);
    advanceTimer = null;
    history.replaceState(null, "", location.href.split("#")[0]);
    quizSession = null;
    renderEditor();
  } else if (action === "retake-quiz") {
    beginQuiz(route.quiz, quizSession?.isShared);
  }
  } catch (error) {
    console.error(`Action "${action}" failed.`, error);
    showToast(error.message || "That action could not be completed.");
  }
});

document.addEventListener("submit", async (event) => {
  if (event.target.id !== "auth-form") return;
  event.preventDefault();
  const form = event.target;
  const values = new FormData(form);
  const submitter = event.submitter;
  const createAccount = submitter?.value === "signup";
  const displayName = String(values.get("display_name") || "").trim();
  if (createAccount && !displayName) {
    const errorOutput = document.getElementById("auth-error");
    if (errorOutput) errorOutput.textContent = "Enter a display name for the new account.";
    document.getElementById("owner-name")?.focus();
    return;
  }
  const errorOutput = document.getElementById("auth-error");
  if (errorOutput) errorOutput.textContent = "";
  try {
    await signIn(String(values.get("email")), String(values.get("password")), createAccount, authRole, displayName);
  } catch (error) {
    console.error("Owner authentication failed.", error);
    if (errorOutput) errorOutput.textContent = error.message;
  }
});

document.getElementById("dashboard-button").addEventListener("click", () => renderDashboard());
document.getElementById("participant-dashboard-button").addEventListener("click", () => renderParticipantDashboard());
document.getElementById("export-button").addEventListener("click", exportQuiz);
document.getElementById("import-file").addEventListener("change", (event) => {
  const file = event.target.files?.[0];
  if (file) importQuiz(file);
  event.target.value = "";
});

async function initialize() {
  const sharedLink = getSharedQuiz();
  if (sharedLink?.quiz) beginQuiz(sharedLink.quiz, true);
  else if (sharedLink?.id) {
    try {
      await openPublishedQuiz(sharedLink.id);
    } catch (error) {
      console.error("Could not open participant quiz.", error);
      document.getElementById("app").innerHTML = `<div class="quiz-shell"><section class="panel setup-notice"><strong>Quiz unavailable</strong><p>${escapeHtml(error.message)}</p></section></div>`;
    }
  } else renderEditor();
  saveQuiz();
}

initialize();
