# Feature Specification: YBM 2026 TOEIC Reading Part 5 (Test 1 – Test 10)

## 1. Scope
- **10 Tests** (`Test 1` – `Test 10` from **YBM 2026**), each containing **30 Incomplete Sentences** (Questions `101–130`).

## 2. Functional Requirements
1. **Student Flow**:
   - Name entry modal (`>= 2` characters) before test access.
   - Sequential test selector (`Test 1` unlocked by default; `Test 2 – Test 10` unlocked sequentially by Admin).
   - Start Gate (`▶ Bắt đầu làm bài`) with hidden duration timer.
   - Anti-reload protection (`overscroll-behavior-y: contain`, `beforeunload`, instant `localStorage` draft auto-save).
2. **Per-Test Configurable Post-Submit Grading Modes (Admin Controlled)**:
   - Admin configures each test (`Test 1` .. `Test 10`) individually or in bulk via `_AppConfig` (`ybm2026_part5_grading_modes`):
     - `show_answers`: Full answer-key reveal.
     - `right_wrong_only`: Right/Wrong-only per question (hides correct option, default).
     - `score_only`: Summary score (`X / 30`) only.
3. **Admin Suite**:
   - Server-authenticated passcode (`Code.gs` v4.3), Scoreboard + CSV export, Sequential Unlock & Per-Test Grading Manager, Email Notification ON/OFF toggle, and Teacher Review & 5-Color Highlighter (`#adminReviewPane`).
