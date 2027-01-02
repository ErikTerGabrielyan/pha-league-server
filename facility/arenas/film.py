import bpy,json,sys,math,numpy as np,time,os
from mathutils import Vector
from PIL import Image,ImageFilter
code,cams,W,H,SPP=sys.argv[1],sys.argv[2].split('+'),int(sys.argv[3]),int(sys.argv[4]),int(sys.argv[5]);tag=sys.argv[6] if len(sys.argv)>6 else ''
A=json.load(open(f'/tmp/ar/out/{code}.json'));core=json.load(open('/tmp/ar/core.json'));E=A['env'];C=A['colors']
bpy.ops.wm.read_factory_settings(use_empty=True);S=bpy.context.scene
def lin(h):
    if isinstance(h,(list,tuple)):v=np.array(h[:3],float)
    else:
        h=h.lstrip('#');h=''.join(c*2 for c in h) if len(h)==3 else h;v=np.array([int(h[i:i+2],16)/255 for i in(0,2,4)])
    return np.where(v<=.04045,v/12.92,((v+.055)/1.055)**2.4)
KN=['Brick','Slate','Cobblestone','Wood','WoodPlanks','Marble','Sandstone','Concrete','Metal','Grass','Snow','Fabric','Basalt','ClayRoofTiles','SmoothPlastic','Neon','Glass']
# ---- primitive templates: verts, polygons (quads/tris)
def box():
    v=np.array([[x,y,z] for x in(-.5,.5) for y in(-.5,.5) for z in(-.5,.5)]);f=[[0,1,3,2],[4,6,7,5],[0,4,5,1],[2,3,7,6],[0,2,6,4],[1,5,7,3]];return v,f,0
def wedge():
    v=np.array([[-.5,-.5,-.5],[.5,-.5,-.5],[.5,-.5,.5],[-.5,-.5,.5],[-.5,.5,.5],[.5,.5,.5]]);return v,[[0,1,2,3],[3,2,5,4],[0,4,5,1],[0,3,4],[1,5,2]],0
def sph(n,m):
    v=[[0,.5,0]];
    for i in range(1,m):
        a=math.pi*i/m
        for j in range(n):b=2*math.pi*j/n;v.append([.5*math.sin(a)*math.cos(b),.5*math.cos(a),.5*math.sin(a)*math.sin(b)])
    v.append([0,-.5,0]);f=[];g=lambda i,j:1+(i-1)*n+j%n
    for j in range(n):
        f.append([0,g(1,j+1),g(1,j)]);f.append([len(v)-1,g(m-1,j),g(m-1,j+1)])
        for i in range(1,m-1):f.append([g(i,j),g(i,j+1),g(i+1,j+1),g(i+1,j)])
    return np.array(v),f,1
def cyl(n):
    v=[];
    for x in(-.5,.5):
        for j in range(n):b=2*math.pi*j/n;v.append([x,.5*math.cos(b),.5*math.sin(b)])
    f=[[j,(j+1)%n,n+(j+1)%n,n+j] for j in range(n)]+[list(range(n))[::-1],[n+j for j in range(n)]];return np.array(v),f,2
T={'Block':box(),'Wedge':wedge(),'Ball':sph(14,9),'Ellip':sph(16,10),'Cylinder':cyl(22),'FB':sph(7,5)}
bins={}
def add(sh,pos,size,R,col,m,t):bins.setdefault((m,round(t,2)),[]).append((sh,pos,size,R,lin(col)))
signs=[]
T['Truss']=T['Block']
for p in A['parts']:
    if p.get('sign'):signs.append(p);continue
    add('FB' if p['g']=='Crowd' and p['sh']=='Ball' else p['sh'],p['pos'],p['size'],p['R'],p['c'],p['m'],p['t'])
I=[1,0,0,0,1,0,0,0,1]
for c in core:
    g=c['g']
    x,y,z,*r=c['cf'];pos=[x+262.8,y-821.4,z-114.5];col=c['col'];m=c['m'].split('.')[-1];m=m if m in KN else 'SmoothPlastic';s=c['s'];sh='Wedge' if c['c']=='WedgePart' else 'Cylinder' if 'Cylinder' in c['sh'] else 'Ball' if 'Ball' in c['sh'] else 'Block'
    def hl(h):return [int(h[i:i+2],16)/255 for i in(1,3,5)]
    if g=='posts':col=hl(C['post']) if x<-262 else [.92,.94,.96]
    if g=='colours':col=hl(C['a'])
    if g=='mid':col=hl(C['b'])
    if g=='field' and m=='Concrete':col=hl(C['wall'])
    if g.startswith('bench') and m!='Glass' and c['t']<.1 and c['col'][0]<.35:col=hl(C['box'])
    if g=='vb':
        if c['n']=='Screen':signs.append(dict(sign='screen',pos=[pos[0]-math.copysign(.3,pos[0]),pos[1],pos[2]],size=[149,49,1],R=None,sg=math.copysign(1,pos[0])));continue
        if c['n'].startswith('Leg'):continue
        col=[.05,.05,.08]
    if g=='ribbon':col=[.05,.05,.07] if 'Back' in c['n'] else hl(C['a'] if code not in('NOR','PHI') else C['b'])
    add(sh,pos,s,r,col,m,c['t'] if c['t']>.05 else 0)
for x,z,a,b in[(0,-580,1800,820),(0,580,1800,820),(-550,0,700,360),(550,0,700,360),(-165,-140,80,60),(-165,140,80,60),(165,-140,80,60),(165,140,80,60)]:add('Block',[x,55.5 if a>90 else 37,z],[a,2 if a>90 else 36,b],I,E['ground'],E['gm'],0)
add('Block',[0,-2,0],[420,1,360],I,E['ground'],E['gm'],0)
# ---- materials
def nt(name):
    M=bpy.data.materials.new(name);M.use_nodes=True;n=M.node_tree;n.nodes.clear();return M,n
def fogwrap(n,sh,out):
    cam=n.nodes.new('ShaderNodeCameraData');mr=n.nodes.new('ShaderNodeMapRange');mr.inputs[1].default_value=330;mr.inputs[2].default_value=1500;mr.inputs[3].default_value=0;mr.inputs[4].default_value=.85
    lp=n.nodes.new('ShaderNodeLightPath');mu=n.nodes.new('ShaderNodeMath');mu.operation='MULTIPLY';em=n.nodes.new('ShaderNodeEmission');em.inputs[0].default_value=(*lin(E['fog']),1);em.inputs[1].default_value=.9;mx=n.nodes.new('ShaderNodeMixShader')
    l=n.links.new;l(cam.outputs['View Distance'],mr.inputs[0]);l(mr.outputs[0],mu.inputs[0]);l(lp.outputs['Is Camera Ray'],mu.inputs[1]);l(mu.outputs[0],mx.inputs[0]);l(sh,mx.inputs[1]);l(em.outputs[0],mx.inputs[2]);l(mx.outputs[0],out.inputs[0])
def mat(m,t):
    M,n=nt(f'{m}{t}');N=n.nodes.new;l=n.links.new;out=N('ShaderNodeOutputMaterial');at=N('ShaderNodeVertexColor');at.layer_name='col'
    if m=='Neon':
        e=N('ShaderNodeEmission');l(at.outputs[0],e.inputs[0]);lp=N('ShaderNodeLightPath');mr=N('ShaderNodeMapRange');mr.inputs[3].default_value=5.0;mr.inputs[4].default_value=1.15;l(lp.outputs['Is Camera Ray'],mr.inputs[0]);l(mr.outputs[0],e.inputs[1]);sh=e.outputs[0]
    else:
        b=N('ShaderNodeBsdfPrincipled');uv=N('ShaderNodeUVMap');geo=N('ShaderNodeNewGeometry');val=None;bump=.0
        b.inputs['Roughness'].default_value={'Metal':.3,'Marble':.28,'Glass':.08,'SmoothPlastic':.5,'ClayRoofTiles':.45,'Basalt':.6,'Slate':.7}.get(m,.9);b.inputs['Metallic'].default_value=.75 if m=='Metal' else 0
        def noise(sc,vec=None,det=5,ro=.6,st=None):
            x=N('ShaderNodeTexNoise');x.inputs['Scale'].default_value=sc;x.inputs['Detail'].default_value=det;x.inputs['Roughness'].default_value=ro;src=vec or geo.outputs['Position']
            if st:mp=N('ShaderNodeMapping');mp.inputs['Scale'].default_value=st;l(src,mp.inputs[0]);src=mp.outputs[0]
            l(src,x.inputs['Vector']);return x.outputs[0]
        def rng(v,a,bb,lo=.3,hi=.7):
            r=N('ShaderNodeMapRange');r.inputs[1].default_value=lo;r.inputs[2].default_value=hi;r.inputs[3].default_value=a;r.inputs[4].default_value=bb;l(v,r.inputs[0]);return r.outputs[0]
        def mul(a,bb):
            x=N('ShaderNodeMath');x.operation='MULTIPLY';l(a,x.inputs[0]);l(bb,x.inputs[1]);return x.outputs[0]
        def brick(w,h,mo,off=.5,c1=.75,c2=1.1,cm=.45):
            x=N('ShaderNodeTexBrick');x.offset=off;x.inputs['Scale'].default_value=1;x.inputs['Brick Width'].default_value=w;x.inputs['Row Height'].default_value=h;x.inputs['Mortar Size'].default_value=mo;x.inputs['Mortar Smooth'].default_value=.3
            for i,q in((1,c1),(2,c2),(3,cm)):x.inputs[i].default_value=(q,q,q,1)
            l(uv.outputs[0],x.inputs[0]);return x.outputs[0]
        if m=='Brick':val=mul(brick(5,2.1,.16),rng(noise(.35),.85,1.12));bump=.5
        elif m=='Slate':val=rng(noise(.16,st=(1,1,3)),.6,1.2);bump=.5
        elif m=='Cobblestone':
            x=N('ShaderNodeTexVoronoi');x.feature='DISTANCE_TO_EDGE';x.inputs['Scale'].default_value=.33;l(geo.outputs['Position'],x.inputs['Vector']);val=mul(rng(x.outputs[0],.45,1.05,0,.14),rng(noise(.4),.8,1.15));bump=.6
        elif m=='Wood':val=rng(noise(.5,uv.outputs[0],st=(.15,2,1)),.7,1.2);bump=.2
        elif m=='WoodPlanks':val=mul(brick(16,1.9,.09,.37,.82,1.12,.4),rng(noise(.5,uv.outputs[0],st=(.15,2.5,1)),.8,1.15));bump=.35
        elif m=='Marble':
            a=noise(.05,det=8,ro=.62);val=mul(rng(noise(.12),.9,1.08),rng(a,.72,1.03,.47,.5));bump=0
        elif m=='Sandstone':val=mul(brick(11,5,.12,.5,.9,1.06,.68),rng(noise(.2,st=(1,1,3.5)),.84,1.14));bump=.3
        elif m=='Concrete':val=rng(noise(.25),.84,1.1);bump=.1
        elif m=='Metal':val=rng(noise(.4,uv.outputs[0],st=(.2,3,1)),.88,1.08)
        elif m=='Grass':val=mul(rng(noise(1.6,det=6),.62,1.3),rng(noise(.05),.86,1.12));bump=.5
        elif m=='Snow':val=rng(noise(.1),.93,1.03);bump=.15
        elif m=='Fabric':val=rng(noise(.14,st=(2.2,2.2,.35)),.85,1.12);bump=.35
        elif m=='Basalt':val=rng(noise(.1,det=8,ro=.68),.45,1.5);bump=.9
        elif m=='ClayRoofTiles':val=mul(brick(2,2.2,.1,.5,.85,1.15,.5),rng(noise(.3),.9,1.1));bump=.6
        if val is not None:
            mx=N('ShaderNodeVectorMath');mx.operation='SCALE';l(at.outputs[0],mx.inputs[0]);l(val,mx.inputs['Scale']);l(mx.outputs[0],b.inputs['Base Color'])
            if bump:bm=N('ShaderNodeBump');bm.inputs['Strength'].default_value=bump;bm.inputs['Distance'].default_value=.6;l(val,bm.inputs['Height']);l(bm.outputs[0],b.inputs['Normal'])
        else:l(at.outputs[0],b.inputs['Base Color'])
        if m=='Glass':l(at.outputs[0],b.inputs['Emission Color']);b.inputs['Emission Strength'].default_value=.55
        sh=b.outputs[0]
    if t>0:tr=N('ShaderNodeBsdfTransparent');mx=N('ShaderNodeMixShader');mx.inputs[0].default_value=t;l(sh,mx.inputs[1]);l(tr.outputs[0],mx.inputs[2]);sh=mx.outputs[0]
    fogwrap(n,sh,out);return M
# ---- merged meshes
Z=np.array([[1,0,0],[0,0,-1],[0,1,0]],float)
def build(key,L):
    V=[];Fl=[];Fs=[];Cc=[];Sm=[];UV=[];o=0
    for sh,pos,size,R,col in L:
        v,f,sm=T[sh];w=((v*np.array(size))@np.array(R,float).reshape(3,3).T+np.array(pos))@Z.T;V.append(w)
        for fi in f:
            Fl.extend(o+i for i in fi);Fs.append(len(fi));Sm.append(sm==1 or(sm==2 and len(fi)==4));p=w[fi];nn=np.cross(p[1]-p[0],p[2]-p[0]);q=np.linalg.norm(nn);nn=nn/q if q>1e-9 else np.array([0,0,1.]);t=np.cross([0,0,1.],nn);ln=np.linalg.norm(t);t=t/ln if ln>.25 else np.array([1.,0,0]);b=np.cross(nn,t);UV.append(np.stack([p@t,p@b],1));Cc.extend([(*col,1)]*len(fi))
        o+=len(v)
    V=np.concatenate(V);me=bpy.data.meshes.new(str(key));me.vertices.add(len(V));me.vertices.foreach_set('co',V.ravel().astype('f4'));me.loops.add(len(Fl));me.loops.foreach_set('vertex_index',np.array(Fl,'i4'));me.polygons.add(len(Fs));st=np.concatenate([[0],np.cumsum(Fs)[:-1]]);me.polygons.foreach_set('loop_start',st.astype('i4'));me.update(calc_edges=True);me.polygons.foreach_set('use_smooth',np.array(Sm))
    u=me.uv_layers.new(name='UV');u.data.foreach_set('uv',np.concatenate(UV).ravel().astype('f4'));c=me.color_attributes.new('col','FLOAT_COLOR','CORNER');c.data.foreach_set('color',np.array(Cc,'f4').ravel());me.validate();ob=bpy.data.objects.new(str(key),me);S.collection.objects.link(ob);me.materials.append(mat(*key));return ob
t0=time.time()
for k,L in bins.items():build(k,L)
# ---- signs
sm={}
def smat(s):
    if s in sm:return sm[s]
    M,n=nt('sign'+s);N=n.nodes.new;l=n.links.new;out=N('ShaderNodeOutputMaterial');im=N('ShaderNodeTexImage');im.image=bpy.data.images.load(f'/tmp/ar/tex/{code}-{s}.png');e=N('ShaderNodeEmission');l(im.outputs[0],e.inputs[0]);glow={'screen':1.5,'glassEDM':1.5,'shoji':1.3,'star':2.5,'logo':.9}.get(s,.28);e.inputs[1].default_value=glow;b=N('ShaderNodeBsdfDiffuse');l(im.outputs[0],b.inputs[0]);ad=N('ShaderNodeAddShader');l(e.outputs[0],ad.inputs[0]);l(b.outputs[0],ad.inputs[1]);tr=N('ShaderNodeBsdfTransparent');mx=N('ShaderNodeMixShader');l(im.outputs[1],mx.inputs[0]);l(tr.outputs[0],mx.inputs[1]);l(ad.outputs[0],mx.inputs[2]);l(mx.outputs[0],out.inputs[0]);sm[s]=M;return M
for i,p in enumerate(signs):
    w,h=p['size'][0]/2,p['size'][1]/2
    if p['R'] is None:sg=p['sg'];X=np.array([0,0,sg]);Y=np.array([0,1,0.])
    else:
        R=np.array(p['R']).reshape(3,3);X,Y=R[:,0],R[:,1];nz=R[:,2];c=np.array(p['pos'])
        if np.dot(np.cross(X,Y),-np.array([c[0],0,c[2]]))<0 and p['sign']!='star':X=-X
    c=np.array(p['pos'],float);n_=np.cross(X,Y);c=c+n_*.35
    vs=[(c-X*w-Y*h),(c+X*w-Y*h),(c+X*w+Y*h),(c-X*w+Y*h)];me=bpy.data.meshes.new('s');me.from_pydata([tuple(Z@v) for v in vs],[],[(0,1,2,3)]);u=me.uv_layers.new()
    for q,uvv in enumerate([(0,0),(1,0),(1,1),(0,1)]):u.data[q].uv=uvv
    me.materials.append(smat(p['sign']));S.collection.objects.link(bpy.data.objects.new('s',me))
print('built',round(time.time()-t0,1),flush=True)
# ---- sky
w=bpy.data.worlds.new('w');S.world=w;w.use_nodes=True;n=w.node_tree;n.nodes.clear();N=n.nodes.new;l=n.links.new;tc=N('ShaderNodeTexCoord');sp=N('ShaderNodeSeparateXYZ');l(tc.outputs['Generated'],sp.inputs[0]);cr=N('ShaderNodeValToRGB');l(sp.outputs[2],cr.inputs[0]);r=cr.color_ramp;r.elements[0].position=.0;r.elements[0].color=(*lin(E['hor']),1);r.elements[1].position=.62;r.elements[1].color=(*lin(E['top']),1);e1=r.elements.new(.24);e1.color=(*lin(E['mid']),1)
no=N('ShaderNodeTexNoise');mp=N('ShaderNodeMapping');mp.inputs['Scale'].default_value=(1,1,3.4);l(tc.outputs['Generated'],mp.inputs[0]);l(mp.outputs[0],no.inputs['Vector']);no.inputs['Scale'].default_value=3.2;no.inputs['Detail'].default_value=9;no.inputs['Roughness'].default_value=.58;mr=N('ShaderNodeMapRange');mr.inputs[1].default_value=.5;mr.inputs[2].default_value=.74;mr.inputs[4].default_value=.55;l(no.outputs[0],mr.inputs[0]);mx=N('ShaderNodeMix');mx.data_type='RGBA';l(mr.outputs[0],mx.inputs[0]);l(cr.outputs[0],mx.inputs[6]);cc=lin(E['hor'])*.55+np.array([.45]*3)*(1 if E['stars']==0 else .25);mx.inputs[7].default_value=(*cc,1)
bg=N('ShaderNodeBackground');l(mx.outputs[2],bg.inputs[0]);day=E['stars']==0;bg.inputs[1].default_value=.95 if day else .8;last=bg.outputs[0]
if E['stars']>0:
    vo=N('ShaderNodeTexVoronoi');vo.inputs['Scale'].default_value=150;l(tc.outputs['Generated'],vo.inputs['Vector']);m2=N('ShaderNodeMapRange');m2.inputs[1].default_value=.11;m2.inputs[2].default_value=.03;m2.inputs[4].default_value=3.2*E['stars'];l(vo.outputs[0],m2.inputs[0]);m3=N('ShaderNodeMath');m3.operation='MULTIPLY';l(m2.outputs[0],m3.inputs[0]);m4=N('ShaderNodeMapRange');m4.inputs[1].default_value=.05;m4.inputs[2].default_value=.4;l(sp.outputs[2],m4.inputs[0]);l(m4.outputs[0],m3.inputs[1]);b2=N('ShaderNodeBackground');b2.inputs[0].default_value=(1,.95,.9,1);l(m3.outputs[0],b2.inputs[1]);ad=N('ShaderNodeAddShader');l(last,ad.inputs[0]);l(b2.outputs[0],ad.inputs[1]);last=ad.outputs[0]
amb=N('ShaderNodeBackground');hs=lin(E['hemiS']);amb.inputs[0].default_value=(*hs,1);amb.inputs[1].default_value=.6 if day else .34;lp=N('ShaderNodeLightPath');ms=N('ShaderNodeMixShader');l(lp.outputs['Is Camera Ray'],ms.inputs[0]);l(amb.outputs[0],ms.inputs[1]);l(last,ms.inputs[2]);ow=N('ShaderNodeOutputWorld');l(ms.outputs[0],ow.inputs[0])
def b3(p):return Vector((p[0],-p[2],p[1]))
su=bpy.data.lights.new('sun','SUN');su.energy=E['sunI']*(1.55 if day else 1.0);su.color=tuple(lin(E['sun']));su.angle=.02;so=bpy.data.objects.new('sun',su);so.rotation_euler=(b3(E['sunP'])).to_track_quat('Z','Y').to_euler();S.collection.objects.link(so)
if E['flood']>.4:
    for x in(-1,1):
        for z in(-1,1):
            q=bpy.data.lights.new('f','SPOT');q.energy=E['flood']*2.3e5;q.color=(1,.95,.86);q.spot_size=1.25;q.spot_blend=.6;q.shadow_soft_size=5;o=bpy.data.objects.new('f',q);o.location=b3((x*128,104,z*104));d=b3((x*25,0,z*15))-o.location;o.rotation_euler=d.to_track_quat('-Z','Y').to_euler();S.collection.objects.link(o)
for L in A['lights']:
    q=bpy.data.lights.new('p','POINT');q.energy=L['i']*6.5e4*(L['d']/100)**1.0;q.color=tuple(lin(L['c']));q.shadow_soft_size=5;o=bpy.data.objects.new('p',q);o.location=b3(L['p']);o.visible_camera=False;S.collection.objects.link(o)
cam=bpy.data.objects.new('c',bpy.data.cameras.new('c'));S.collection.objects.link(cam);S.camera=cam;cam.data.clip_end=4000
S.render.engine='CYCLES';cy=S.cycles;cy.device='CPU';cy.samples=SPP;cy.use_denoising=True;cy.denoiser='OPENIMAGEDENOISE';cy.use_adaptive_sampling=True;cy.adaptive_threshold=.03;cy.max_bounces=4;cy.diffuse_bounces=2;cy.glossy_bounces=2;cy.transparent_max_bounces=10;cy.sample_clamp_indirect=4;cy.caustics_reflective=False;cy.caustics_refractive=False;S.render.use_persistent_data=True
S.render.resolution_x=W;S.render.resolution_y=H;S.view_settings.view_transform='AgX';S.view_settings.look='AgX - Medium High Contrast';S.view_settings.exposure=float(E.get('exp',.35))

P0,P1,T0,T1,FOV=json.load(open('/tmp/ar/paths.json'))[code];NF=420 if code=='TOR' else 300 if code=='PHX' or tag else 180;STEP=20 if tag!='prev' else 299
def cams_at(f):
    s=f/(NF-1);s=s*.72+.28*(s*s*(3-2*s));return [a+(b-a)*s for a,b in zip(P0,P1)],[a+(b-a)*s for a,b in zip(T0,T1)]
od=f'/tmp/ar/film/{code}{tag}';os.makedirs(od,exist_ok=True)
# geometry for the in-between frames
TV=[];TF=[];o=0
for ob in S.objects:
    if ob.type!='MESH':continue
    me=ob.data
    if me.materials and me.materials[0].name.startswith(('signstar','signlogo')):continue
    if ob.name.startswith("('") and float(eval(ob.name.split('.00')[0] if ob.name.count(')')>1 else ob.name)[1])>.8:continue
    me.calc_loop_triangles();v=np.empty(len(me.vertices)*3,'f4');me.vertices.foreach_get('co',v);f=np.empty(len(me.loop_triangles)*3,'i4');me.loop_triangles.foreach_get('vertices',f);TV.append(v.reshape(-1,3));TF.append(f.reshape(-1,3)+o);o+=len(me.vertices)
np.savez(od+'/geo.npz',v=np.concatenate(TV),f=np.concatenate(TF))
S.render.image_settings.file_format='PNG';cam.data.lens_unit='FOV';cam.data.sensor_fit='VERTICAL';cam.data.angle=math.radians(FOV);cy.use_adaptive_sampling=False;cy.samples=SPP;mats={}
keys=sorted(set(list(range(0,NF,STEP))+[NF-1]))
def setcam(f):
    a,b=cams_at(f);cam.location=b3(a);cam.rotation_euler=(b3(b)-cam.location).to_track_quat('-Z','Y').to_euler();bpy.context.view_layer.update()
for f in range(NF):setcam(f);mats[f]=[list(r_) for r_ in cam.matrix_world]
json.dump(dict(m=mats,keys=keys,fov=FOV,W=W,H=H),open(od+'/cam.json','w'))
for f in keys:
    fn=f'{od}/k{f:03d}.png'
    if os.path.exists(fn):continue
    setcam(f);t=time.time();S.render.filepath=fn;bpy.ops.render.render(write_still=True);print(code,f,round(time.time()-t,1),flush=True)
print(code,'KEYS',flush=True)
