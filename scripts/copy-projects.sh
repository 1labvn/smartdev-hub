#!/bin/bash
# Copy projects from Windows Desktop to Mimi server
# Run this script with Git Bash

SSH_KEY="/c/Users/Kent/.ssh/id_ed25519"
SERVER="mimi@192.168.68.103"
DEST="/data/workspace"
SRC="/c/Users/Kent/Desktop"

PROJECTS=(
  "1LAB"
  "1LAB-Robots-App"
  "1LAB-Robots-iOS"
  "1LAB-Office"
  "1LAB-Office-SmartOffice"
  "1lab-photo"
  "1LAB-Photo-Album"
  "Rytaz"
  "Seagull"
  "Massage-chair"
  "greentouch-backend"
  "huyhoang-crm"
  "coloa"
  "preorder"
  "axel"
  "game pickleball"
  "robot cami"
  "AI Office"
)

for proj in "${PROJECTS[@]}"; do
  echo "=== Copying $proj ==="
  scp -r -i "$SSH_KEY" "$SRC/$proj" "$SERVER:$DEST/"
  echo "=== Done: $proj ==="
done

echo "All projects copied!"
