@echo off
cd /d "%~dp0public"
echo Door Lock web app: http://localhost:8080  (close this window to stop)
start "" http://localhost:8080
python -m http.server 8080 || py -m http.server 8080 || npx --yes serve -l 8080 .
