import json,sys
B=[]
for p in json.load(open(f'out/{sys.argv[1]}.json'))['parts']:
    if p['nc'] or p['sh']=='Wedge': continue
    R=p['R'];s=p['size'];e=[sum(abs(R[i*3+k])*s[k] for k in range(3))/2 for i in(0,1,2)];B.append((p['pos'][0],p['pos'][2],e[0],e[2]))
for x,z,a,b in[(0,-580,1800,820),(0,580,1800,820),(-550,0,700,360),(550,0,700,360),(0,0,284,190)]:B.append((x,z,a/2,b/2))
m={(x,z) for x in range(-210,210) for z in range(-180,180) if not any(abs(x+.5-c[0])<c[2] and abs(z+.5-c[1])<c[3] for c in B)}
while m:
    st=[m.pop()];g=list(st)
    while st:
        x,z=st.pop()
        for d in((1,0),(-1,0),(0,1),(0,-1)):
            q=(x+d[0],z+d[1])
            if q in m:m.remove(q);st.append(q);g.append(q)
    print(len(g),'x',min(q[0] for q in g),max(q[0] for q in g),'z',min(q[1] for q in g),max(q[1] for q in g))
