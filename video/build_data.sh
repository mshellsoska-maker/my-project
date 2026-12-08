#!/bin/sh
# regenerate shots.json and web/data.js
cd "$(dirname "$0")" && python3 shots.py && node -e "const fs=require('fs');fs.writeFileSync('web/data.js','window.SHOTDATA='+fs.readFileSync('shots.json','utf8')+';')"
