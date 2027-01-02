# turns each finished set of keyframes into its clip
O=/mnt/project-files/fbl-facilities/home-arenas/video; mkdir -p "$O"
for x in "TOR:1 Toronto - The Grand Observatory" "PHX:6 Phoenix - The Temple of the Oracle" "EDM:3 Edmonton - The Hall of Kings" "PHI:2 Philadelphia - The Haunted Opera House" "NOR:5 Northern - The Black Hollow" "KYO:4 Kyoto - The Nine Tails Shrine"; do c=${x%%:*}; [ -f film/$c.done ] && continue
 L=179; [ $c = PHX -o $c = TOR ] && L=299; until [ -f film/$c/k$L.png ]; do sleep 5; done; sleep 4
 [ $c = TOR ] && bl/bin/python film.py TOR seat 1920 1080 12 >/dev/null 2>&1
 bl/bin/python warp.py $c && cp film/$c.mp4 "$O/${x#*:}.mp4" && touch film/$c.done && echo "$c DONE"
done; echo ALL
