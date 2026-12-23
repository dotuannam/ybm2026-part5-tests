# Project Constitution: YBM 2026 TOEIC Reading Part 5 (Test 1 – Test 10)

## 1. Purpose & Principles
- Static, mobile-friendly TOEIC Reading Part 5 practice web app (`Test 1 – Test 10`, Questions `101–130`, `30` questions per test = `300` questions) sourced from **YBM 2026**.
- Zero data loss via anti-reload protection (`overscroll-behavior-y: contain`, `beforeunload`) and immediate per-click `localStorage` draft persistence.
- Zero frontend passcode exposure: Admin authentication, sequential test unlocking (`_AppConfig`), per-test post-submit grading modes (`_AppConfig`), score sync, and email notifications run strictly via Google Apps Script `Code.gs` v4.3.

## 2. Tech Stack & Quality Gate
- Vanilla HTML5, CSS3, ES2020 JavaScript deployed to GitHub Pages (`.nojekyll`).
- Must pass `verify-toeic-app.js` (`part5_multi`) with exit code `0`.
