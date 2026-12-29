import bpy, math, numpy as np, sys, time
from mathutils import Vector
def lin(h):
    c=[int(h[i:i+2],16)/255 for i in (1,3,5)]
    return tuple((x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4) for x in c)+(1,)
GOLD,BLUE,NAVY,WHITE=map(lin,('#FFBE0F','#005BCB','#0B2E66','#FFFFFF'))
def reset(res=(900,900),samples=40,transp=True):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s=bpy.context.scene; s.render.engine='CYCLES'; c=s.cycles
    c.samples=samples; c.use_denoising=True; c.adaptive_threshold=.03; c.max_bounces=10; c.transparent_max_bounces=16; c.caustics_refractive=False; c.caustics_reflective=False; c.sample_clamp_indirect=4
    s.render.resolution_x,s.render.resolution_y=res; s.render.film_transparent=transp; s.render.use_persistent_data=True
    s.view_settings.view_transform='Standard'; s.render.image_settings.file_format='PNG'; s.render.image_settings.color_mode='RGBA'
    w=bpy.data.worlds.new('w'); s.world=w; w.use_nodes=True; return s
def world(col='#DCE9FF',k=.55):
    b=bpy.context.scene.world.node_tree.nodes['Background']; b.inputs[0].default_value=lin(col); b.inputs[1].default_value=k
def mat(name,col,rough=.35,**k):
    m=bpy.data.materials.new(name); m.use_nodes=True; p=m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value=col; p.inputs['Roughness'].default_value=rough
    for a,v in k.items(): p.inputs[a.replace('_',' ')].default_value=v
    return m
def light(loc,size,power,col='#FFFFFF',target=(0,0,0),sy=None,vis=True):
    L=bpy.data.lights.new('l','AREA'); L.energy=power; L.color=lin(col)[:3]; L.shape='RECTANGLE'; L.size=size; L.size_y=sy or size
    o=bpy.data.objects.new('l',L); bpy.context.collection.objects.link(o); o.location=loc
    o.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); o.visible_glossy=vis; o.visible_camera=False; return o
def cam(loc,target=(0,0,0),lens=85,fstop=None,focus=None):
    c=bpy.data.cameras.new('c'); c.lens=lens; o=bpy.data.objects.new('c',c); bpy.context.collection.objects.link(o); o.location=loc
    o.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); bpy.context.scene.camera=o
    if fstop: c.dof.use_dof=True; c.dof.aperture_fstop=fstop; c.dof.focus_distance=focus
    return o
def mesh(name,v,f,m=None,smooth=True):
    me=bpy.data.meshes.new(name); me.from_pydata([tuple(x) for x in v],[],f); me.update()
    if smooth: me.shade_smooth()
    o=bpy.data.objects.new(name,me); bpy.context.collection.objects.link(o)
    if m: me.materials.append(m)
    return o
def lathe(name,prof,m,n=192):
    P=np.array(prof,float); k=len(P); v=[]
    for i in range(n):
        a=2*math.pi*i/n; v+=[(r*math.cos(a),r*math.sin(a),z) for r,z in P]
    f=[(i*k+j,((i+1)%n)*k+j,((i+1)%n)*k+j+1,i*k+j+1) for i in range(n) for j in range(k-1)]
    return mesh(name,v,f,m)
def golf(m,r=1.0):
    t=(1+5**.5)/2; V=[(-1,t,0),(1,t,0),(-1,-t,0),(1,-t,0),(0,-1,t),(0,1,t),(0,-1,-t),(0,1,-t),(t,0,-1),(t,0,1),(-t,0,-1),(-t,0,1)]
    F=[(0,11,5),(0,5,1),(0,1,7),(0,7,10),(0,10,11),(1,5,9),(5,11,4),(11,10,2),(10,7,6),(7,1,8),(3,9,4),(3,4,2),(3,2,6),(3,6,8),(3,8,9),(4,9,5),(2,4,11),(6,2,10),(8,6,7),(9,8,1)]
    V=np.array(V,float); V/=np.linalg.norm(V[0]); pts=set(); q=6
    for a,b,c in F:
        for i in range(q+1):
            for j in range(q+1-i):
                p=(V[a]*i+V[b]*j+V[c]*(q-i-j))/q; p/=np.linalg.norm(p); pts.add(tuple(np.round(p,5)))
    C=np.array(list(pts))
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=8,radius=1); o=bpy.context.object; me=o.data
    n=len(me.vertices); co=np.empty(n*3); me.vertices.foreach_get('co',co); co=co.reshape(-1,3); co/=np.linalg.norm(co,axis=1)[:,None]
    out=np.empty_like(co); R=.098
    for i in range(0,n,20000):
        d=np.arccos(np.clip(co[i:i+20000]@C.T,-1,1)).min(1); x=np.clip(d/R,0,1); out[i:i+20000]=co[i:i+20000]*(1-.021*(1-x**2.6)**1.15)[:,None]
    me.vertices.foreach_set('co',(out*r).ravel()); me.update(); me.shade_smooth(); me.materials.append(m); return o
def tee(m):
    p=[(0,-3.2),(.03,-3.1),(.13,-2.7),(.135,-1.75),(.15,-1.5),(.24,-1.22),(.42,-1.02),(.47,-.96),(.475,-.925),(.45,-.905),(.40,-.93),(.2,-1.0),(0,-1.02)]
    # smooth profile
    P=np.array(p); t=np.linspace(0,1,len(P)); T=np.linspace(0,1,90); P=np.stack([np.interp(T,t,P[:,i]) for i in (0,1)],1)
    for _ in range(6): P[1:-1]=(P[:-2]+2*P[1:-1]+P[2:])/4
    return lathe('tee',P,m)
def slab(z0,z1,m,bev=.024):
    """sphere slice between heights, with softened edges"""
    r=lambda z: math.sqrt(max(0,1-z*z)); P=[]
    if z0>-1: 
        rr=r(z0+bev); P+=[(0,z0),(rr-bev,z0)]+[(rr-bev+bev*math.sin(a),z0+bev-bev*math.cos(a)) for a in np.linspace(.2,1.35,6)]; a0=z0+bev
    else: a0=-1
    a1=z1-bev if z1<1 else 1
    P+=[(r(math.sin(t)),math.sin(t)) for t in np.linspace(math.asin(a0),math.asin(a1),90)]
    if z1<1:
        rr=r(z1-bev); P+=[(rr-bev+bev*math.cos(a),z1-bev+bev*math.sin(a)) for a in np.linspace(.2,1.35,6)]+[(rr-bev,z1),(0,z1)]
    return lathe('slab',P,m)
def tube(name,pts,rad,m,sx=1.0,n=64,sub=200,sm=0):
    """Catmull sweep in the XZ plane with varying radius; sx flattens Y"""
    P=np.array(pts,float); R=np.array(rad,float); k=len(P); T=np.linspace(0,k-1,sub); 
    from numpy import interp
    def cr(A):
        out=[]
        for t in T:
            i=min(int(t),k-2); u=t-i; p0=A[max(i-1,0)];p1=A[i];p2=A[i+1];p3=A[min(i+2,k-1)]
            out.append(.5*((2*p1)+(-p0+p2)*u+(2*p0-5*p1+4*p2-p3)*u*u+(-p0+3*p1-3*p2+p3)*u**3))
        return np.array(out)
    Q=cr(P); r=np.maximum(cr(R),0.0005); 
    for _ in range(sm): r[3:-1]=(r[2:-2]+2*r[3:-1]+r[4:])/4
    d=np.gradient(Q,axis=0); d/=np.linalg.norm(d,axis=1)[:,None]; y=np.array([0,1,0.]); v=[]
    for q,rr,dd in zip(Q,r,d):
        s=np.cross(dd,y); s/=np.linalg.norm(s); yy=np.cross(s,dd)
        for a in np.linspace(0,2*math.pi,n,endpoint=False): v.append(q+rr*(s*math.cos(a)+yy*math.sin(a)*sx))
    f=[(i*n+j,i*n+(j+1)%n,(i+1)*n+(j+1)%n,(i+1)*n+j) for i in range(sub-1) for j in range(n)]
    f+=[tuple(range(n))[::-1],tuple((sub-1)*n+j for j in range(n))]
    return mesh(name,v,f,m)
def hearing():
    pearl=mat('pearl',lin('#F4F7FC'),.22,Coat_Weight=.6,Coat_Roughness=.05); blue=mat('hb',BLUE,.28,Coat_Weight=.5)
    clear=mat('clear',lin('#DDE9FF'),.05,Transmission_Weight=.9,IOR=1.3); dome=mat('dome',lin('#E6EFFF'),.22,Transmission_Weight=.35,IOR=1.3)
    root=bpy.data.objects.new('root',None); bpy.context.collection.objects.link(root); parts=[]
    # body: crescent that sits behind the ear
    a=np.radians([-62,-58,-48,-30,-8,16,40,62,78,86,90]); rad=[.02,.2,.34,.42,.425,.385,.33,.265,.2,.155,.125]; R=1.25
    pts=[(R*math.cos(t)*1.0,0,R*math.sin(t)*1.18) for t in a]; body=tube('body',pts,rad,pearl,.78,sm=60); parts.append(body); body.data.materials.append(mat('hg',GOLD,.28,Coat_Weight=.5))
    for p in body.data.polygons:
        if p.index<56*64 or len(p.vertices)>60 and p.index==199*64: p.material_index=1
    # blue tail cap follows the bottom
    # rocker button
    parts.append(tube('btn',[(R*math.cos(t)+.40*math.cos(t),0,R*math.sin(t)*1.18+.40*math.sin(t)) for t in np.radians([-12,-6,2,10,16])],[.01,.075,.085,.075,.01],mat('hg2',GOLD,.28,Coat_Weight=.5),1.7))
    # tube loops over and down to the dome
    tp=[(0.0,0,1.475),(-.35,0,1.44),(-.72,-.04,1.2),(-.93,-.1,.8),(-.98,-.16,.35),(-.92,-.24,-.02),(-.74,-.36,-.26)]
    parts.append(tube('wire',tp,[.075,.06,.05,.05,.05,.055,.085],clear))
    e=(-.66,-.42,-.33); 
    q=np.linspace(0,math.pi/2,40); O=[(.33*math.sin(x),.40*math.cos(x)-.1) for x in q]; I=[(.29*math.sin(x),.35*math.cos(x)-.1) for x in q[::-1]]
    P=np.array(O+[(.325,-.125),(.305,-.13),(.292,-.12)]+I)
    d=lathe('dome',P,dome); d.location=e; d.rotation_euler=(math.radians(64),0,math.radians(-50)); parts.append(d)
    for p in parts: p.parent=root
    return root
def film(name='film',strength=1.0):
    m=bpy.data.materials.new(name); m.use_nodes=True; nt=m.node_tree; nt.nodes.clear(); N=nt.nodes.new; L=nt.links.new
    out=N('ShaderNodeOutputMaterial'); mix=N('ShaderNodeMixShader'); tr=N('ShaderNodeBsdfTransparent'); gl=N('ShaderNodeBsdfGlossy'); gl.inputs['Roughness'].default_value=0.0
    lw=N('ShaderNodeLayerWeight'); lw.inputs[0].default_value=.5; mr=N('ShaderNodeMapRange'); mr.interpolation_type='SMOOTHSTEP'
    mr.inputs[1].default_value=.0; mr.inputs[2].default_value=1.0; mr.inputs[3].default_value=.06*strength; mr.inputs[4].default_value=.95
    pw=N('ShaderNodeMath'); pw.operation='POWER'; pw.inputs[1].default_value=2.6
    L(lw.outputs['Facing'],pw.inputs[0]); L(pw.outputs[0],mr.inputs[0])
    tc=N('ShaderNodeTexCoord'); ns=N('ShaderNodeTexNoise'); ns.inputs['Scale'].default_value=.85; ns.inputs['Detail'].default_value=1; ns.inputs['Distortion'].default_value=.9
    mp=N('ShaderNodeMapping'); mp.inputs['Scale'].default_value=(1,1,2.6); L(tc.outputs['Object'],mp.inputs[0]); L(mp.outputs[0],ns.inputs['Vector'])
    ad=N('ShaderNodeMath'); ad.operation='MULTIPLY_ADD'; ad.inputs[1].default_value=1.7; L(ns.outputs[0],ad.inputs[0]); L(lw.outputs['Facing'],ad.inputs[2])
    fr=N('ShaderNodeMath'); fr.operation='FRACT'; L(ad.outputs[0],fr.inputs[0]); cr=N('ShaderNodeValToRGB'); e=cr.color_ramp.elements
    cols=[(0,'#8FC1FF'),(.2,'#FFFFFF'),(.36,'#FFD24A'),(.5,'#FFF3C9'),(.66,'#4FD0E8'),(.82,'#3B82F6'),(1,'#8FC1FF')]
    e[0].position=0; e[0].color=lin(cols[0][1]); e[1].position=1; e[1].color=lin(cols[-1][1])
    for p,c in cols[1:-1]: x=e.new(p); x.color=lin(c)
    L(fr.outputs[0],cr.inputs[0]); L(cr.outputs[0],gl.inputs['Color']); L(mr.outputs[0],mix.inputs[0]); L(tr.outputs[0],mix.inputs[1]); L(gl.outputs[0],mix.inputs[2]); L(mix.outputs[0],out.inputs[0])
    return m,mp
def bubble(m,r=1,loc=(0,0,0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=128,ring_count=64,radius=r,location=loc); o=bpy.context.object; o.data.shade_smooth(); o.data.materials.append(m); return o
def window(loc,size,power,target=(0,0,0)):
    """four-pane window as emissive panes: reads as a window in the reflection"""
    e=bpy.data.materials.new('win'); e.use_nodes=True; nt=e.node_tree; nt.nodes.clear(); em=nt.nodes.new('ShaderNodeEmission'); em.inputs[1].default_value=power; o=nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(em.outputs[0],o.inputs[0])
    root=bpy.data.objects.new('w',None); bpy.context.collection.objects.link(root); root.location=loc; root.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler()
    g=.06; h=.5
    for x in (-1,1):
        for y in (-1,1):
            cx,cy=x*(h/2+g/2),y*(h/2+g/2); q=mesh('p',[(cx-h/2,cy-h/2,0),(cx+h/2,cy-h/2,0),(cx+h/2,cy+h/2,0),(cx-h/2,cy+h/2,0)],[(0,1,2,3)],e,False); q.parent=root; q.visible_camera=False; q.scale=(1,1,1)
    root.scale=(size,size*1.25,size); return root
def studio(key=1,fill=0):
    if fill: light((1,-9,1.5),7,fill,vis=False)
    light((-4.5,-4,5),3.2,235*key); light((5,-1.5,1.5),1.6,70,'#DCE8FF',sy=5); light((-5,2,1),1.5,60,'#BFD6FF',sy=5)
def go(path):
    s=bpy.context.scene; s.render.filepath=path; t=time.time(); bpy.ops.render.render(write_still=True); print('DONE',path,round(time.time()-t,1),flush=True)

def skydome(top='#EAF3FF',mid='#5E9BFF',bot='#0B2E66',k=1.0):
    nt=bpy.context.scene.world.node_tree; b=nt.nodes['Background']; N=nt.nodes.new; tc=N('ShaderNodeTexCoord'); sp=N('ShaderNodeSeparateXYZ'); mr=N('ShaderNodeMapRange'); mr.inputs[1].default_value=-1; cr=N('ShaderNodeValToRGB')
    e=cr.color_ramp.elements; e[0].color=lin(bot); e[1].color=lin(top); x=e.new(.52); x.color=lin(mid); L=nt.links.new
    L(tc.outputs['Generated'],sp.inputs[0]); L(sp.outputs[2],mr.inputs[0]); L(mr.outputs[0],cr.inputs[0]); L(cr.outputs[0],b.inputs[0]); b.inputs[1].default_value=k
