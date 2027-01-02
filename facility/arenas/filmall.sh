for c in TOR PHX EDM PHI NOR KYO; do bl/bin/python film.py $c seat 1920 1080 12 2>&1 | grep -E "^$c|Error:"; done; echo ALLDONE
