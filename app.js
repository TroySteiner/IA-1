"use strict";

const STORAGE_KEY = "form-and-field-quiz-v1";
const RESULT_KEY = "form-and-field-latest-result-v1";
const COLORS = ["#2e6555", "#e68a6e", "#d6ad5d", "#7895a1", "#87759d"];

function makeId() {
  return globalThis.crypto?.randomUUID?.() ?? `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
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
    lowLabel: "Not at all like me",
    highLabel: "Very much like me",
    scoring: "average",
    questions: [makeQuestion()]
  };
}

function makeStarterQuiz() {
  const sections = [
    {
      title: "Curiosity",
      description: "How naturally do you explore new ideas and possibilities?",
      questions: [
        ["I enjoy exploring topics I know little about.", false],
        ["I often look for a different way to solve a problem.", false],
        ["I prefer familiar routines over trying something new.", true]
      ]
    },
    {
      title: "Connection",
      description: "How do you relate to people and the energy around you?",
      questions: [
        ["I feel energized after a meaningful conversation.", false],
        ["I make space to understand perspectives different from mine.", false],
        ["I find it difficult to reach out when someone needs support.", true]
      ]
    },
    {
      title: "Follow-through",
      description: "How do you turn intentions into action?",
      scoring: "sum",
      questions: [
        ["I break a big task into smaller next steps.", false],
        ["I keep going even when progress feels slow.", false],
        ["I often leave important tasks until the last minute.", true]
      ]
    }
  ].map((item) => ({
    ...makeSection(item.title),
    description: item.description,
    scoring: item.scoring ?? "average",
    questions: item.questions.map(([prompt, reverse]) => ({ ...makeQuestion(prompt), reverse }))
  }));
  return {
    title: "Your Personal Compass",
    description: "A thoughtful check-in on the patterns that shape how you think, connect, and get things done.",
    sections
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
      if (validQuiz(parsed)) return parsed;
    }
  } catch (error) {
    console.error("Could not load the saved quiz.", error);
    showToast("The saved quiz could not be read. The starter quiz is loaded instead.");
  }
  return makeStarterQuiz();
}

let quiz = loadQuiz();
let route = { page: "editor", quiz: null };
let quizSession = null;
let toastTimer;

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
    return validQuiz(value) ? value : null;
  } catch (error) {
    console.error("The quiz link could not be decoded.", error);
    return null;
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

function sectionScoreLabel(section) {
  return section.scoring === "sum" ? "Raw total" : "Average · 0–100";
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
            <option value="average" ${section.scoring === "average" ? "selected" : ""}>Average · normalized to 0–100</option>
            <option value="sum" ${section.scoring === "sum" ? "selected" : ""}>Sum · raw total</option>
          </select>
        </div>
        <div class="field">
          <label>Items in dimension</label>
          <input class="text-input" value="${section.questions.length}" readonly aria-label="Question count">
        </div>
        <div class="scale-labels">
          <div class="field"><label>Low-end label</label><input class="text-input" data-field="low-label" value="${escapeHtml(section.lowLabel ?? "")}" placeholder="e.g. Not like me"></div>
          <div class="field"><label>High-end label</label><input class="text-input" data-field="high-label" value="${escapeHtml(section.highLabel ?? "")}" placeholder="e.g. Very much like me"></div>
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
          <button class="button button-primary" data-action="share-quiz" type="button">Copy participant link <span aria-hidden="true">↗</span></button>
          <button class="button button-outline" data-action="take-preview" type="button">Take it yourself</button>
          <div class="privacy-note"><span class="privacy-icon" aria-hidden="true">◈</span><span>This browser-only version stores the quiz on your device. Links include the quiz itself; answers aren't sent to a server.</span></div>
        </section>
        <section class="panel side-card">
          <p class="small-label">Quiz contents</p>
          <h2>${quiz.sections.length} dimensions · ${totalQuestions} statements</h2>
          <p>Scoring is calculated independently for each dimension.</p>
        </section>
      </aside>
    </div>`;
}

function beginQuiz(value, isShared = false) {
  if (!validQuiz(value) || value.sections.some((section) => section.questions.some((question) => !question.prompt.trim()))) {
    showToast("Add a statement to every question before taking or sharing this quiz.");
    return;
  }
  route = { page: "intro", quiz: value };
  quizSession = { answers: {}, sectionIndex: 0, isShared };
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
      <p class="quiz-footer-note">Your responses stay in this browser and are not sent to a server.</p>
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
  const lowLabel = section.lowLabel || "Not at all like me";
  const highLabel = section.highLabel || "Very much like me";
  const optionCount = Number(section.max) - Number(section.min) + 1;
  const progress = (questionNumber / totalQuestions) * 100;
  document.getElementById("app").innerHTML = `
    <div class="quiz-shell">
      <div class="quiz-topline">
        <span class="small-label">${escapeHtml(activeQuiz.title)}</span>
        <span class="small-label">${questionNumber + 1} <span class="muted">/</span> ${totalQuestions}</span>
      </div>
      <div class="progress-track" role="progressbar" aria-valuenow="${questionNumber}" aria-valuemin="0" aria-valuemax="${totalQuestions}"><div class="progress-fill" style="width:${progress}%"></div></div>
      <p class="quiz-section-title">${escapeHtml(section.title || `Dimension ${sectionIndex + 1}`)}</p>
      ${section.description ? `<p class="quiz-description">${escapeHtml(section.description)}</p>` : ""}
      <section class="panel response-card">
        <p class="response-question">${escapeHtml(question.prompt || "Add a statement in the quiz editor before taking this quiz.")}</p>
        <div class="response-options" style="--option-count:${optionCount}" role="radiogroup" aria-label="Rate this statement">
          ${Array.from({ length: optionCount }, (_, index) => {
            const value = Number(section.min) + index;
            return `<label class="response-option"><input type="radio" name="answer" value="${value}" ${Number(selected) === value ? "checked" : ""}><span><strong class="response-number">${value}</strong><small class="response-label">${value === Number(section.min) ? escapeHtml(lowLabel) : value === Number(section.max) ? escapeHtml(highLabel) : "&nbsp;"}</small></span></label>`;
          }).join("")}
        </div>
        <div class="scale-legend"><span>${escapeHtml(lowLabel)}</span><span>${escapeHtml(highLabel)}</span></div>
      </section>
      <div class="quiz-nav">
        <button class="button" data-action="previous-question" type="button" ${questionNumber === 0 ? "disabled" : ""}>← Previous</button>
        <p class="unanswered" id="unanswered-message" aria-live="polite"></p>
        <button class="button button-primary" data-action="next-question" type="button">${questionNumber === totalQuestions - 1 ? "See my profile" : "Next statement"} <span aria-hidden="true">→</span></button>
      </div>
      <p class="quiz-footer-note">Your responses stay in this browser and are not sent to a server.</p>
    </div>`;
}

function calculateScores(activeQuiz) {
  return activeQuiz.sections.map((section, index) => {
    const min = Number(section.min);
    const max = Number(section.max);
    const values = section.questions.map((question) => {
      const answer = Number(quizSession.answers[question.id]);
      return question.reverse ? max - (answer - min) : answer;
    });
    const total = values.reduce((sum, value) => sum + value, 0);
    const average = total / values.length;
    return {
      title: section.title || `Dimension ${index + 1}`,
      scoring: section.scoring === "sum" ? "sum" : "average",
      value: section.scoring === "sum" ? total : ((average - min) / (max - min)) * 100,
      min,
      max,
      count: values.length,
      color: COLORS[index % COLORS.length]
    };
  });
}

function renderResults() {
  const activeQuiz = route.quiz;
  const scores = calculateScores(activeQuiz);
  route.page = "results";
  try {
    localStorage.setItem(RESULT_KEY, JSON.stringify({ title: activeQuiz.title, scores, completedAt: new Date().toISOString() }));
  } catch (error) {
    console.error("Could not save the latest profile locally.", error);
  }
  const resultsHtml = scores.map((score) => {
    if (score.scoring === "sum") {
      return `<div class="result-item">
        <div class="result-heading"><h2>${escapeHtml(score.title)}</h2><span class="result-value">${score.value} <span style="font-size:10px;font-weight:500;color:var(--muted)">/ ${score.max * score.count}</span></span></div>
        <div class="result-track"><div class="result-bar" style="width:${Math.max(0, Math.min(100, (score.value / (score.max * score.count)) * 100))}%;background:${score.color}"></div></div>
        <p class="sum-caption">Raw total across ${score.count} statements · scale ${score.min}–${score.max}</p>
      </div>`;
    }
    const value = Math.round(score.value);
    return `<div class="result-item">
      <div class="result-heading"><h2>${escapeHtml(score.title)}</h2><span class="result-value">${value}<span style="font-size:10px;font-weight:500"> / 100</span></span></div>
      <div class="result-track"><div class="result-bar" style="width:${value}%;background:${score.color}"></div></div>
      <div class="result-caption"><span>${escapeHtml(score.count === 1 ? "Based on 1 statement" : `Based on ${score.count} statements`)}</span><span>${value < 34 ? "An area to explore" : value < 67 ? "A developing strength" : "A strong pattern"}</span></div>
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
      <div class="results-actions">
        <button class="button button-primary" data-action="retake-quiz" type="button">Retake quiz</button>
        <button class="button" data-action="back-editor" type="button">Back to studio</button>
      </div>
      <p class="results-disclaimer">This profile is based only on your answers in this session. Scores are calculated separately for each dimension using the scoring methods selected by the quiz creator.</p>
    </div>`;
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

async function shareQuiz() {
  const url = `${location.href.split("#")[0]}#take=${encodeQuiz(quiz)}`;
  try {
    await navigator.clipboard.writeText(url);
    showToast("Participant link copied. It includes your quiz setup.");
  } catch (error) {
    console.error("Could not copy the participant link.", error);
    window.prompt("Copy this participant link:", url);
  }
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
    if (warning) warning.textContent = "";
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
  } else if (action === "start-quiz") {
    route.page = "question";
    quizSession.sectionIndex = 0;
    quizSession.questionIndex = 0;
    renderQuestion();
  } else if (action === "next-question") {
    const section = route.quiz.sections[quizSession.sectionIndex];
    const question = section.questions[quizSession.questionIndex];
    if (!Number.isFinite(quizSession.answers[question.id])) {
      document.getElementById("unanswered-message").textContent = "Choose a response to continue.";
      return;
    }
    quizSession.questionIndex += 1;
    if (quizSession.questionIndex >= section.questions.length) {
      quizSession.sectionIndex += 1;
      quizSession.questionIndex = 0;
    }
    if (quizSession.sectionIndex >= route.quiz.sections.length) renderResults();
    else renderQuestion();
  } else if (action === "previous-question") {
    if (quizSession.questionIndex > 0) quizSession.questionIndex -= 1;
    else if (quizSession.sectionIndex > 0) {
      quizSession.sectionIndex -= 1;
      quizSession.questionIndex = route.quiz.sections[quizSession.sectionIndex].questions.length - 1;
    }
    renderQuestion();
  } else if (action === "back-editor") {
    history.replaceState(null, "", location.href.split("#")[0]);
    quizSession = null;
    renderEditor();
  } else if (action === "retake-quiz") {
    beginQuiz(route.quiz, quizSession?.isShared);
  }
});

document.getElementById("export-button").addEventListener("click", exportQuiz);
document.getElementById("import-file").addEventListener("change", (event) => {
  const file = event.target.files?.[0];
  if (file) importQuiz(file);
  event.target.value = "";
});

function initialize() {
  const sharedQuiz = getSharedQuiz();
  if (sharedQuiz) beginQuiz(sharedQuiz, true);
  else renderEditor();
  saveQuiz();
}

initialize();
