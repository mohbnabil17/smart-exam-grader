@echo off
title Smart Exam Grader - المصحح الذكي
cd /d "D:\smart-exam-grader"
echo Starting Smart Exam Grader...
start "" cmd /c "timeout /t 3 /nobreak >nul && start http://localhost:5173"
npm run dev
pause
