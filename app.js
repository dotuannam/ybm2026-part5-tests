(() => {
  const STORAGE_KEY_RESULTS = "ybm2026_part5_results_v1";
  const STORAGE_KEY_SYNC_URL = window.APP_CONFIG.SYNC_URL_STORAGE_KEY || "ybm2026_part5_apps_script_url";
  const STORAGE_KEY_UNLOCKED = "ybm2026_part5_unlocked_cache_v1";
  const STORAGE_KEY_GRADING = "ybm2026_part5_grading_cache_v1";
  const STORAGE_KEY_STUDENT_SESSION = "ybm2026_part5_student_session_v1";

  const CFG = window.APP_CONFIG;
  const APP_TITLE = CFG.APP_TITLE || "YBM 2026 TOEIC Reading Part 5";
  const TOTAL = CFG.TOTAL_QUESTIONS_PER_TEST || 30;
  const Q_START = CFG.QUESTION_START || 101;
  const Q_END = CFG.QUESTION_END || 130;
  const SHEET_NAME = CFG.SHEET_NAME || "YBM2026_Part 5_Tests 1-10_30Qs";
  const CONFIG_KEY = CFG.CONFIG_KEY || "ybm2026_part5_unlocked_tests";
  const GRADING_CONFIG_KEY = CFG.GRADING_CONFIG_KEY || "ybm2026_part5_grading_modes";
  const DEFAULT_GRADING_MODE = CFG.DEFAULT_GRADING_MODE || "right_wrong_only";
  const VALID_GRADING_MODES = new Set(["show_answers", "right_wrong_only", "score_only"]);
  const EF = window.ToeicExamFeatures;

  const testsList = window.ALL_TESTS || [];
  const testsById = {};
  const adminTitleByAnyLabel = {};
  testsList.forEach((t) => {
    testsById[t.id] = t;
    const adm = t.adminTitle || t.title;
    adminTitleByAnyLabel[t.id.toLowerCase()] = adm;
    adminTitleByAnyLabel[t.title.toLowerCase()] = adm;
    adminTitleByAnyLabel[adm.toLowerCase()] = adm;
    if (t.sourceExam) adminTitleByAnyLabel[t.sourceExam.toLowerCase()] = adm;
  });

  function getAdminTestLabel(testObj) {
    if (!testObj) return "Test 1 (YBM 2026 - Test 1)";
    return testObj.adminTitle || testObj.title || "Test 1";
  }

  function normalizeAdminTestLabel(rawLabel, fallbackId) {
    if (fallbackId && testsById[fallbackId]) {
      return getAdminTestLabel(testsById[fallbackId]);
    }
    const key = String(rawLabel || "").trim().toLowerCase();
    if (key && adminTitleByAnyLabel[key]) return adminTitleByAnyLabel[key];
    return String(rawLabel || "Test 1 (YBM 2026 - Test 1)");
  }

  let studentName = "";
  let currentTestId = "test1";
  let unlockedTestIds = new Set(["test1"]);
  let gradingModesByTest = {};
  const answersByTest = {};
  const submissionsByTest = {};
  testsList.forEach((t) => {
    answersByTest[t.id] = {};
    submissionsByTest[t.id] = null;
    gradingModesByTest[t.id] = DEFAULT_GRADING_MODE;
  });

  let adminUnlocked = false;
  let adminSessionPasscode = "";
  let cachedResults = [];
  let cloudConfigSupported = true;

  const $ = (id) => document.getElementById(id);
  const nameModal = $("nameModal");
  const studentNameInput = $("studentNameInput");
  const testSelectorBar = $("testSelectorBar");
  const lockedToast = $("lockedToast");

  $("targetSheetLabel").textContent = SHEET_NAME;
  $("syncSheetCode").textContent = SHEET_NAME;

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function sanitizeCsvCell(val) {
    let s = String(val ?? "").replace(/"/g, '""');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return `"${s}"`;
  }

  function getGradingModeForTest(testId) {
    const m = gradingModesByTest[testId];
    return VALID_GRADING_MODES.has(m) ? m : DEFAULT_GRADING_MODE;
  }

  function getAppsScriptUrl() {
    return localStorage.getItem(STORAGE_KEY_SYNC_URL) || CFG.APPS_SCRIPT_URL || "";
  }

  function buildSheetSyncUrl(baseUrl) {
    if (!baseUrl) return "";
    const sep = baseUrl.includes("?") ? "&" : "?";
    return `${baseUrl}${sep}sheet=${encodeURIComponent(SHEET_NAME)}`;
  }

  function buildGetConfigUrl(baseUrl, keyName) {
    if (!baseUrl) return "";
    const sep = baseUrl.includes("?") ? "&" : "?";
    return `${baseUrl}${sep}action=getConfig&key=${encodeURIComponent(keyName)}&_t=${Date.now()}`;
  }

  // ---------- Anti-Reload Protection & Real-Time Draft Persistence ----------
  function hasUnsubmittedWorkInProgress() {
    if (!studentName) return false;
    return testsList.some((t) => {
      if (submissionsByTest[t.id]) return false;
      const draftCount = Object.keys(answersByTest[t.id] || {}).length;
      const timerStarted = Boolean(EF && EF.isStarted(t.id));
      return draftCount > 0 || timerStarted;
    });
  }

  window.addEventListener("beforeunload", (e) => {
    if (hasUnsubmittedWorkInProgress()) {
      saveStudentSession();
      e.preventDefault();
      e.returnValue = "";
    }
  });

  function saveStudentSession() {
    try {
      const submittedTests = {};
      const draftAnswersByTest = {};
      testsList.forEach((t) => {
        if (submissionsByTest[t.id]) {
          submittedTests[t.id] = submissionsByTest[t.id];
        } else {
          const cur = answersByTest[t.id] || {};
          if (Object.keys(cur).length > 0) {
            draftAnswersByTest[t.id] = { ...cur };
          }
        }
      });
      localStorage.setItem(
        STORAGE_KEY_STUDENT_SESSION,
        JSON.stringify({
          studentName,
          currentTestId,
          draftAnswersByTest,
          submittedTests,
          updatedAt: new Date().toISOString()
        })
      );
    } catch {
      // Ignore quota errors
    }
  }

  function loadStudentSession() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY_STUDENT_SESSION) || "null");
      if (!raw || typeof raw !== "object") return;
      if (typeof raw.studentName === "string" && raw.studentName.trim().length >= 2) {
        studentName = raw.studentName.trim();
        if (EF) EF.ensureStudent(studentName);
        $("studentNameDisplay").textContent = studentName;
        $("studentBadge").classList.remove("hidden");
        nameModal.classList.add("hidden");
      }
      if (raw.draftAnswersByTest && typeof raw.draftAnswersByTest === "object") {
        testsList.forEach((t) => {
          const savedDraft = raw.draftAnswersByTest[t.id];
          if (savedDraft && typeof savedDraft === "object") {
            const clean = {};
            Object.keys(savedDraft).forEach((k) => {
              const v = String(savedDraft[k] || "");
              if (/^[ABCD]$/.test(v)) clean[k] = v;
            });
            answersByTest[t.id] = clean;
          }
        });
      }
      if (raw.submittedTests && typeof raw.submittedTests === "object") {
        testsList.forEach((t) => {
          const savedSub = raw.submittedTests[t.id];
          if (savedSub && typeof savedSub === "object") {
            submissionsByTest[t.id] = savedSub;
            answersByTest[t.id] = { ...(savedSub.selectedAnswers || {}) };
          }
        });
      }
      if (raw.currentTestId && testsById[raw.currentTestId] && unlockedTestIds.has(raw.currentTestId)) {
        currentTestId = raw.currentTestId;
      }
    } catch {
      // Ignore malformed session
    }
  }

  // ---------- Cloud Configs (Unlock State + Per-Test Grading Modes) ----------
  function loadCachedConfigs() {
    try {
      const rawU = JSON.parse(localStorage.getItem(STORAGE_KEY_UNLOCKED) || "null");
      if (Array.isArray(rawU) && rawU.length > 0) {
        const valid = rawU.filter((id) => Boolean(testsById[id]));
        if (!valid.includes("test1")) valid.unshift("test1");
        unlockedTestIds = new Set(valid);
      }
    } catch {
      unlockedTestIds = new Set(["test1"]);
    }
    try {
      const rawG = JSON.parse(localStorage.getItem(STORAGE_KEY_GRADING) || "null");
      if (rawG && typeof rawG === "object") {
        testsList.forEach((t) => {
          if (VALID_GRADING_MODES.has(rawG[t.id])) {
            gradingModesByTest[t.id] = rawG[t.id];
          }
        });
      }
    } catch {
      // Keep defaults
    }
  }

  function persistCachedConfigs() {
    localStorage.setItem(STORAGE_KEY_UNLOCKED, JSON.stringify(Array.from(unlockedTestIds)));
    localStorage.setItem(STORAGE_KEY_GRADING, JSON.stringify(gradingModesByTest));
  }

  async function fetchCloudConfigs() {
    const baseUrl = getAppsScriptUrl();
    if (!baseUrl) return false;
    try {
      const [resU, resG] = await Promise.all([
        fetch(buildGetConfigUrl(baseUrl, CONFIG_KEY)),
        fetch(buildGetConfigUrl(baseUrl, GRADING_CONFIG_KEY))
      ]);
      const dataU = await resU.json().catch(() => null);
      const dataG = await resG.json().catch(() => null);

      if (dataU && dataU.configSupported) {
        cloudConfigSupported = true;
        if ($("configUpgradeNotice")) $("configUpgradeNotice").classList.add("hidden");
        if (Array.isArray(dataU.value) && dataU.value.length > 0) {
          const valid = dataU.value.filter((id) => Boolean(testsById[id]));
          if (!valid.includes("test1")) valid.unshift("test1");
          unlockedTestIds = new Set(valid);
        } else {
          unlockedTestIds = new Set(["test1"]);
        }

        if (dataG && dataG.value && typeof dataG.value === "object") {
          testsList.forEach((t) => {
            const m = dataG.value[t.id];
            gradingModesByTest[t.id] = VALID_GRADING_MODES.has(m) ? m : DEFAULT_GRADING_MODE;
          });
        }

        persistCachedConfigs();

        if (!unlockedTestIds.has(currentTestId)) {
          currentTestId = "test1";
          saveStudentSession();
        }
        renderTestSelector();
        renderCurrentTest();
        if (adminUnlocked) renderAdminUnlockManager();
        return true;
      } else {
        cloudConfigSupported = false;
        if ($("configUpgradeNotice") && adminUnlocked) $("configUpgradeNotice").classList.remove("hidden");
      }
    } catch {
      // Offline -> keep cached configs
    }
    return false;
  }

  async function saveUnlockedConfigToCloud(newUnlockedArray) {
    const valid = newUnlockedArray.filter((id) => Boolean(testsById[id]));
    if (!valid.includes("test1")) valid.unshift("test1");

    unlockedTestIds = new Set(valid);
    persistCachedConfigs();
    if (!unlockedTestIds.has(currentTestId)) {
      currentTestId = "test1";
      saveStudentSession();
      renderCurrentTest();
    }
    renderTestSelector();
    renderAdminUnlockManager();

    const baseUrl = getAppsScriptUrl();
    if (!baseUrl) {
      $("unlockSyncStatus").textContent = "Đã lưu trạng thái mở khóa trên trình duyệt này.";
      return;
    }

    $("unlockSyncStatus").textContent = "Đang đồng bộ trạng thái mở khóa lên Google Sheets...";
    try {
      const res = await fetch(baseUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "setConfig",
          passcode: adminSessionPasscode,
          key: CONFIG_KEY,
          value: Array.from(unlockedTestIds)
        })
      });
      const respData = await res.json().catch(() => null);
      if (respData && respData.status === "unauthorized") {
        $("lockAdminBtn").click();
        return;
      }
      const verified = await fetchCloudConfigs();
      if (verified && cloudConfigSupported) {
        $("unlockSyncStatus").textContent = `✓ Đã đồng bộ mở khóa (${unlockedTestIds.size}/${testsList.length} đề đang mở) lên Google Sheets!`;
      } else {
        $("unlockSyncStatus").textContent = "Đã lưu cục bộ. Vui lòng kiểm tra phiên bản Code.gs.";
      }
    } catch {
      $("unlockSyncStatus").textContent = "Đã lưu cục bộ (lỗi kết nối Google Sheets).";
    }
  }

  async function saveGradingModesToCloud(statusLabel) {
    persistCachedConfigs();
    renderAdminUnlockManager();
    if (submissionsByTest[currentTestId]) {
      renderCurrentTest();
    }

    const baseUrl = getAppsScriptUrl();
    if (!baseUrl) {
      $("unlockSyncStatus").textContent = "Đã lưu chế độ hiển thị đáp án trên trình duyệt này.";
      return;
    }

    $("unlockSyncStatus").textContent = "Đang đồng bộ chế độ hiển thị đáp án lên Google Sheets...";
    try {
      const res = await fetch(baseUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "setConfig",
          passcode: adminSessionPasscode,
          key: GRADING_CONFIG_KEY,
          value: gradingModesByTest
        })
      });
      const respData = await res.json().catch(() => null);
      if (respData && respData.status === "unauthorized") {
        $("lockAdminBtn").click();
        return;
      }
      if (respData && respData.status === "ok") {
        $("unlockSyncStatus").textContent = `✓ Đã lưu & đồng bộ ${statusLabel || "chế độ hiển thị đáp án"} cho học viên!`;
      } else {
        $("unlockSyncStatus").textContent = "Đã lưu cục bộ (chưa đồng bộ được lên Cloud).";
      }
    } catch {
      $("unlockSyncStatus").textContent = "Đã lưu cục bộ (lỗi kết nối Google Sheets).";
    }
  }

  // ---------- Local Results Cache ----------
  function getLocalResults() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY_RESULTS) || "[]");
    } catch {
      return [];
    }
  }

  function saveLocalResult(entry) {
    const existing = getLocalResults();
    existing.unshift(entry);
    localStorage.setItem(STORAGE_KEY_RESULTS, JSON.stringify(existing));
  }

  function markLocalEntrySynced(id) {
    const list = getLocalResults();
    let changed = false;
    list.forEach((item) => {
      if (item.id === id) {
        item.source = "Cloud";
        changed = true;
      }
    });
    if (changed) localStorage.setItem(STORAGE_KEY_RESULTS, JSON.stringify(list));
  }

  // ---------- Tabs & Name Modal ----------
  function switchTab(tab) {
    const isTest = tab === "test";
    $("tabTestBtn").classList.toggle("active", isTest);
    $("tabAdminBtn").classList.toggle("active", !isTest);
    $("testTab").classList.toggle("hidden", !isTest);
    $("adminTab").classList.toggle("hidden", isTest);

    if (!isTest) {
      nameModal.classList.add("hidden");
      if (adminUnlocked) {
        renderAdminUnlockManager();
        fetchCloudConfigs();
        loadAdminResults();
      } else {
        setTimeout(() => $("adminPasscodeInput").focus(), 50);
      }
    } else {
      fetchCloudConfigs();
      if (!studentName && !submissionsByTest[currentTestId]) {
        nameModal.classList.remove("hidden");
      }
    }
  }

  $("tabTestBtn").addEventListener("click", () => switchTab("test"));
  $("tabAdminBtn").addEventListener("click", () => switchTab("admin"));
  $("modalAdminBtn").addEventListener("click", () => switchTab("admin"));

  $("nameForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const val = studentNameInput.value.trim();
    if (val.length < 2) {
      $("nameError").classList.remove("hidden");
      return;
    }
    $("nameError").classList.add("hidden");
    const prev = studentName;
    studentName = val;
    if (EF) EF.ensureStudent(val);
    if (prev && prev.toLowerCase() !== val.toLowerCase()) {
      testsList.forEach((t) => {
        answersByTest[t.id] = {};
        submissionsByTest[t.id] = null;
      });
      currentTestId = "test1";
    }
    $("studentNameDisplay").textContent = val;
    $("studentBadge").classList.remove("hidden");
    nameModal.classList.add("hidden");
    saveStudentSession();
    renderTestSelector();
    renderCurrentTest();
  });

  $("changeStudentBtn").addEventListener("click", () => {
    studentNameInput.value = studentName;
    $("nameError").classList.add("hidden");
    nameModal.classList.remove("hidden");
    setTimeout(() => {
      studentNameInput.focus();
      studentNameInput.select();
    }, 30);
  });

  let toastTimer = null;
  function showLockedMessage(msg) {
    lockedToast.textContent = msg;
    lockedToast.classList.remove("hidden");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => lockedToast.classList.add("hidden"), 4000);
  }

  // ---------- Render Sequential Test Selector (Test 1 -> Test 10) ----------
  function renderTestSelector() {
    testSelectorBar.innerHTML = "";
    testsList.forEach((t) => {
      const isUnlocked = unlockedTestIds.has(t.id);
      const isActive = t.id === currentTestId;
      const sub = submissionsByTest[t.id];
      const draftCount = !sub ? Object.keys(answersByTest[t.id] || {}).length : 0;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.id = `select-${t.id}`;
      btn.className = `test-chip${isActive ? " active" : ""}${!isUnlocked ? " locked" : ""}`;

      const icon = isUnlocked ? "" : "🔒 ";
      let html = `<span>${icon}${escapeHtml(t.title)}</span>`;
      if (sub) {
        html += `<span class="test-chip-done">✓ ${sub.score}/${sub.total}</span>`;
      } else if (draftCount > 0) {
        html += `<span class="test-chip-draft">✎ ${draftCount}/${TOTAL}</span>`;
      }
      btn.innerHTML = html;

      btn.addEventListener("click", async () => {
        if (!unlockedTestIds.has(t.id)) {
          btn.disabled = true;
          await fetchCloudConfigs();
          btn.disabled = false;
          if (!unlockedTestIds.has(t.id)) {
            showLockedMessage(`🔒 ${t.title} hiện đang khóa. Vui lòng hoàn thành đề đang mở và đợi giảng viên mở khóa ${t.title}.`);
            return;
          }
        }
        lockedToast.classList.add("hidden");
        if (currentTestId !== t.id) {
          currentTestId = t.id;
          saveStudentSession();
          renderTestSelector();
          renderCurrentTest();
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      });

      testSelectorBar.appendChild(btn);
    });
  }

  $("refreshUnlockStudentBtn").addEventListener("click", async () => {
    const btn = $("refreshUnlockStudentBtn");
    btn.textContent = "Đang kiểm tra...";
    await fetchCloudConfigs();
    btn.textContent = "✓ Đã cập nhật";
    setTimeout(() => {
      btn.textContent = "↻ Cập nhật trạng thái đề";
    }, 1800);
  });

  function renderDirections() {
    const meta = window.TEST_META;
    const card = $("directionsCard");
    if (!meta || !card) return;
    const introHtml = (meta.readingIntro || []).map((p) => `<p class="directions-intro">${escapeHtml(p)}</p>`).join("");
    card.innerHTML = `
      <h2 class="directions-section-title">${escapeHtml(meta.sectionTitle || "READING TEST")}</h2>
      ${introHtml}
      <hr class="directions-divider" />
      <h3 class="directions-part-title">${escapeHtml(meta.partTitle || "PART 5")}</h3>
      <p class="directions-text">${escapeHtml(meta.directions || "")}</p>
    `;
  }

  function renderCurrentTest() {
    const test = testsById[currentTestId];
    if (!test) return;

    const currentAnswers = answersByTest[currentTestId] || {};
    const sub = submissionsByTest[currentTestId];
    const isSubmitted = Boolean(sub);

    $("activeTestBadge").textContent = test.title;
    $("submitTestLabel").textContent = test.title;

    renderDirections();
    $("questionsContainer").innerHTML = "";
    $("questionNavPills").innerHTML = "";

    test.questions.forEach((q) => {
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = "q-pill";
      pill.id = `pill-${q.id}`;
      pill.textContent = q.id;
      pill.addEventListener("click", () => {
        $(`question-${q.id}`).scrollIntoView({ behavior: "smooth", block: "center" });
      });
      $("questionNavPills").appendChild(pill);

      const card = document.createElement("article");
      card.className = "question-card";
      card.id = `question-${q.id}`;

      const promptEl = document.createElement("div");
      promptEl.className = "question-prompt";
      promptEl.innerHTML = `<span class="question-num">${q.id}.</span> ${escapeHtml(q.q)}`;
      card.appendChild(promptEl);

      const optionsList = document.createElement("div");
      optionsList.className = "options-list";

      ["A", "B", "C", "D"].forEach((letter, idx) => {
        const optLabel = document.createElement("label");
        optLabel.className = `option-label${isSubmitted ? " locked" : ""}`;
        optLabel.id = `opt-${q.id}-${letter}`;

        const radio = document.createElement("input");
        radio.type = "radio";
        radio.name = `q_${currentTestId}_${q.id}`;
        radio.value = letter;
        radio.checked = (currentAnswers[q.id] || currentAnswers[String(q.id)]) === letter;
        radio.disabled = isSubmitted;
        radio.addEventListener("change", () => {
          if (submissionsByTest[currentTestId]) return;
          answersByTest[currentTestId][q.id] = letter;
          saveStudentSession();
          renderTestSelector();
          updateProgress(true);
        });

        const textSpan = document.createElement("span");
        textSpan.textContent = `(${letter}) ${q.options[idx]}`;
        optLabel.appendChild(radio);
        optLabel.appendChild(textSpan);
        optionsList.appendChild(optLabel);
      });

      const feedbackEl = document.createElement("div");
      feedbackEl.className = "question-feedback hidden";
      feedbackEl.id = `feedback-${q.id}`;

      card.appendChild(optionsList);
      card.appendChild(feedbackEl);
      $("questionsContainer").appendChild(card);
    });

    if (isSubmitted) {
      updateProgress(false);
      applyPostSubmitGradingUI(test, currentAnswers);
      showSubmittedBanner(test, sub);
    } else {
      $("resultBanner").classList.add("hidden");
      $("submitBar").classList.remove("hidden");
      const draftCount = Object.keys(currentAnswers).length;
      if (draftCount > 0) {
        $("cloudStatusBadge").classList.add("is-draft-saved");
        $("cloudStatusBadge").textContent = `✓ Đã lưu nháp (${draftCount}/${TOTAL})`;
      } else {
        $("cloudStatusBadge").classList.remove("is-draft-saved");
        $("cloudStatusBadge").textContent = "Sẵn sàng";
      }
      updateProgress(false);
    }

    refreshStartGate();
  }

  function refreshStartGate() {
    if (!EF) return;
    const test = testsById[currentTestId];
    const isSubmitted = Boolean(submissionsByTest[currentTestId]);
    const draftCount = Object.keys(answersByTest[currentTestId] || {}).length;
    const label = test ? test.title : currentTestId;
    if (!isSubmitted && draftCount > 0 && !EF.isStarted(currentTestId)) {
      EF.startTimer(currentTestId);
    }
    EF.syncStartGate({
      isActiveOrDone: isSubmitted || EF.isStarted(currentTestId),
      badge: `YBM 2026 PART 5 • ${label.toUpperCase()}`,
      title: `Sẵn sàng làm ${label}`,
      subtitle: `${label} gồm 30 câu hỏi (Câu 101–130). Nhấn Bắt đầu làm bài để mở đề; mọi đáp án được tự động lưu nháp ngay lập tức.`,
      chips: [`Học viên: ${studentName || "Chưa nhập"}`, label, "30 câu (101–130)"],
      buttonText: `▶ Bắt đầu làm bài (${label})`,
      onStart: () => {
        EF.startTimer(currentTestId);
        saveStudentSession();
        refreshStartGate();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
  }

  function updateProgress(showDraftToast) {
    const currentAnswers = answersByTest[currentTestId] || {};
    const isSubmitted = Boolean(submissionsByTest[currentTestId]);
    const count = Object.keys(currentAnswers).length;
    $("answeredCount").textContent = count;
    $("answeredCountBottom").textContent = count;
    $("progressFill").style.width = `${Math.round((count / TOTAL) * 100)}%`;

    if (showDraftToast && !isSubmitted) {
      $("cloudStatusBadge").classList.add("is-draft-saved");
      $("cloudStatusBadge").textContent = `✓ Đã tự động lưu nháp (${count}/${TOTAL})`;
    }

    if (isSubmitted) return;
    for (let num = Q_START; num <= Q_END; num++) {
      const pill = $(`pill-${num}`);
      if (pill) pill.classList.toggle("answered", Boolean(currentAnswers[num] || currentAnswers[String(num)]));
    }
  }

  // ---------- 3 Configurable Post-Submit Grading Modes ----------
  function applyPostSubmitGradingUI(test, chosenAnswers) {
    const mode = getGradingModeForTest(test.id);
    test.questions.forEach((q) => {
      const chosen = chosenAnswers[q.id] || chosenAnswers[String(q.id)] || null;
      const isRight = Boolean(chosen && chosen === q.a);

      document.querySelectorAll(`input[name="q_${test.id}_${q.id}"]`).forEach((inp) => {
        inp.disabled = true;
      });
      ["A", "B", "C", "D"].forEach((letter) => {
        const lbl = $(`opt-${q.id}-${letter}`);
        if (lbl) {
          lbl.classList.add("locked");
          lbl.classList.remove("correct-answer", "wrong-selected", "chosen-correct", "chosen-wrong");
        }
      });

      const card = $(`question-${q.id}`);
      const pill = $(`pill-${q.id}`);
      const fb = $(`feedback-${q.id}`);

      if (mode === "score_only") {
        if (card) card.classList.remove("is-correct", "is-wrong");
        if (pill) {
          pill.classList.remove("correct", "wrong");
          pill.classList.toggle("answered", Boolean(chosen));
        }
        if (fb) fb.classList.add("hidden");
        return;
      }

      if (card) {
        card.classList.remove("is-correct", "is-wrong");
        card.classList.add(isRight ? "is-correct" : "is-wrong");
      }
      if (pill) {
        pill.classList.remove("answered", "correct", "wrong");
        pill.classList.add(isRight ? "correct" : "wrong");
      }

      if (mode === "show_answers") {
        const correctOpt = $(`opt-${q.id}-${q.a}`);
        if (correctOpt) correctOpt.classList.add("correct-answer");
        if (!isRight && chosen) {
          const wrongOpt = $(`opt-${q.id}-${chosen}`);
          if (wrongOpt) wrongOpt.classList.add("wrong-selected");
        }
        if (fb) {
          fb.classList.remove("hidden");
          fb.textContent = isRight
            ? `✓ Chính xác (${q.a})`
            : chosen
              ? `✗ Bạn chọn (${chosen}) — Đáp án đúng: (${q.a})`
              : `✗ Chưa chọn — Đáp án đúng: (${q.a})`;
        }
      } else {
        if (chosen) {
          const chosenLbl = $(`opt-${q.id}-${chosen}`);
          if (chosenLbl) chosenLbl.classList.add(isRight ? "chosen-correct" : "chosen-wrong");
        }
        if (fb) {
          fb.classList.remove("hidden");
          fb.textContent = isRight
            ? `✓ Đúng — Bạn chọn (${chosen})`
            : chosen
              ? `✗ Sai — Bạn chọn (${chosen})`
              : "✗ Sai — Chưa chọn đáp án";
        }
      }
    });
  }

  function showSubmittedBanner(test, sub) {
    const mode = getGradingModeForTest(test.id);
    const wrongCount = (sub.total || TOTAL) - sub.score;
    $("resultTestTitle").textContent = `KẾT QUẢ ${test.title.toUpperCase()}`;
    $("resultTestName").textContent = test.title;
    $("finalScore").textContent = sub.score;
    $("finalTotal").textContent = sub.total;
    $("finalPercent").textContent = `${sub.percentage}%`;
    $("finalRightCount").textContent = sub.score;
    $("finalWrongCount").textContent = wrongCount;
    $("resultStudentName").textContent = sub.name;
    $("saveStatusText").textContent = sub.saveStatus || "Đã tự động lưu bài làm trên trình duyệt.";

    if (mode === "show_answers") {
      $("resultModeNote").textContent = "Kéo xuống để đối chiếu đáp án chi tiết: câu đúng tô xanh, câu sai tô đỏ kèm đáp án đúng.";
    } else if (mode === "right_wrong_only") {
      $("resultModeNote").textContent = "Kéo xuống để xem kết quả từng câu: câu đúng tô xanh (✓ Đúng), câu sai tô đỏ (✗ Sai). Đáp án đúng được ẩn.";
    } else {
      $("resultModeNote").textContent = "Chế độ chỉ hiển thị tổng điểm theo cài đặt của giáo viên.";
    }

    $("resultBanner").classList.remove("hidden");
    $("submitBar").classList.add("hidden");
    $("cloudStatusBadge").classList.remove("is-draft-saved");
    $("cloudStatusBadge").textContent = "Đã nộp bài";
  }

  // ---------- Submit & Grade ----------
  $("submitTestBtn").addEventListener("click", async () => {
    if (!studentName) {
      nameModal.classList.remove("hidden");
      return;
    }
    if (!unlockedTestIds.has(currentTestId)) {
      showLockedMessage("Đề thi này hiện đang khóa.");
      return;
    }
    if (submissionsByTest[currentTestId]) return;

    const test = testsById[currentTestId];
    const currentAnswers = { ...(answersByTest[currentTestId] || {}) };
    const answered = Object.keys(currentAnswers).length;
    if (answered < TOTAL && !confirm(`Bạn mới trả lời ${answered}/${TOTAL} câu của ${test.title}. Bạn vẫn muốn nộp bài chứ?`)) {
      return;
    }

    let score = 0;
    test.questions.forEach((q) => {
      const chosen = currentAnswers[q.id] || currentAnswers[String(q.id)] || null;
      if (chosen && chosen === q.a) score++;
    });

    const submittedTestId = currentTestId;
    const durationSeconds = EF ? EF.getElapsedSeconds(submittedTestId) : 0;
    const durationFormatted = EF ? EF.formatDuration(durationSeconds) : "";
    if (EF) EF.clearTimer(submittedTestId);

    const questionDetails = EF ? EF.buildQuestionDetails(test.questions, currentAnswers) : [];
    const wrongCount = TOTAL - score;
    const percentage = Math.round((score / TOTAL) * 100);
    const adminLabel = getAdminTestLabel(test);

    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      testId: test.id,
      studentTestTitle: test.title,
      testTitle: adminLabel,
      name: studentName,
      score,
      wrongCount,
      total: TOTAL,
      percentage,
      durationSeconds,
      durationFormatted,
      sheet: SHEET_NAME,
      timestamp: new Date().toISOString(),
      source: "Local"
    };

    submissionsByTest[submittedTestId] = {
      ...entry,
      selectedAnswers: currentAnswers,
      saveStatus: "Đã tự động lưu bài làm • Đang đồng bộ Google Sheets..."
    };

    saveLocalResult(entry);
    saveStudentSession();
    renderTestSelector();

    applyPostSubmitGradingUI(test, currentAnswers);
    showSubmittedBanner(test, submissionsByTest[submittedTestId]);
    window.scrollTo({ top: 0, behavior: "smooth" });

    const baseUrl = getAppsScriptUrl();
    if (baseUrl) {
      $("cloudStatusBadge").textContent = "Đang đồng bộ...";
      try {
        const res = await fetch(buildSheetSyncUrl(baseUrl), {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            ...entry,
            examLabel: `${APP_TITLE} — ${adminLabel}`,
            questionDetails
          })
        });
        const respData = await res.json().catch(() => null);
        const ok = res.ok && (!respData || respData.status === "ok" || respData.result === "success");
        const msg = ok
          ? "Đã tự động lưu bài làm trên trình duyệt & đồng bộ Google Sheets."
          : "Đã tự động lưu bài làm trên trình duyệt (Google Sheets phản hồi lỗi đồng bộ).";
        if (ok) markLocalEntrySynced(entry.id);
        if (submissionsByTest[submittedTestId]) {
          submissionsByTest[submittedTestId].saveStatus = msg;
          saveStudentSession();
        }
        if (currentTestId === submittedTestId) {
          $("saveStatusText").textContent = msg;
          $("cloudStatusBadge").textContent = ok ? "Đã nộp bài" : "Đã lưu cục bộ";
        }
      } catch {
        const msg = "Đã tự động lưu bài làm trên trình duyệt (lỗi kết nối Google Sheets).";
        if (submissionsByTest[submittedTestId]) {
          submissionsByTest[submittedTestId].saveStatus = msg;
          saveStudentSession();
        }
        if (currentTestId === submittedTestId) {
          $("saveStatusText").textContent = msg;
          $("cloudStatusBadge").textContent = "Đã lưu cục bộ";
        }
      }
    } else {
      const msg = "Đã tự động lưu bài làm trên trình duyệt này.";
      submissionsByTest[submittedTestId].saveStatus = msg;
      saveStudentSession();
      $("saveStatusText").textContent = msg;
    }
  });

  $("retakeBtn").addEventListener("click", () => {
    const test = testsById[currentTestId];
    const label = test ? test.title : "đề này";
    if (!confirm(`Bạn muốn xóa bài làm đã lưu của ${label} để làm lại từ đầu chứ?`)) return;
    answersByTest[currentTestId] = {};
    submissionsByTest[currentTestId] = null;
    if (EF) EF.clearTimer(currentTestId);
    saveStudentSession();
    renderTestSelector();
    renderCurrentTest();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  // ---------- Admin (Server-Side Auth, Unlock + Per-Test Grading Manager, Scoreboard) ----------
  function extractCloudRowsFromPayload(data) {
    if (!data || data.status !== "ok" || !Array.isArray(data.results)) return null;
    if (!data.configSupported) {
      cloudConfigSupported = false;
      if ($("configUpgradeNotice") && adminUnlocked) $("configUpgradeNotice").classList.remove("hidden");
    } else {
      cloudConfigSupported = true;
      if ($("configUpgradeNotice")) $("configUpgradeNotice").classList.add("hidden");
    }
    const rows = data.multiTab ? data.results : data.results.filter((r) => Number(r.total) === TOTAL);
    return rows.map((r) => ({ ...r, source: "Cloud" }));
  }

  function mergeAndCacheResults(cloud) {
    const local = getLocalResults();
    const localById = {};
    local.forEach((item) => {
      if (item.id) localById[item.id] = item;
    });

    const seen = new Set();
    const merged = [];
    [...cloud, ...local].forEach((item) => {
      const key = item.id || `${item.testTitle || ""}-${item.name}-${item.timestamp}`;
      if (!seen.has(key)) {
        seen.add(key);
        const loc = item.id ? localById[item.id] : null;
        merged.push({
          ...item,
          testTitle: normalizeAdminTestLabel(item.testTitle || (loc && loc.testTitle), item.testId || (loc && loc.testId))
        });
      }
    });

    merged.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    cachedResults = merged;
    renderAdminTable();
  }

  $("adminPasscodeForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const entered = $("adminPasscodeInput").value.trim();
    if (!entered) return;

    const baseUrl = getAppsScriptUrl();
    if (!baseUrl) {
      $("passcodeError").textContent = "Chưa cấu hình URL Google Apps Script để xác thực.";
      $("passcodeError").classList.remove("hidden");
      return;
    }

    const btn = $("adminUnlockBtn");
    btn.disabled = true;
    btn.textContent = "Đang xác thực...";
    $("passcodeError").classList.add("hidden");

    try {
      const res = await fetch(`${buildSheetSyncUrl(baseUrl)}&passcode=${encodeURIComponent(entered)}&_t=${Date.now()}`);
      const data = await res.json();
      if (data && data.status === "ok" && Array.isArray(data.results)) {
        adminUnlocked = true;
        adminSessionPasscode = entered;
        $("adminPasscodeInput").value = "";
        $("adminLockCard").classList.add("hidden");
        $("adminDashboard").classList.remove("hidden");
        $("appsScriptUrlInput").value = baseUrl;
        renderAdminUnlockManager();
        fetchCloudConfigs();
        const cloudRows = extractCloudRowsFromPayload(data) || [];
        if (EF) EF.onAdminUnlocked(entered, data);
        mergeAndCacheResults(cloudRows);
      } else {
        $("passcodeError").textContent = "Passcode không đúng. Vui lòng thử lại.";
        $("passcodeError").classList.remove("hidden");
      }
    } catch {
      $("passcodeError").textContent = "Không thể kết nối máy chủ xác thực Google Sheets. Vui lòng thử lại.";
      $("passcodeError").classList.remove("hidden");
    } finally {
      btn.disabled = false;
      btn.textContent = "Mở khóa";
    }
  });

  $("lockAdminBtn").addEventListener("click", () => {
    adminUnlocked = false;
    adminSessionPasscode = "";
    cachedResults = [];
    if (EF) EF.onAdminLocked();
    $("adminDashboard").classList.add("hidden");
    $("adminLockCard").classList.remove("hidden");
  });

  function renderAdminUnlockManager() {
    const grid = $("adminUnlockGrid");
    if (!grid) return;
    grid.innerHTML = "";

    const nextLocked = testsList.find((t) => !unlockedTestIds.has(t.id));
    if (nextLocked) {
      $("unlockNextBtn").disabled = false;
      $("unlockNextBtn").textContent = `🔓 Mở khóa tiếp theo (${nextLocked.title})`;
    } else {
      $("unlockNextBtn").disabled = true;
      $("unlockNextBtn").textContent = `✓ Đã mở khóa đủ Test 1 – Test ${testsList.length}`;
    }

    testsList.forEach((t, idx) => {
      const isOpen = unlockedTestIds.has(t.id);
      const mode = getGradingModeForTest(t.id);
      const item = document.createElement("div");
      item.className = `unlock-item${isOpen ? " is-open" : ""}`;

      const topRow = document.createElement("div");
      topRow.className = "unlock-item-top";
      topRow.innerHTML = `
        <span class="unlock-badge ${isOpen ? "open" : "closed"}">${isOpen ? "Đang mở" : "Đang khóa 🔒"}</span>
        <span class="unlock-test-name">${escapeHtml(t.title)}</span>
        <span class="unlock-source-sub">${escapeHtml(t.sourceExam || t.adminTitle)}</span>
      `;
      item.appendChild(topRow);

      if (t.id === "test1") {
        const fixedBtn = document.createElement("button");
        fixedBtn.type = "button";
        fixedBtn.className = "btn btn-sm btn-secondary";
        fixedBtn.disabled = true;
        fixedBtn.textContent = "Mở mặc định";
        item.appendChild(fixedBtn);
      } else {
        const prevTest = testsList[idx - 1];
        const prevOpen = prevTest ? unlockedTestIds.has(prevTest.id) : true;
        const actionBtn = document.createElement("button");
        actionBtn.type = "button";
        if (isOpen) {
          actionBtn.className = "btn btn-sm btn-outline";
          actionBtn.textContent = `Khóa ${t.title}`;
          actionBtn.addEventListener("click", () => {
            const keep = testsList
              .slice(0, idx)
              .map((x) => x.id)
              .filter((id) => unlockedTestIds.has(id));
            saveUnlockedConfigToCloud(keep);
          });
        } else {
          actionBtn.className = `btn btn-sm ${prevOpen ? "btn-primary" : "btn-secondary"}`;
          actionBtn.textContent = prevOpen ? `🔓 Mở khóa ${t.title}` : `Mở đến ${t.title}`;
          actionBtn.addEventListener("click", () => {
            const openUpToHere = testsList.slice(0, idx + 1).map((x) => x.id);
            saveUnlockedConfigToCloud(openUpToHere);
          });
        }
        item.appendChild(actionBtn);
      }

      const gLbl = document.createElement("label");
      gLbl.className = "unlock-grading-label";
      gLbl.textContent = "Chế độ sau nộp bài:";
      const gSel = document.createElement("select");
      gSel.className = "unlock-grading-select";
      gSel.innerHTML = `
        <option value="right_wrong_only">✓/✗ Chỉ Đúng/Sai (Ẩn đáp án)</option>
        <option value="show_answers">👁️ Hiện đáp án đúng</option>
        <option value="score_only">🔢 Chỉ hiện tổng điểm</option>
      `;
      gSel.value = mode;
      gSel.addEventListener("change", () => {
        gradingModesByTest[t.id] = gSel.value;
        saveGradingModesToCloud(`chế độ đáp án cho ${t.title}`);
      });
      item.appendChild(gLbl);
      item.appendChild(gSel);

      grid.appendChild(item);
    });
  }

  $("unlockNextBtn").addEventListener("click", () => {
    const nextIdx = testsList.findIndex((t) => !unlockedTestIds.has(t.id));
    if (nextIdx !== -1) {
      saveUnlockedConfigToCloud(testsList.slice(0, nextIdx + 1).map((x) => x.id));
    }
  });

  $("resetToTest1Btn").addEventListener("click", () => {
    saveUnlockedConfigToCloud(["test1"]);
  });

  $("applyBulkGradingBtn").addEventListener("click", () => {
    const chosen = $("bulkGradingModeSelect").value;
    if (!VALID_GRADING_MODES.has(chosen)) return;
    testsList.forEach((t) => {
      gradingModesByTest[t.id] = chosen;
    });
    saveGradingModesToCloud("chế độ hiển thị đáp án cho cả 10 Test");
  });

  async function loadAdminResults() {
    if (!adminUnlocked || !adminSessionPasscode) return;
    if (!cachedResults.length) mergeAndCacheResults([]);
    let cloud = [];
    const baseUrl = getAppsScriptUrl();

    if (baseUrl) {
      try {
        const res = await fetch(`${buildSheetSyncUrl(baseUrl)}&passcode=${encodeURIComponent(adminSessionPasscode)}&_t=${Date.now()}`);
        const data = await res.json();
        if (data && data.status === "unauthorized") {
          $("lockAdminBtn").click();
          return;
        }
        const rows = extractCloudRowsFromPayload(data);
        if (rows !== null) {
          cloud = rows;
          if (EF) EF.applyCloudMetadata(data);
        }
      } catch {
        // Fallback to local cache
      }
    }

    mergeAndCacheResults(cloud);
  }

  function renderAdminTable() {
    const filterTest = $("adminTestFilter").value;
    const q = $("adminSearchInput").value.trim().toLowerCase();

    const filtered = cachedResults.filter((r) => {
      const label = normalizeAdminTestLabel(r.testTitle, r.testId);
      const matchTest = filterTest === "ALL" || label === filterTest;
      const matchName = String(r.name || "").toLowerCase().includes(q);
      return matchTest && matchName;
    });

    $("statTotalCount").textContent = filtered.length;
    if (filtered.length > 0) {
      const sum = filtered.reduce((acc, r) => acc + Number(r.score || 0), 0);
      const max = Math.max(...filtered.map((r) => Number(r.score || 0)));
      $("statAvgScore").textContent = `${(sum / filtered.length).toFixed(1)} / ${TOTAL}`;
      $("statMaxScore").textContent = `${max} / ${TOTAL}`;
    } else {
      $("statAvgScore").textContent = `0 / ${TOTAL}`;
      $("statMaxScore").textContent = `0 / ${TOTAL}`;
    }

    const tbody = $("resultsTableBody");
    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" class="empty-cell">Chưa có dữ liệu bài làm phù hợp.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered
      .map((r, idx) => {
        const dateStr = new Date(r.timestamp).toLocaleString("vi-VN");
        const pct = r.percentage ?? Math.round((Number(r.score) / TOTAL) * 100);
        const testLabel = normalizeAdminTestLabel(r.testTitle, r.testId);
        const dur = r.durationFormatted || (EF && r.durationSeconds ? EF.formatDurationCompact(r.durationSeconds) : "—");
        return `
          <tr>
            <td>${idx + 1}</td>
            <td><span class="test-pill-cell">${escapeHtml(testLabel)}</span></td>
            <td><strong>${escapeHtml(r.name)}</strong></td>
            <td><strong>${r.score} / ${r.total || TOTAL}</strong></td>
            <td>${pct}%</td>
            <td>${escapeHtml(dur)}</td>
            <td>${escapeHtml(dateStr)}</td>
            <td>${escapeHtml(r.source || "Local")}</td>
          </tr>
        `;
      })
      .join("");
  }

  $("adminTestFilter").addEventListener("change", renderAdminTable);
  $("adminSearchInput").addEventListener("input", renderAdminTable);
  $("refreshResultsBtn").addEventListener("click", () => {
    fetchCloudConfigs();
    loadAdminResults();
  });

  $("clearLocalBtn").addEventListener("click", () => {
    if (confirm("Xóa toàn bộ kết quả lưu cục bộ trên trình duyệt này?")) {
      localStorage.removeItem(STORAGE_KEY_RESULTS);
      loadAdminResults();
    }
  });

  $("exportCsvBtn").addEventListener("click", () => {
    const filterTest = $("adminTestFilter").value;
    const q = $("adminSearchInput").value.trim().toLowerCase();
    const rowsToExport = cachedResults.filter((r) => {
      const label = normalizeAdminTestLabel(r.testTitle, r.testId);
      const matchTest = filterTest === "ALL" || label === filterTest;
      const matchName = String(r.name || "").toLowerCase().includes(q);
      return matchTest && matchName;
    });
    if (rowsToExport.length === 0) {
      alert("Chưa có dữ liệu để xuất.");
      return;
    }

    const header = ["STT", "Bai Test (YBM 2026)", "Ho ten", "Diem", "Tong cau", "Ti le (%)", "Thoi luong", "Thoi gian", "Nguon"];
    const rows = rowsToExport.map((r, i) => [
      i + 1,
      sanitizeCsvCell(normalizeAdminTestLabel(r.testTitle, r.testId)),
      sanitizeCsvCell(r.name || ""),
      r.score,
      r.total || TOTAL,
      r.percentage ?? Math.round((Number(r.score) / TOTAL) * 100),
      sanitizeCsvCell(r.durationFormatted || (EF && r.durationSeconds ? EF.formatDurationCompact(r.durationSeconds) : "")),
      sanitizeCsvCell(new Date(r.timestamp).toLocaleString("vi-VN")),
      sanitizeCsvCell(r.source || "Local")
    ]);
    const csv = "\uFEFF" + [header.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ybm2026-part5-results-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  });

  $("saveSyncUrlBtn").addEventListener("click", () => {
    const val = $("appsScriptUrlInput").value.trim();
    if (val) {
      localStorage.setItem(STORAGE_KEY_SYNC_URL, val);
      $("syncSaveMsg").textContent = "Đã lưu URL Google Apps Script. Đang tải lại dữ liệu...";
    } else {
      localStorage.removeItem(STORAGE_KEY_SYNC_URL);
      $("syncSaveMsg").textContent = "Đã xóa URL cấu hình cục bộ (dùng mặc định từ config.js).";
    }
    fetchCloudConfigs();
    loadAdminResults();
  });

  $("copyGasCodeBtn").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(window.TOEIC_SHARED_GAS_CODE || "");
      $("syncSaveMsg").textContent = "✓ Đã sao chép mã Code.gs mới nhất!";
    } catch {
      $("syncSaveMsg").textContent = "Không thể sao chép tự động. Vui lòng mở file google-apps-script/Code.gs trong mã nguồn.";
    }
  });

  // Initialize
  loadCachedConfigs();
  loadStudentSession();
  renderTestSelector();
  renderCurrentTest();
  fetchCloudConfigs();
})();
