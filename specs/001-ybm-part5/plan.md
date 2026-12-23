# Technical Plan: YBM 2026 TOEIC Reading Part 5 (Test 1 – Test 10)

- **`config.js`**: `window.APP_CONFIG` (`SHEET_NAME: "YBM2026_Part 5_Tests 1-10_30Qs"`, `CONFIG_KEY: "ybm2026_part5_unlocked_tests"`, `GRADING_CONFIG_KEY: "ybm2026_part5_grading_modes"`, `DEFAULT_GRADING_MODE: "right_wrong_only"`, zero passcode).
- **`data.js`**: `part5_multi` schema (`window.TEST_META` + `window.ALL_TESTS` with 10 tests × 30 questions `101–130`).
- **`index.html`, `styles.css`, `app.js`**: Multi-test selector, 2-column question cards, anti-reload & instant `localStorage` draft saving, 3-mode post-submit grading renderer, Admin Unlock + Per-Test Grading Manager, Scoreboard, and `#adminReviewPane`.
