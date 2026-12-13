@echo off
title InferBench
set PORT=8899
echo Starting InferBench on http://127.0.0.1:8899
start "" http://127.0.0.1:8899
node "%~dp0serve.mjs"
pause
