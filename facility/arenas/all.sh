/tmp/bin/lune run build.luau /tmp/build/f6l.rbxl all.rbxl Toronto=TOR Philadelphia=PHI Edmonton=EDM Kyoto=KYO Northern=NOR Phoenix=PHX
for k in Toronto Philadelphia Edmonton Kyoto Northern Phoenix; do echo "== $k"; /tmp/bin/lune run check.luau all.rbxl $k | grep -vE "^(Fans spawn|Fans1)"; done
